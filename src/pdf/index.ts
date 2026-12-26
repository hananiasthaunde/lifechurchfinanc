import {
  allowed,
  audit,
  type Actor,
  type Ctx,
  type Row,
  displayDate as fmt,
  money,
  invalid,
  sql,
} from "../db";
import { HTTPException } from "hono/http-exception";
import { financial, items, type Params } from "./finance";
import { cell } from "./cell";
import { Paper } from "./paper";
import { slug, found } from "./common";
function receipt(u: Actor, r: Row) {
  const p = new Paper("Recibo de pagamento - " + r.id);
  p.logo();
  p.line("Igreja Comunidade de Vida Cristã", 16, 2);
  p.line(u.church, 13, 1);
  p.y += 16;
  p.row(["RECIBO DE PAGAMENTO"], [1], true, 13);
  p.y += 12;
  for (const s of [
    "Compra feita no(a)   " + r.paid_to,
    "Irmão responsável   " + r.received_by,
    "Data   " + fmt(String(r.transaction_date)),
  ])
    p.line(s, 11, 0, true);
  p.y += 14;
  p.row(["DETALHES DO PAGAMENTO"], [1], true, 11);
  const w = [45, 23, 10, 22];
  p.row(
    ["Produto / Descrição", "Preço unitário", "Qtd.", "Total (MZN)"],
    w,
    true,
  );
  for (const i of items(r))
    p.row(
      [i.name, money(i.price), i.qty, money(i.price * i.qty)],
      w,
      false,
      10,
      "lrcr",
    );
  p.row(
    ["Total pago", money(Number(r.amount_cents))],
    [78, 22],
    true,
    11,
    "rr",
  );
  p.y += 15;
  p.line("Comentários", 11, 1, true);
  p.line(r.comments || "____________________________", 11, 0, true);
  p.space(170);
  p.y += 70;
  p.row(
    ["______________________________", "______________________________"],
    [1, 1],
    false,
    10,
    "",
    "none",
    2,
  );
  p.row(
    ["Assinatura do Tesoureiro", r.received_by],
    [1, 1],
    false,
    10,
    "",
    "none",
  );
  return { p, name: "recibo_saida_" + slug(r.id) + ".pdf" };
}
function service(u: Actor, r: Row, t: Row[]) {
  const day = String(r.service_date),
    p = new Paper("Relatório do Culto - " + fmt(day).replaceAll("/", "-"));
  const offering = Number(r.offering_cents),
    special = Number(r.special_offering_cents);
  if (
    t.reduce((sum, x) => sum + Number(x.amount_cents), offering + special) !==
    r.amount_cents
  )
    invalid("O total do culto não confere.");
  p.logo();
  p.line("Comunidade de Vida Cristã - Life Church", 16, 2);
  p.line("MOÇAMBIQUE", 12, 2);
  p.line("Congregação de " + u.church.replace(/^Life Church\s+/i, ""), 12, 2);
  p.y += 7;
  p.line("Celebração do culto referente ao dia " + fmt(day), 13, 2);
  p.line("Tema   " + r.theme, 11, 0, true);
  p.y += 7;
  p.line("Detalhes de Participação", 12, 2, true);
  const w = [40, 15, 15, 15, 15],
    am = Number(r.adults_members),
    av = Number(r.adults_visitors),
    cm = Number(r.children_members),
    cv = Number(r.children_visitors),
    as = Number(r.adult_saved),
    cs = Number(r.child_saved);
  p.row(["Grupo", "Membros", "Visitantes", "Salvos", "Total"], w, true);
  p.row(
    ["Congregação Geral", am + cm, av + cv, as + cs, am + av + cm + cv],
    w,
    false,
    10,
    "l",
  );
  p.row(["Adultos", am, av, as, am + av], w, false, 10, "l");
  p.row(["Crianças", cm, cv, cs, cm + cv], w, false, 10, "l");
  p.y += 12;
  p.line("Ofertas e Dízimos", 12, 2, true);
  const cols = [26, 25, 49];
  p.row(["Contribuição", "Valor", "Descrições"], cols, true);
  p.row(["Ofertório", money(offering), ""], cols, false, 10, "lrl");
  for (let i = 0; i < Math.max(t.length, 8); i++)
    p.row(
      [
        i ? "" : "Dízimos",
        t[i] ? money(Number(t[i].amount_cents)) : "",
        t[i]?.tither_name,
      ],
      cols,
      false,
      10,
      "lrl",
    );
  p.row(["Of. Especial", money(special), ""], cols, false, 10, "lrl");
  p.row(["Total", money(Number(r.amount_cents)), ""], cols, true, 10, "lrl");
  p.y += 9;
  p.line("Comentários", 11, 2, true);
  if (r.comments) p.line(r.comments, 10, 0, true);
  for (let i = 0; i < 3; i++) p.line("_".repeat(89), 10, 0, true);
  return { p, name: "relatorio_culto_" + day + ".pdf" };
}
export async function pdf(db: D1Database, u: Actor, kind: string, q: Params) {
  const area = new Map([
    ["culto", "entradas"],
    ["despesa", "despesas"],
    ["celula", "celulas"],
    ["relatorio", "relatorios"],
  ]).get(kind);
  if (!area || !allowed(u, area))
    throw new HTTPException(403, { message: "Sem permissão." });
  const args = [u.church_id, q.id || ""];
  if (kind === "relatorio") return financial(db, u, q);
  if (kind === "celula") return cell(db, u, q);
  if (kind === "despesa")
    return receipt(
      u,
      found(
        await sql(
          db,
          "SELECT * FROM expenses WHERE church_id=? AND id=?",
          ...args,
        ).first<Row>(),
      ),
    );
  const [r, t] = await db.batch<Row>([
    sql(
      db,
      "SELECT * FROM service_reports WHERE church_id=? AND id=?",
      ...args,
    ),
    sql(
      db,
      "SELECT * FROM tithes WHERE church_id=? AND report_id=? ORDER BY id",
      ...args,
    ),
  ]);
  return service(u, found(r.results[0]), t.results);
}
export async function download(c: Ctx) {
  const kind = c.req.param("kind")!,
    q = c.req.query(),
    { p, name } = await pdf(c.env.DB, c.var.user, kind, q);
  const bytes = p.finish();
  await audit(c.env.DB, c.var.user, "exportar PDF", kind, q.id || null).run();
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="' + name + '"',
      "Cache-Control": "private, no-store",
    },
  });
}
