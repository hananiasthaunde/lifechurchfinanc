import { type Actor, type Row, displayDate, date, invalid, sql } from "../db";
import { found, slug } from "./common";
import type { Params } from "./finance";
import { Paper } from "./paper";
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
    dates.push(day);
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
    dates.push(day);
    byId.get(String(r.member_id))?.culto.push(day);
  }
  const p = new Paper("Registo mensal de participação", true);
  p.line("Igreja Comunidade de Vida Cristã de Moçambique", 13, 2);
  p.line(
    "Registo de Participação Células, Cultos e Outros de " + c.nome,
    11,
    1,
  );
  p.line(
    u.church +
      "    /    Líder    " +
      c.lider +
      "    /    Mês    " +
      month.split("-").reverse().join("/"),
    9,
  );
  const w = [6, 23, 10, 25, 10, 14, 12];
  function row(v: unknown[], widths = w, bold = false, align = "") {
    p.row(v, widths, bold, 8, align, bold ? "0.91 0.92 0.93" : "", 2);
  }
  function head() {
    row(["Guiões", "CÉLULA", "OUTRAS PARTICIPAÇÕES"], [29, 35, 36], true);
    row(
      [
        "Nº",
        "Nome completo",
        "Presença",
        "Razões dos ausentes",
        "Culto",
        "Discipulado",
        "Pastoral",
      ],
      w,
      true,
    );
  }
  head();
  for (let i = 0; i < Math.max(12, members.length); i++) {
    if (p.space(35)) head();
    const m = members[i];
    row(
      m
        ? [
            i + 1,
            m.name,
            unique(m.celula),
            unique(m.reasons),
            unique(m.culto.sort()),
            unique(m.disc),
            unique(m.past),
          ]
        : [i + 1, "", "", "", "", "", ""],
      w,
      false,
      "clcl",
    );
  }
  row(["Datas (dias)", unique(dates.sort())], [29, 71], true);
  p.space(100);
  p.y += 10;
  const pair = [16, 15, 19, 20, 10, 10, 10];
  row(["Visitantes", "Candidatos a Baptismo e Salvação"], [50, 50], true);
  row(
    [
      "Nome",
      "Contacto",
      "Outros dados",
      "Nome",
      "Salvação",
      "Água",
      "Espírito",
    ],
    pair,
    true,
  );
  for (let i = 0; i < Math.max(3, visitors.length, candidates.length); i++) {
    const v = visitors[i],
      x = candidates[i];
    row(
      [
        v?.nome,
        v?.contacto,
        v?.outros,
        x
          ? lookup(x.member_id ?? x.membro_id)?.name ||
            x.nome ||
            "Sem referência"
          : "",
        ...["salvacao", "batismo_agua", "batismo_espirito"].map((k) =>
          yes(x?.[k]) ? "X" : "",
        ),
      ],
      pair,
      false,
      "llll",
    );
  }
  p.space(70);
  p.y += 10;
  row(
    ["Tornar-se visitante a participante", "Data de eventos da célula"],
    [50, 50],
    true,
  );
  const ew = [16, 15, 19, 8, 13, 14, 15];
  row(
    [
      "Nome",
      "Endereço",
      "Outros dados",
      "Ceia",
      "Oração",
      "Confraternização",
      "Serviço comunitário",
    ],
    ew,
    true,
  );
  row(
    [
      "",
      "",
      "",
      ...["ceia", "oracao", "confraternizacao", "servindo"].map((k) =>
        unique(
          events
            .flatMap((e) => [e[k]].flat())
            .filter(Boolean)
            .map((d) => displayDate(String(d))),
        ),
      ),
    ],
    ew,
  );
  row(Array(7).fill(""), ew);
  return { p, name: "relatorio_mensal_" + month + "_" + slug(c.nome) + ".pdf" };
}
