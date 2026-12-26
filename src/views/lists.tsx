import {
  modules,
  today,
  allowed,
  requireAccess,
  integer,
  rows,
  date,
  money,
  displayDate,
  invalid,
  type Row,
  type Ctx,
} from "../db";
import { moduleName } from "../routes/records";
import { page, Icon } from "./layout";
import { labelType } from "./forms";

export function period(c: Ctx) {
  const start = c.req.query("de") || "",
    end = c.req.query("ate") || "";
  if (start) date(start);
  if (end) date(end);
  if (start && end && start > end)
    invalid("A data inicial não pode ser posterior à data final.");
  return { start, end, range: [start || "0000-01-01", end || "9999-12-31"] };
}
export function Filters({ c, cats }: { c: Ctx; cats: Row[] }) {
  const { start, end } = period(c);
  return (
    <form class="filters">
      <label>
        De
        <input type="date" name="de" value={start} />
      </label>
      <label>
        Até
        <input type="date" name="ate" value={end} />
      </label>
      <label>
        Categoria
        <select name="categoria">
          <option value="">Todas</option>
          {cats.map((x) => (
            <option value={x.id!} selected={x.id === c.req.query("categoria")}>
              {x.name} · {labelType(x.type)}
            </option>
          ))}
        </select>
      </label>
      <button class="soft">Filtrar</button>
      <a href={c.req.path}>Limpar</a>
    </form>
  );
}
export function Pager({ c, hasMore }: { c: Ctx; hasMore: boolean }) {
  const p = integer(c.req.query("p") || "1", 1, 100000);
  function link(n: number) {
    const url = new URL(c.req.url);
    url.searchParams.set("p", String(n));
    return url.search;
  }
  return (
    <footer>
      {p > 1 && <a href={link(p - 1)}>Anterior</a>}
      {(p > 1 || hasMore) && <span>Página {p}</span>}
      {hasMore && <a href={link(p + 1)}>Seguinte</a>}
    </footer>
  );
}
export const offset = (c: Ctx) =>
  (integer(c.req.query("p") || "1", 1, 100000) - 1) * 50;
export async function list(c: Ctx) {
  const key = moduleName(c);
  requireAccess(c, key);
  const u = c.var.user,
    db = c.env.DB,
    [title, , table] = modules[key],
    write = allowed(u, key, true);
  const finance = key === "entradas" || key === "despesas",
    expense = key === "despesas";
  const args: (string | number)[] = [u.church_id];
  let query =
    "SELECT * FROM " +
    table +
    " WHERE church_id=? ORDER BY " +
    {
      membros: "name",
      celulas: "nome",
      categorias: "type,name",
      orcamento: "year",
      entradas: "service_date",
      despesas: "transaction_date",
    }[key];
  let filters = null;
  if (finance) {
    const cats = await rows(
      db,
      "SELECT * FROM categories WHERE church_id=? AND type=? ORDER BY name",
      u.church_id,
      expense ? "saida" : "entrada",
    );
    filters = <Filters c={c} cats={cats} />;
    const day = expense ? "transaction_date" : "service_date";
    const cat = c.req.query("categoria") || "";
    args.push(...period(c).range, cat, cat);
    query = `SELECT t.*,t.${day} day,c.name category ${expense ? "" : ", (SELECT SUM(amount_cents) FROM tithes WHERE report_id=t.id AND church_id=t.church_id) tithe"}
 FROM ${table} t JOIN categories c ON t.category_id=c.id WHERE t.church_id=? AND t.${day} BETWEEN ? AND ? AND (?='' OR t.category_id=?) ORDER BY day DESC,t.created_at DESC,t.id DESC`;
  } else if (key === "orcamento") {
    query = `SELECT b.*,c.name,c.type,coalesce((SELECT sum(amount_cents) FROM service_reports WHERE category_id=b.category_id AND church_id=b.church_id AND substr(service_date,1,4)=cast(b.year AS TEXT)),0)+
 coalesce((SELECT sum(amount_cents) FROM expenses WHERE category_id=b.category_id AND church_id=b.church_id AND substr(transaction_date,1,4)=cast(b.year AS TEXT)),0) actual FROM budgets b JOIN categories c ON c.id=b.category_id WHERE b.church_id=? ORDER BY year DESC,c.name`;
  } else if (key === "membros") {
    const q = c.req.query("q") || "";
    query =
      "SELECT m.*,c.nome cell FROM members m LEFT JOIN celulas c ON c.id=m.celula_id WHERE m.church_id=? AND instr(lower(m.name),lower(?))>0 ORDER BY m.name";
    args.push(q);
    filters = (
      <form class="filters">
        <label>
          Nome
          <input name="q" value={q} />
        </label>
        <button class="soft">Pesquisar</button>
        <a href="/membros">Limpar</a>
      </form>
    );
  }
  const data = await rows(db, query + " LIMIT 51 OFFSET ?", ...args, offset(c));
  const headers = {
    membros: ["Nome", "Contacto", "Célula", "Estado"],
    categorias: ["Nome", "Tipo"],
    entradas: ["Data", "Tema", "Categoria", "Dízimos", "Total"],
    despesas: ["Data", "Pago a", "Categoria", "Total"],
    celulas: ["Célula", "Líder", "Encontro", "Endereço"],
    orcamento: ["Ano", "Categoria", "Mensal", "Anual", "Realizado"],
  }[key];
  function cells(r: Row) {
    switch (key) {
      case "membros":
        return [
          <>
            <b>{r.name}</b>
            <span>{r.city}</span>
          </>,
          <>
            {r.phone}
            <span>{r.email}</span>
          </>,
          r.cell || "—",
          <em class={r.active ? "in" : ""}>
            {r.active ? "Activo" : "Inactivo"}
          </em>,
        ];
      case "categorias":
        return [r.name, labelType(r.type)];
      case "celulas":
        return [
          r.nome,
          r.lider,
          r.dia_encontro + " · " + r.horario,
          r.endereco,
        ];
      case "orcamento":
        return [
          r.year,
          r.name + " · " + labelType(r.type),
          money(Number(r.amount_cents)),
          money(Number(r.amount_cents) * 12),
          money(Number(r.actual)),
        ];
      default:
        return [
          displayDate(String(r.day)),
          expense ? (
            <details>
              <summary>{r.paid_to}</summary>
              {(JSON.parse(String(r.description)) as Row[]).map((x) => (
                <span>
                  {x.qty} × {x.name} · {money(Number(x.price))}
                </span>
              ))}
              <span>Recebido por {r.received_by}</span>
              {r.comments}
            </details>
          ) : (
            <>
              {r.theme}
              <span>{r.comments}</span>
            </>
          ),
          r.category,
          ...(expense ? [] : [money(Number(r.tithe))]),
          <b class={expense ? "out" : "in"}>{money(Number(r.amount_cents))}</b>,
        ];
    }
  }
  return c.html(
    page(
      u,
      key,
      title,
      <>
        <div class="heading">
          <h1>{title}</h1>
          {write && (
            <a class="btn" href={"/" + key + "/novo"}>
              <Icon name="add" />
              Adicionar
            </a>
          )}
        </div>
        {c.req.query("ok") && <p role="status">Alteração guardada.</p>}
        <section class="panel">
          {filters}
          {data.length ? (
            <div class="scroll">
              <table class="records">
                <thead>
                  <tr>
                    {headers.map((h) => (
                      <th>{h}</th>
                    ))}
                    {(finance || key === "celulas") && <th>Documento</th>}
                    {write && <th>Acções</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.slice(0, 50).map((r) => (
                    <tr>
                      {cells(r).map((v, i) => (
                        <td data-label={headers[i]}>{v}</td>
                      ))}
                      {finance && (
                        <td data-label="Documento">
                          <a
                            href={
                              "/pdf/" +
                              (expense ? "despesa" : "culto") +
                              "?id=" +
                              encodeURIComponent(String(r.id))
                            }
                          >
                            Exportar PDF
                          </a>
                        </td>
                      )}
                      {key === "celulas" && (
                        <td data-label="Documento">
                          <form action="/pdf/celula">
                            <input type="hidden" name="id" value={r.id!} />
                            <input
                              type="month"
                              name="mes"
                              aria-label="Mês"
                              required
                              value={today().slice(0, 7)}
                            />
                            <button class="plain">Baixar PDF</button>
                          </form>
                        </td>
                      )}
                      {write && (
                        <td data-label="Acções">
                          <div class="actions">
                            <a href={"/" + key + "/" + r.id + "/editar"}>
                              Editar
                            </a>
                            <form
                              data-delete
                              method="post"
                              action={"/" + key + "/" + r.id + "/eliminar"}
                            >
                              <button
                                class="plain danger"
                                aria-label="Eliminar"
                              >
                                <Icon name="delete-bin" />
                              </button>
                            </form>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Não há registos para apresentar.</p>
          )}
          <Pager c={c} hasMore={data.length > 50} />
        </section>
      </>,
    ),
  );
}
