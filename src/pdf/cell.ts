import { type Actor, type Row, displayDate, date, invalid, sql } from "../db";
import { found, slug } from "./common";
import type { Params } from "./finance";
import { Form } from "./form";
const yes = (v: unknown) => v === true || v === 1 || v === "1";
type Entry = Record<string, unknown>;
function array(v: unknown): Entry[] {
  const list = JSON.parse(String(v || "[]")) ?? [];
  return Array.isArray(list) ? list : Object.values(list);
}
const unique = (v: string[]) => [...new Set(v)].join(", ");
export async function cell(db: D1Database, u: Actor, q: Params) {
  const month = q.mes || "";
  date(month + "-01");
  const args = [u.church_id, q.id || ""],
    range = [...args, month + "-01", month + "-31"];
  const [info, people, logs, monthly, att] = await db.batch<Row>([
    sql(
      db,
      "SELECT nome,lider FROM celulas WHERE church_id=? AND id=?",
      ...args,
    ),
    sql(
      db,
      "SELECT id,user_id,name FROM members WHERE church_id=? AND celula_id=? ORDER BY name LIMIT 501",
      ...args,
    ),
    sql(
      db,
      "SELECT * FROM registo_atividades WHERE church_id=? AND celula_id=? AND data_registo BETWEEN ? AND ? AND entity IN ('celula','culto') ORDER BY data_registo,id LIMIT 201",
      ...range,
    ),
    sql(
      db,
      "SELECT * FROM celula_relatorios WHERE church_id=? AND celula_id=? AND mes_referencia=?",
      ...args,
      month,
    ),
    sql(
      db,
      `SELECT a.member_id,s.service_date FROM attendances a JOIN service_reports s ON s.id=a.report_id AND s.church_id=a.church_id JOIN members m ON m.id=a.member_id AND m.church_id=a.church_id WHERE a.church_id=? AND m.celula_id=? AND s.service_date BETWEEN ? AND ? AND a.is_present=1`,
      ...range,
    ),
  ]);
  const c = found(info.results[0]);
  if (people.results.length > 500 || logs.results.length > 200)
    invalid("Demasiados registos para um mês.");
  const members = people.results.map((r) => ({
    ...r,
    name: String(r.name),
    id: String(r.id),
    user: r.user_id,
    celula: [] as string[],
    culto: [] as string[],
    reasons: [] as string[],
    disc: [] as string[],
    past: [] as string[],
  }));
  const byId = new Map(members.map((m) => [m.id, m])),
    byUser = new Map(
      members.filter((m) => m.user).map((m) => [String(m.user), m]),
    );
  const lookup = (id: unknown) =>
    byUser.get(String(id)) ?? byId.get(String(id));
  const dates: string[] = [],
    visitors: Entry[] = [],
    candidates: Entry[] = [],
    events: Entry[] = [];
  for (const r of logs.results) {
    const day = String(r.data_registo).slice(8);
    if (r.entity === "celula") dates.push(day);
    for (const x of array(r.participacoes_json)) {
      const m = lookup(x.member_id);
      if (!m) continue;
      if (yes(x.presente))
        m[r.entity === "culto" ? "culto" : "celula"].push(day);
      if (yes(x.ausente) && x.motivo)
        m.reasons.push(x.motivo + " (" + day + ")");
      if (yes(x.discipulado)) m.disc.push(day);
      if (yes(x.pastoral)) m.past.push(day);
    }
    visitors.push(...array(r.visitantes_json));
    candidates.push(...array(r.candidatos_json));
    events.push(JSON.parse(String(r.eventos_json || "{}")) || {});
  }
  // As correcções mensais guardadas por ajax_update_presenca.php prevalecem por data.
  const saved = monthly.results[0];
  if (saved) {
    for (const entry of array(saved.participacoes_membros_json)) {
      const member = lookup(entry.membro_id);
      if (!member) continue;
      for (const [iso, state] of Object.entries(entry.presenca_datas ?? {})) {
        if (
          !iso.startsWith(month + "-") ||
          !["sim", "nao"].includes(String(state))
        )
          continue;
        const day = date(iso).slice(8);
        dates.push(day);
        member.celula = member.celula.filter((d) => d !== day);
        if (state === "sim") {
          member.celula.push(day);
          member.celula.sort();
          member.reasons = member.reasons.filter(
            (s) => !s.endsWith(" (" + day + ")"),
          );
        }
      }
    }
    if (!visitors.length) visitors.push(...array(saved.visitantes_json));
    if (!candidates.length)
      candidates.push(...array(saved.candidatos_batismo_json));
    events.push(JSON.parse(String(saved.eventos_celula_json || "{}")) || {});
  }
  for (const r of att.results) {
    const day = String(r.service_date).slice(8);
    byId.get(String(r.member_id))?.culto.push(day);
  }
  const p = new Form("Registo mensal de participação", 890, 630);
  const eventCols = ["ceia", "oracao", "confraternizacao", "servindo"].map(
    (k) => [
      ...new Set(
        events
          .flatMap((e) => [e[k]].flat())
          .filter(Boolean)
          .map((d) => displayDate(String(d))),
      ),
    ],
  );
  function box(
    x: number,
    y: number,
    end: number,
    bottom: number,
    s: unknown = "",
    bold = false,
    size = 12,
  ) {
    p.rule(x, y, end);
    p.rule(x, bottom, end);
    p.rule(x, y, x, bottom);
    p.rule(end, y, end, bottom);
    p.put(
      s,
      x + 2,
      (y + bottom) / 2 + size * 0.32,
      end - x - 4,
      size,
      bold ? 2 : 3,
      "c",
    );
  }
  function row(
    xs: number[],
    y: number,
    h: number,
    values: unknown[],
    bold = false,
    size = 12,
  ) {
    values.forEach((v, i) => box(xs[i], y, xs[i + 1], y + h, v, bold, size));
  }
  const groups = ["celula", "culto", "disc", "past"] as const;
  const days = groups.map((k) =>
    [...new Set(members.flatMap((m) => m[k]))].sort(),
  );
  days[0] = [...new Set([...days[0], ...dates])].sort();
  const pages = Math.max(
    1,
    Math.ceil(members.length / 12),
    Math.ceil(visitors.length / 5),
    Math.ceil(candidates.length / 4),
    ...eventCols.map((a) => Math.ceil(a.length / 4)),
  );
  for (let page = 0; page < pages; page++) {
    if (page) p.next();
    p.mark(423, 15, 44, 32);
    p.put(
      "Igreja Comunidade de Vida Cristã de Moçambique",
      70,
      60,
      750,
      15,
      2,
      "c",
    );
    p.put(
      "Registo de Participação Células, Cultos e Outros de:",
      76,
      82,
      283,
      12.5,
    );
    p.field(c.nome, 359, 82, 556, 12);
    p.put("Líder:", 557, 82, 34, 12.5);
    p.field(c.lider, 591, 82, 692, 12);
    p.put("Mês:", 693, 82, 28, 12.5);
    p.field(month.split("-").reverse().join("/"), 721, 82, 814, 12);
    row([72, 574, 844], 96, 20, ["CÉLULA", "OUTRAS PARTICIPAÇÕES"], true, 13);
    const xs = [72, 130, 166, 338, 443, 574, 662, 751, 844];
    row(
      xs,
      116,
      16,
      [
        "Guiões",
        "Nº",
        "Nome Completo",
        "Presença",
        "Razões dos Ausentes",
        "CULTO",
        "Discipulado",
        "Pastoral",
      ],
      true,
    );
    for (let i = 0; i < 13; i++) {
      const idx = page * 12 + i,
        m = i < 12 ? members[idx] : undefined,
        y = 132 + i * 16.15;
      row(xs.slice(0, 4), y, 16.15, [
        "",
        i === 12 ? "Datas" : idx + 1,
        m?.name,
      ]);
      box(443, y, 574, y + 16.15, m ? unique(m.reasons) : "");
      groups.forEach((k, j) => {
        const col = [3, 5, 6, 7][j],
          x = xs[col],
          end = xs[col + 1],
          list = days[j];
        if (list.length > 5) {
          box(
            x,
            y,
            end,
            y + 16.15,
            i === 12 ? unique(list) : m ? unique(m[k]) : "",
            false,
            10,
          );
        } else {
          const w = (end - x) / 5;
          for (let n = 0; n < 5; n++)
            box(
              x + w * n,
              y,
              x + w * (n + 1),
              y + 16.15,
              i === 12 ? list[n] : m?.[k].includes(list[n]) ? "X" : "",
              false,
              11,
            );
        }
      });
    }
    for (const x of [72, 574, 844]) p.rule(x, 96, x, 342, 2.7);
    for (const y of [96, 116, 342]) p.rule(72, y, 844, y, 2.7);
    const left = [72, 188, 286, 420],
      right = [449, 618, 694, 767, 842];
    p.put("Visitantes", 72, 369, 348, 13, 2, "c");
    row(left, 373, 16.5, ["Nome", "Endereço", "Outros dados"], true);
    for (let i = 0; i < 5; i++) {
      const v = visitors[page * 5 + i];
      row(left, 389.5 + i * 16.5, 16.5, [
        v?.nome,
        v?.endereco ?? v?.contacto,
        v?.outros,
      ]);
    }
    p.put("Candidatos a Baptismo e Salvação", 449, 367, 393, 13, 2, "c");
    box(449, 370, 618, 403, "Nome", true);
    box(618, 370, 694, 403);
    p.put("Nova", 618, 383, 76, 12, 2, "c");
    p.put("Salvação", 618, 398, 76, 12, 2, "c");
    box(694, 370, 842, 386, "Candidatos ao Baptismo", true);
    row(right.slice(2), 386, 17, ["De Água", "Do Espírito"], true);
    for (let i = 0; i < 4; i++) {
      const a = candidates[page * 4 + i];
      row(right, 403 + i * 16.5, 16.5, [
        a
          ? lookup(a.member_id ?? a.membro_id)?.name ||
            a.nome ||
            "Sem referência"
          : "",
        ...["salvacao", "batismo_agua", "batismo_espirito"].map((k) =>
          yes(a?.[k]) ? "X" : "",
        ),
      ]);
    }
    p.put("Tornar-se visitante a participante", 72, 497, 348, 13, 2, "c");
    row(left, 501, 16.5, ["Nome", "Endereço", "Outros dados"], true);
    for (let i = 0; i < 5; i++) row(left, 517.5 + i * 16.5, 16.5, ["", "", ""]);
    p.put("Data de Eventos da Célula", 463, 501, 355, 13, 2, "c");
    const ev = [463, 544, 633, 737, 818];
    row(ev, 504, 30, ["Ceia", "", "Confraternização", ""], true, 11);
    p.put("Oração de", 544, 515, 89, 12, 2, "c");
    p.put("intersecção", 544, 529, 89, 12, 2, "c");
    p.put("Servindo a", 737, 515, 81, 12, 2, "c");
    p.put("comunidade", 737, 529, 81, 12, 2, "c");
    for (let i = 0; i < 4; i++)
      row(
        ev,
        534 + i * 16.5,
        16.5,
        eventCols.map((a) => a[page * 4 + i]),
        false,
        11,
      );
  }
  return { p, name: "relatorio_mensal_" + month + "_" + slug(c.nome) + ".pdf" };
}
