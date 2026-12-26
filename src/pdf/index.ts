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
import { Form } from "./form";
import { slug, found } from "./common";
const mt = (v: unknown) =>
  money(Number(v)).replaceAll(" ", ".").replace(".MZN", "");
function receipt(u: Actor, r: Row) {
  const p = new Form("Recibo de pagamento - " + r.id, 630, 890);
  const lines = items(r),
    sum = mt(r.amount_cents);
  for (let page = 0; page < Math.ceil(lines.length / 4); page++) {
    if (page) p.next();
    p.mark(76, 65, 60, 43);
    p.put("IGREJA COMUNIDADE DE VIDA CRISTÃ", 137, 116, 417, 17);
    p.put(u.church, 137, 134, 415, 13, 3);
    p.put("RECIBO DE PAGAMENTO", 76, 175, 477, 17, 3, "r");
    p.put("NOME:", 76, 234, 61, 17);
    p.field(r.paid_to, 138, 234, 553, 16, "l", 3);
    p.put("Propósito:", 76, 293, 78, 17);
    const purpose = r.comments || lines.map((i) => i.name).join(", ");
    p.field(purpose, 155, 293, 553, 16, "l", 3);
    p.field("Responsável: " + r.received_by, 76, 323, 553, 15, "l", 3);
    p.put("DESCRIÇÃO:", 76, 382, 295, 17);
    p.put("Valor em Metical", 376, 382, 177, 17);
    function value(label: string, y: number, amount: string) {
      const x = 76 + p.width(label, 17, 3) + 4;
      p.put(label, 76, y, 280, 17, 3);
      p.add("[3 2] 0 d");
      p.rule(x, y - 4, 376);
      p.add("[] 0 d");
      p.field(amount, 381, y, 519, 16, "r", 3);
      p.put("MT", 520, y, 34, 17, 3);
    }
    value("Valor Base:", 411, sum);
    value("Deduções:", 441, "");
    lines.slice(page * 4, page * 4 + 4).forEach((i, k) => {
      const y = 465 + 22 * k;
      p.put(
        i.name + "  (" + i.qty + " x " + mt(i.price) + " MT)",
        76,
        y,
        300,
        14,
        3,
      );
      p.put(mt(i.price * i.qty) + " MT", 381, y, 165, 14, 3, "r");
    });
    value("Valor Líquido:", 559, sum);
    value("Total Pago:", 647, sum);
    p.put("Paguei:", 76, 706, 220, 17, 3);
    p.put("Recebi:", 338, 706, 215, 17, 3);
    p.rule(76, 768, 298);
    p.rule(338, 768, 553);
    for (const x of [76, 338])
      p.put(fmt(String(r.transaction_date)), x, 795, 215, 16, 3, "c");
  }
  return { p, name: "recibo_saida_" + slug(r.id) + ".pdf" };
}
const months =
  "Janeiro Fevereiro Março Abril Maio Junho Julho Agosto Setembro Outubro Novembro Dezembro".split(
    " ",
  );
function service(u: Actor, r: Row, t: Row[]) {
  const day = String(r.service_date),
    p = new Form(
      "Relatório do Culto - " + fmt(day).replaceAll("/", "-"),
      688,
      890,
    );
  const offering = Number(r.offering_cents),
    special = Number(r.special_offering_cents);
  if (
    t.reduce((sum, x) => sum + Number(x.amount_cents), offering + special) !==
    r.amount_cents
  )
    invalid("O total do culto não confere.");
  const [year, month, d] = day.split("-");
  const am = Number(r.adults_members),
    av = Number(r.adults_visitors),
    cm = Number(r.children_members),
    cv = Number(r.children_visitors);
  const comments = String(r.comments || "")
    .split(/\r?\n/)
    .flatMap((s) => p.wrap(s, 435, 13, 3));
  const pages = Math.max(
    1,
    Math.ceil(t.length / 15),
    Math.ceil(comments.length / 8),
  );
  for (let page = 0; page < pages; page++) {
    if (page) p.next();
    p.heading(u.church);
    p.put("Celebração do culto referente ao dia", 81, 180, 212);
    p.field(d, 295, 180, 322);
    p.put("de", 326, 180, 15);
    p.field(months[Number(month) - 1], 342, 180, 457);
    p.put("de " + year.slice(0, 2), 461, 180, 30);
    p.field(year.slice(2), 491, 180, 518);
    p.put("Tema:", 81, 211, 40);
    p.field(r.theme, 122, 211, 601, 13.5, "l");
    p.put("Detalhes de Participação", 81, 245, 160);
    p.rule(81, 247, 225);
    p.put("Congregação Geral:", 81, 263, 119);
    p.field(am + av + cm + cv, 202, 263, 262);
    p.put("Membros", 324, 263, 56);
    p.put("Visitantes", 404, 263, 61);
    p.put("Salvos", 486, 263, 42);
    for (const adult of [true, false]) {
      const y = adult ? 281 : 298;
      p.put(adult ? "Adultos:" : "Crianças:", 81, y, 59);
      p.field(adult ? am + av : cm + cv, adult ? 134 : 141, y, 188);
      p.field(adult ? am : cm, 324, y, 378);
      p.field(adult ? av : cv, 405, y, 465);
      p.field(adult ? r.adult_saved : r.child_saved, 486, y, 526);
    }
    p.put("Ofertas e Dízimos", 81, 334, 128);
    p.rule(81, 336, 186);
    p.put("Ofertório:", 81, 352, 80);
    p.put("Descrições", 324, 352, 151);
    p.put("Dízimos:", 81, 370, 80);
    function amount(y: number, v: unknown, total = false) {
      const x = total ? 121 : 162;
      p.rule(x, y + 2, 229);
      p.rule(234, y + 2, 253);
      const [whole, frac] = v == null ? ["", ""] : mt(v).split(",");
      p.put(whole, x, y, 228 - x, 13.5, 2, "r");
      p.put(",", 229, y, 5);
      p.put(frac, 234, y, 19);
      p.put(total ? "Mt" : "Mt   -", 256, y, 36);
    }
    amount(352, page ? null : offering);
    for (let i = 0; i < 15; i++) {
      const y = 370 + i * 17.85,
        line = t[page * 15 + i];
      amount(y, line?.amount_cents);
      p.field(line?.tither_name, 324, y, 607, 13.5, "l", 3);
    }
    p.put("Of. Especial:", 81, 638, 80);
    amount(638, !page && special ? special : null);
    amount(655, null);
    p.rule(324, 640, 607);
    p.rule(324, 657, 607);
    p.put("Total:", 81, 673, 40);
    amount(673, page === pages - 1 ? r.amount_cents : null, true);
    p.put("Comentários:", 81, 709, 82);
    for (let i = 0; i < 8; i++)
      p.field(
        comments[page * 8 + i],
        i ? 81 : 164,
        709 + i * 17.8,
        i ? 607 : 602,
        13,
        "l",
        3,
      );
  }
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
