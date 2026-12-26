import {
  decimal,
  rows,
  today,
  type Ctx,
  type Module,
  type Row,
  modules,
  requireAccess,
} from "../db";
import { counts, find, moduleName } from "../routes/records";
import { Icon, page } from "./layout";

export const labelType = (value: unknown) =>
  value === "entrada" ? "Entrada" : "Saída";
export async function form(c: Ctx) {
  const key = moduleName(c);
  requireAccess(c, key, true);
  const user = c.var.user,
    db = c.env.DB,
    id = c.req.param("id");
  const row: Row = id ? await find(c, key, id) : {};
  let ready = true;
  const title = (id ? "Editar" : "Adicionar") + " · " + modules[key][0];
  const input = (
    name: string,
    label: string,
    type = "text",
    required = true,
    initial: string | number = "",
  ) => (
    <label>
      {label}
      <input
        name={name}
        type={type}
        value={row[name] ?? initial}
        required={required}
        min={type === "number" ? 0 : undefined}
        maxlength={160}
      />
    </label>
  );
  const amount = (name: string, label: string, n: number, required = false) => (
    <label>
      {label}
      <input
        name={name}
        inputmode="decimal"
        placeholder="0,00"
        required={required}
        value={n ? decimal(n) : ""}
      />
    </label>
  );
  const select = (
    name: string,
    label: string,
    opts: Row[],
    required = true,
  ) => (
    <label>
      {label}
      <select name={name} required={required}>
        <option value="">{required ? "Seleccione…" : "Nenhuma"}</option>
        {opts.map((o) => (
          <option selected={row[name] === o.id} value={o.id!}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  async function fields(key: Module) {
    switch (key) {
      case "membros":
        return (
          <>
            {input("name", "Nome completo")}
            {input("email", "Email", "email", false)}
            {input("phone", "Telefone", "tel", false)}
            {input("city", "Cidade", "text", false)}
            {select(
              "celula_id",
              "Célula",
              await rows(
                db,
                "SELECT id,nome name FROM celulas WHERE church_id=? ORDER BY nome",
                user.church_id,
              ),
              false,
            )}
            <label class="check">
              <input
                type="checkbox"
                name="active"
                value="1"
                checked={row.active !== 0}
              />{" "}
              Membro activo
            </label>
          </>
        );
      case "categorias":
        return (
          <>
            {input("name", "Nome da categoria")}
            {select("type", "Tipo", [
              { id: "entrada", name: "Entrada" },
              { id: "saida", name: "Saída" },
            ])}
          </>
        );
      case "celulas":
        return (
          <>
            {input("nome", "Nome da célula")}
            {input("lider", "Líder")}
            {input("dia_encontro", "Dia de encontro")}
            {input("horario", "Hora", "time")}
            {input("endereco", "Endereço")}
          </>
        );
      default: {
        const expense = key === "despesas",
          budget = key === "orcamento";
        const cats = await rows(
          db,
          "SELECT id,name,type FROM categories WHERE church_id=? AND (type=? OR ?=1) ORDER BY type,name",
          user.church_id,
          expense ? "saida" : "entrada",
          Number(budget),
        );
        const category = select(
          "category_id",
          "Categoria",
          cats.map((x) => ({
            ...x,
            name: budget ? x.name + " · " + labelType(x.type) : x.name,
          })),
        );
        if (!cats.length) ready = false;
        if (!ready)
          return (
            <p class="wide">
              Antes de continuar,{" "}
              <a href="/categorias/novo">crie uma categoria</a>{" "}
              {budget ? "" : expense ? "de saída" : "de entrada"}.
            </p>
          );
        if (budget)
          return (
            <>
              {category}
              {input("year", "Ano", "number", true, today().slice(0, 4))}
              {amount(
                "amount",
                "Projecção mensal (MZN)",
                Number(row.amount_cents),
                true,
              )}
              {input("notes", "Notas", "text", false)}
            </>
          );
        const lines: Row[] = !id
          ? []
          : expense
            ? JSON.parse(String(row.description))
            : await rows(
                db,
                "SELECT tither_name name,amount_cents price FROM tithes WHERE church_id=? AND report_id=? ORDER BY id",
                user.church_id,
                id,
              );
        if (!lines.length) lines.push({});
        return (
          <>
            {expense
              ? input(
                  "transaction_date",
                  "Data da despesa",
                  "date",
                  true,
                  today(),
                )
              : input("service_date", "Data do culto", "date", true, today())}
            {category}
            {expense ? (
              <>
                {input("paid_to", "Pago a")}
                {input("received_by", "Recebido por")}
              </>
            ) : (
              <>
                {input("theme", "Tema do culto ou descrição")}
                {amount("offering", "Oferta (MZN)", Number(row.offering_cents))}
                {amount(
                  "special_offering",
                  "Oferta especial (MZN)",
                  Number(row.special_offering_cents),
                )}
                <details class="wide">
                  <summary>Participação no culto</summary>
                  <div class="grid">
                    {Object.entries(counts).map(([key, label]) =>
                      input(key, label, "number", false, 0),
                    )}
                  </div>
                </details>
              </>
            )}
            <section class="wide">
              <h2>{expense ? "Itens da despesa" : "Dízimos"}</h2>
              <div id="lines">
                {lines.map((x) => (
                  <div class="line">
                    <label>
                      {expense ? "Descrição" : "Dizimista"}
                      <input
                        name="item"
                        value={x.name ?? ""}
                        maxlength={160}
                        required={expense}
                      />
                    </label>
                    {expense && (
                      <label>
                        Quantidade
                        <input
                          name="qty"
                          type="number"
                          min="1"
                          value={x.qty ?? 1}
                          required
                        />
                      </label>
                    )}
                    {amount(
                      "price",
                      expense ? "Preço unitário (MZN)" : "Valor (MZN)",
                      Number(x.price),
                      expense,
                    )}
                    <button
                      aria-label="Remover linha"
                      data-remove
                      class="plain danger"
                      type="button"
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" class="soft" data-add>
                <Icon name="add" />{" "}
                {expense ? "Adicionar item" : "Adicionar dízimo"}
              </button>
            </section>
            <output class="wide total" id="total" />
            <label class="wide">
              Observações
              <textarea name="comments" maxlength={1000}>
                {row.comments}
              </textarea>
            </label>
          </>
        );
      }
    }
  }
  return c.html(
    page(
      user,
      key,
      title,
      <section class="panel editor">
        <h1>{title}</h1>
        <form
          method="post"
          action={"/" + key + (id ? "/" + id : "")}
          class="grid"
        >
          {await fields(key)}
          <footer class="wide">
            {ready && <button>Guardar</button>}
            <a href={"/" + key}>Cancelar</a>
          </footer>
        </form>
      </section>,
    ),
  );
}
