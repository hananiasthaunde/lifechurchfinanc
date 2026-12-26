import {
  displayDate,
  rows,
  sql,
  money,
  decimal,
  audit,
  requireAccess,
  today,
  field,
  invalid,
  allowed,
  type Ctx,
  type Row,
} from "../db";
import { page, Icon } from "../views/layout";
import { Filters, Pager, period, offset } from "../views/lists";
import { find } from "./records";

const ledger = `SELECT t.id,t.church_id,t.category_id,t.service_date day,t.theme label,t.amount_cents,t.type,c.name category FROM service_reports t JOIN categories c ON c.id=t.category_id
UNION ALL SELECT e.id,e.church_id,e.category_id,e.transaction_date,e.paid_to,e.amount_cents,e.type,c.name FROM expenses e JOIN categories c ON c.id=e.category_id`;
function Movements({ data }: { data: Row[] }) {
  return data.length ? (
    <div class="scroll">
      <table class="records">
        <thead>
          <tr>
            <th>Movimento</th>
            <th>Categoria</th>
            <th>Data</th>
            <th>Valor</th>
          </tr>
        </thead>
        <tbody>
          {data.map((x) => (
            <tr>
              <td data-label="Movimento">
                <b>{x.label}</b>
                <span>{x.type === "entrada" ? "Entrada" : "Saída"}</span>
              </td>
              <td data-label="Categoria">{x.category}</td>
              <td data-label="Data">{displayDate(String(x.day))}</td>
              <td
                data-label="Valor"
                class={x.type === "entrada" ? "in" : "out"}
              >
                {x.type === "entrada" ? "+ " : "− "}
                {money(Number(x.amount_cents))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>Sem movimentos neste período.</p>
  );
}
export async function dashboard(c: Ctx) {
  const u = c.var.user,
    db = c.env.DB;
  const welcome = (
    <div>
      <h1>Bem-vindo(a), {u.name.split(" ")[0]}!</h1>
      <p>{u.church}</p>
    </div>
  );
  if (!allowed(u, "relatorios"))
    return c.html(
      page(
        u,
        "dashboard",
        "Página inicial",
        <>
          {welcome}
          <section class="panel">A sua conta de membro está activa.</section>
        </>,
      ),
    );
  const [summary, recent, groups, days] = await db.batch<Row>([
    sql(
      db,
      `SELECT balance_cents,
 (SELECT COALESCE(SUM(amount_cents),0) FROM service_reports WHERE church_id=ch.id) income,
 (SELECT COALESCE(SUM(amount_cents),0) FROM expenses WHERE church_id=ch.id) spent,
 (SELECT COALESCE(SUM(amount_cents),0) FROM tithes WHERE church_id=ch.id) tithe,
 (SELECT COUNT(*) FROM members WHERE active=1 AND church_id=ch.id) members
 FROM churches ch WHERE id=?`,
      u.church_id,
    ),
    sql(
      db,
      "SELECT * FROM (" +
        ledger +
        ") WHERE church_id=? ORDER BY day DESC,id DESC LIMIT 6",
      u.church_id,
    ),
    sql(
      db,
      `SELECT c.name,SUM(e.amount_cents) value FROM expenses e JOIN categories c ON c.id=e.category_id WHERE e.church_id=? AND substr(transaction_date,1,7)=? GROUP BY c.id ORDER BY value DESC LIMIT 5`,
      u.church_id,
      today().slice(0, 7),
    ),
    sql(
      db,
      `SELECT day,type,sum(amount_cents) value FROM (${ledger}) WHERE church_id=? AND day BETWEEN date(?,'-29 days') AND ? GROUP BY day,type`,
      u.church_id,
      today(),
      today(),
    ),
  ]);
  const s = summary.results[0];
  const stats = [
    ["Saldo actual", money(Number(s.balance_cents)), "wallet-3", "Disponível"],
    [
      "Entradas",
      money(Number(s.income)),
      "arrow-right-circle",
      "Dízimos · " + money(Number(s.tithe)),
    ],
    [
      "Despesas",
      money(Number(s.spent)),
      "arrow-left-circle",
      "Total de saídas",
    ],
    ["Membros activos", s.members, "group", "Na igreja"],
  ];
  const peak = Math.max(1, ...days.results.map((x) => Number(x.value)));
  const series = Array.from({ length: 30 }, (_, i) =>
    new Date(Date.parse(today()) - (29 - i) * 86400000)
      .toISOString()
      .slice(0, 10),
  );
  return c.html(
    page(
      u,
      "dashboard",
      "Painel de controlo",
      <>
        <div class="heading">
          {welcome}
          {allowed(u, "entradas", true) && (
            <a class="btn" href="/entradas/novo">
              <Icon name="add" />
              Nova entrada
            </a>
          )}
        </div>
        <section class="stats">
          {stats.map(([name, value, icon, desc]) => (
            <article class="panel">
              <div>
                {name}
                <Icon name={String(icon)} />
              </div>
              <strong>{value}</strong>
              <span>{desc}</span>
            </article>
          ))}
        </section>
        <section class="charts">
          <article class="panel">
            <h2>Despesas por categoria</h2>
            <p>Mês actual</p>
            {groups.results.length ? (
              groups.results.map((x) => (
                <div class="category">
                  <div>
                    {x.name}
                    <b>{money(Number(x.value))}</b>
                  </div>
                  <progress
                    max={Number(groups.results[0].value)}
                    value={Number(x.value)}
                  />
                </div>
              ))
            ) : (
              <p>Sem despesas este mês.</p>
            )}
          </article>
          <article class="panel">
            <h2>Actividade financeira</h2>
            <p>Últimos 30 dias</p>
            <svg
              role="img"
              aria-label="Entradas e despesas por dia"
              viewBox="0 0 600 152"
            >
              {[10, 55, 100, 145].map((y) => (
                <line x1="0" x2="600" y1={y} y2={y} stroke="#e8eef6" />
              ))}
              {days.results.map((row) => {
                const h = (Number(row.value) * 135) / peak;
                return (
                  <rect
                    rx="2"
                    x={
                      series.indexOf(String(row.day)) * 20 +
                      (row.type === "entrada" ? 2 : 10)
                    }
                    y={145 - h}
                    height={h}
                    width="7"
                    fill={row.type === "entrada" ? "#1872df" : "#ef8066"}
                  >
                    <title>
                      {displayDate(String(row.day))} ·{" "}
                      {money(Number(row.value))}
                    </title>
                  </rect>
                );
              })}
            </svg>
            <div class="legend">
              {displayDate(series[0])}
              <b>● Entradas</b>
              <b>● Despesas</b>
              {displayDate(today())}
            </div>
          </article>
        </section>
        <section class="panel">
          <div class="heading">
            <h2>Últimos movimentos</h2>
            <a href="/relatorios">Ver todos</a>
          </div>
          <Movements data={recent.results} />
        </section>
      </>,
    ),
  );
}

function csvCell(v: unknown) {
  let s = String(v).replace(/[\r\n\t]/g, " ");
  if (/^\s*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export async function report(c: Ctx) {
  requireAccess(c, "relatorios");
  const u = c.var.user,
    db = c.env.DB,
    cat = c.req.query("categoria") || "",
    csv = c.req.path.endsWith(".csv");
  const source =
    " FROM (" +
    ledger +
    ") WHERE church_id=? AND day BETWEEN ? AND ? AND (?='' OR category_id=?)";
  const params = [u.church_id, ...period(c).range, cat, cat];
  const data = await rows(
    db,
    "SELECT *" + source + " ORDER BY day DESC,id DESC LIMIT ? OFFSET ?",
    ...params,
    csv ? 5001 : 51,
    csv ? 0 : offset(c),
  );
  if (csv) {
    if (data.length > 5000)
      invalid("Seleccione um período com até 5 000 movimentos.");
    await audit(db, u, "exportar", "relatórios").run();
    const lines = [
      ["Data", "Tipo", "Categoria", "Descrição", "Valor (MZN)"],
      ...data.map((x) => [
        x.day,
        x.type === "entrada" ? "Entrada" : "Saída",
        x.category,
        x.label,
        decimal(Number(x.amount_cents)),
      ]),
    ];
    return new Response(
      "\ufeff" + lines.map((l) => l.map(csvCell).join(";")).join("\r\n"),
      {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="movimentos.csv"',
          "Cache-Control": "no-store",
        },
      },
    );
  }
  const totals = await rows(
    db,
    "SELECT type,sum(amount_cents) total" + source + " GROUP BY type",
    ...params,
  );
  const sum = (type: string) =>
    Number(totals.find((x) => x.type === type)?.total ?? 0);
  const cats = await rows(
    db,
    "SELECT * FROM categories WHERE church_id=? ORDER BY name",
    u.church_id,
  );
  return c.html(
    page(
      u,
      "relatorios",
      "Relatórios",
      <section class="panel">
        <div class="heading">
          <h1>Movimentos</h1>
          <div class="actions">
            <a href={"/pdf/relatorio" + new URL(c.req.url).search}>
              Exportar PDF
            </a>
            <a href={"/relatorios.csv" + new URL(c.req.url).search}>
              Exportar CSV
            </a>
            <button class="soft" data-print>
              Imprimir
            </button>
          </div>
        </div>
        <p>{u.church}</p>
        <Filters c={c} cats={cats} />
        <p>
          Entradas <b>{money(sum("entrada"))}</b> · Despesas{" "}
          <b>{money(sum("saida"))}</b> · Resultado{" "}
          <b>{money(sum("entrada") - sum("saida"))}</b>
        </p>
        <Movements data={data.slice(0, 50)} />
        <Pager c={c} hasMore={data.length > 50} />
      </section>,
    ),
  );
}
export async function activity(c: Ctx) {
  requireAccess(c, "actividade");
  const data = await rows(
    c.env.DB,
    `SELECT datetime(a.created_at,'+2 hours') stamp,u.name,a.action,a.entity,a.entity_id FROM registo_atividades a JOIN users u ON u.id=a.user_id WHERE a.church_id=? ORDER BY a.id DESC LIMIT 51 OFFSET ?`,
    c.var.user.church_id,
    offset(c),
  );
  return c.html(
    page(
      c.var.user,
      "actividade",
      "Registo de actividade",
      <section class="panel">
        {data.slice(0, 50).map((a) => (
          <p>
            <b>{a.name}</b> · {a.action} · {a.entity}{" "}
            <span>
              {a.stamp} {a.entity_id}
            </span>
          </p>
        ))}
        <Pager c={c} hasMore={data.length > 50} />
      </section>,
    ),
  );
}

export async function attendance(c: Ctx) {
  const write = c.req.method === "POST";
  requireAccess(c, "presencas", write);
  const db = c.env.DB,
    u = c.var.user;
  const cells = write
    ? []
    : await rows(
        db,
        "SELECT id,nome FROM celulas WHERE church_id=? ORDER BY nome",
        u.church_id,
      );
  const reports = await rows(
    db,
    "SELECT id,theme,service_date FROM service_reports WHERE church_id=? ORDER BY service_date DESC",
    u.church_id,
  );
  const data = write ? await c.req.formData() : null;
  const id = data
    ? field(data, "report", true)
    : c.req.query("report") || String(reports[0]?.id || "");
  if (id) await find(c, "entradas", id);
  const members = await rows(
    db,
    `SELECT m.id,m.name,a.is_present FROM members m LEFT JOIN attendances a ON a.member_id=m.id AND a.report_id=? WHERE m.church_id=? AND (m.active=1 OR a.is_present=1) ORDER BY m.name`,
    id,
    u.church_id,
  );
  if (data) {
    const selected = data.getAll("member").map(String);
    const valid = new Set(members.map((m) => m.id));
    if (selected.some((x) => !valid.has(x))) invalid();
    await db.batch([
      sql(
        db,
        "DELETE FROM attendances WHERE church_id=? AND report_id=?",
        u.church_id,
        id,
      ),
      sql(
        db,
        "INSERT INTO attendances(church_id,report_id,member_id) SELECT ?,?,value FROM json_each(?)",
        u.church_id,
        id,
        JSON.stringify([...new Set(selected)]),
      ),
      audit(db, u, "guardar", "presenças", id),
    ]);
    return c.redirect("/presencas?ok=1&report=" + encodeURIComponent(id), 303);
  }
  return c.html(
    page(
      u,
      "presencas",
      "Presenças",
      <section class="panel">
        {cells.length > 0 && (
          <form class="filters" action="/pdf/celula">
            <label>
              Célula
              <select name="id">
                {cells.map((x) => (
                  <option value={x.id!}>{x.nome}</option>
                ))}
              </select>
            </label>
            <label>
              Mês
              <input
                type="month"
                name="mes"
                required
                value={today().slice(0, 7)}
              />
            </label>
            <button>Baixar PDF mensal</button>
          </form>
        )}
        {id ? (
          <>
            <form class="filters">
              <label>
                Culto
                <select name="report">
                  {reports.map((r) => (
                    <option selected={r.id === id} value={r.id!}>
                      {displayDate(String(r.service_date))} · {r.theme}
                    </option>
                  ))}
                </select>
              </label>
              <button class="soft">Consultar</button>
            </form>
            <h2>
              {members.filter((x) => x.is_present).length === 1
                ? "1 membro presente"
                : members.filter((x) => x.is_present).length +
                  " membros presentes"}
            </h2>
            {c.req.query("ok") && <p role="status">Presenças guardadas.</p>}
            <form method="post" action="/presencas">
              <input type="hidden" name="report" value={id} />
              {members.map((m) => (
                <label class="check">
                  <input
                    type="checkbox"
                    name="member"
                    value={m.id!}
                    checked={!!m.is_present}
                  />{" "}
                  {m.name}
                </label>
              ))}
              <button>Guardar presenças</button>
            </form>
          </>
        ) : (
          <p>Registe primeiro uma entrada de culto.</p>
        )}
      </section>,
    ),
  );
}
