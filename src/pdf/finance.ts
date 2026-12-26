import {
  type Actor,
  type Row,
  date,
  displayDate as fmt,
  invalid,
  money,
  sql,
  today,
} from "../db";
import { Paper } from "./paper";
export type Params = Record<string, string | undefined>;
export function limits(q: Params) {
  const start = date(q.de || "0001-01-01"),
    end = date(q.ate || "9999-12-31");
  if (start > end) invalid("Verifique o período.");
  return [start, end];
}
export function items(r: Row) {
  const lines = JSON.parse(String(r.description)) as {
    name: string;
    price: number;
    qty: number;
  }[];
  if (
    lines.some(
      (i) => !Number.isSafeInteger(i.price) || !Number.isSafeInteger(i.qty),
    ) ||
    lines.reduce((t, i) => t + i.price * i.qty, 0) !== r.amount_cents
  )
    invalid("Os artigos não conferem com o total.");
  return lines;
}
type Move = {
  day: string;
  category: string;
  amount_cents: number;
  type: string;
  label: string;
  description: string | null;
  id: string;
  category_id: string;
};
export async function reportData(db: D1Database, u: Actor, q: Params) {
  const [a, b] = limits(q),
    cat = q.categoria || "",
    ch = u.church_id;
  const [summary, movements] = await db.batch<Row>([
    sql(
      db,
      `SELECT balance_cents, balance_cents-
coalesce((SELECT sum(amount_cents) FROM service_reports WHERE church_id=ch.id AND service_date>=?),0)+
coalesce((SELECT sum(amount_cents) FROM expenses WHERE church_id=ch.id AND transaction_date>=?),0) opening,
(SELECT name FROM categories WHERE church_id=ch.id AND id=?) category FROM churches ch WHERE id=?`,
      a,
      a,
      cat,
      ch,
    ),
    sql(
      db,
      `SELECT m.*,c.name category FROM (
SELECT id,category_id,church_id,type,service_date day,theme label,amount_cents,NULL description FROM service_reports WHERE church_id=? AND service_date BETWEEN ? AND ?
UNION ALL SELECT id,category_id,church_id,type,transaction_date,paid_to,amount_cents,description FROM expenses WHERE church_id=? AND transaction_date BETWEEN ? AND ?) m
JOIN categories c ON c.id=m.category_id AND c.church_id=m.church_id WHERE (?='' OR c.id=?) ORDER BY day,m.id LIMIT 501`,
      ch,
      a,
      b,
      ch,
      a,
      b,
      cat,
      cat,
    ),
  ]);
  const s = summary.results[0];
  if (cat && !s.category) invalid("Categoria inválida.");
  const moves = movements.results as Move[];
  if (moves.length > 500) invalid("Reduza o período para até 500 movimentos.");
  let income = 0,
    spent = 0;
  const weeks = new Map<
    string,
    { from: string; to: string; income: number; spent: number; details: Move[] }
  >();
  for (const m of moves) {
    const d = new Date(m.day),
      day = d.getUTCDate(),
      dow = d.getUTCDay(),
      month = m.day.slice(0, 8);
    const last = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const from = [
        a,
        month + String(Math.max(1, day - dow)).padStart(2, "0"),
      ].sort()[1],
      to = [
        b,
        month + String(Math.min(last, day + 6 - dow)).padStart(2, "0"),
      ].sort()[0];
    if (!weeks.has(from))
      weeks.set(from, { from, to, income: 0, spent: 0, details: [] });
    const week = weeks.get(from)!;
    if (m.type === "entrada") {
      income += m.amount_cents;
      week.income += m.amount_cents;
    } else {
      spent += m.amount_cents;
      week.spent += m.amount_cents;
    }
    week.details.push(m);
  }
  const opening = cat ? 0 : Number(s.opening),
    net = income - spent;
  if (![opening, net, income, spent, opening + net].every(Number.isSafeInteger))
    invalid();
  return {
    de: q.de,
    ate: q.ate,
    category: s.category,
    opening: cat ? null : opening,
    income,
    spent,
    net,
    balance_cents: Number(s.balance_cents),
    weeks: [...weeks.values()],
  };
}
export async function financial(db: D1Database, u: Actor, q: Params) {
  const r = await reportData(db, u, q),
    p = new Paper("Relatório Financeiro Semanal"),
    blue = "0.07 0.29 0.53";
  p.line(u.church, 17, 1, false, blue);
  p.line(p.title, 15, 1);
  p.line(
    (r.de ? fmt(r.de) : "Início") +
      " a " +
      (r.ate ? fmt(r.ate) : "fim dos registos") +
      "   |   " +
      (r.category || "Todas as categorias") +
      "   |   Emitido em " +
      fmt(today()),
    10,
  );
  p.y += 12;
  const three = [1, 1, 1],
    cols = [10, 33, 19, 19, 19];
  p.row(
    ["Entradas", "Saídas", "Saldo actual da conta"],
    three,
    true,
    10,
    "",
    "0.87 0.92 0.98",
  );
  p.row(
    [r.income, r.spent, r.balance_cents].map(money),
    three,
    true,
    12,
    "",
    ["0.85 0.96 0.90", "1 0.91 0.90", "0.88 0.94 1"],
    8,
  );
  p.y += 16;
  p.line(
    r.category
      ? "Resultado acumulado da categoria"
      : "Saldo inicial   " + money(r.opening!),
    11,
    1,
    true,
    blue,
  );
  p.row(
    [
      "Semana",
      "Período",
      "Entradas",
      "Saídas",
      r.category ? "Resultado acum." : "Saldo",
    ],
    cols,
    true,
    9,
  );
  let running = r.opening ?? 0;
  r.weeks.forEach((w, i) => {
    running += w.income - w.spent;
    p.row(
      [
        i + 1,
        fmt(w.from) + " - " + fmt(w.to),
        money(w.income),
        money(w.spent),
        money(running),
      ],
      cols,
      false,
      9,
      "ccrrr",
    );
  });
  p.row(
    ["Total do período", money(r.income), money(r.spent), money(r.net)],
    [43, 19, 19, 19],
    true,
    9,
    "lrrr",
  );
  if (!r.weeks.length) p.line("Sem movimentos neste período.");
  r.weeks.forEach((w, i) => {
    p.space(90);
    p.y += 14;
    p.line(
      "Semana " + (i + 1) + "   /   " + fmt(w.from) + " - " + fmt(w.to),
      11,
      1,
      true,
      blue,
    );
    const widths = [15, 20, 39, 10, 16];
    p.row(["Data", "Categoria", "Descrição", "Tipo", "Valor"], widths, true, 9);
    for (const m of w.details) {
      const label =
        m.label +
        (m.description
          ? " - " +
            items(m)
              .map(
                (x) =>
                  x.qty + " x " + x.name + " (" + money(x.price * x.qty) + ")",
              )
              .join(", ")
          : "");
      p.row(
        [
          fmt(m.day),
          m.category,
          label,
          m.type === "entrada" ? "Entrada" : "Saída",
          money(m.amount_cents),
        ],
        widths,
        false,
        9,
        "cllcr",
      );
    }
    p.row(
      [
        "Subtotal da semana",
        "Entradas " + money(w.income),
        "Saídas " + money(w.spent),
      ],
      [35, 32, 33],
      true,
      9,
      "lrr",
    );
  });
  p.y += 12;
  p.line("Resultado do período   " + money(r.net), 12, 1, true, blue);
  p.line("Saldo actual da conta   " + money(r.balance_cents), 11, 1, true);
  return { p, name: "relatorio_financeiro_" + today() + ".pdf" };
}
