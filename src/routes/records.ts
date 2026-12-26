import { HTTPException } from "hono/http-exception";
import {
  modules,
  sql,
  audit,
  invalid,
  integer,
  cents,
  field,
  date,
  requireAccess,
  type Ctx,
  type Module,
  type Row,
} from "../db";

export const counts = {
  adults_members: "Adultos membros",
  adults_visitors: "Adultos visitantes",
  children_members: "Crianças membros",
  children_visitors: "Crianças visitantes",
  adult_saved: "Adultos salvos",
  child_saved: "Crianças salvas",
};
export function moduleName(c: Ctx) {
  const key = c.req.param("module")!;
  if (!Object.hasOwn(modules, key))
    throw new HTTPException(404, { message: "Página não encontrada." });
  return key as Module;
}
export async function find(c: Ctx, key: Module, id: string) {
  const row = await sql(
    c.env.DB,
    "SELECT * FROM " + modules[key][2] + " WHERE church_id=? AND id=?",
    c.var.user.church_id,
    id,
  ).first<Row>();
  if (!row)
    throw new HTTPException(404, { message: "Registo não encontrado." });
  return row;
}
function items(data: FormData, expense: boolean) {
  const names = data.getAll("item").map((s) => String(s).trim());
  const prices = data.getAll("price").map((s) => String(s).trim());
  const qty = data.getAll("qty");
  if (
    names.length > 100 ||
    names.length !== prices.length ||
    (expense && names.length !== qty.length)
  )
    invalid();
  return names.flatMap((name, i) => {
    if (!prices[i] && !name && !expense) return [];
    const price = cents(prices[i]);
    if (!name || name.length > 160 || !price)
      invalid("Preencha o nome e o valor de cada linha.");
    return [{ name, price, qty: expense ? integer(String(qty[i]), 1) : 1 }];
  });
}
function parse(key: Module, data: FormData, user: string) {
  const get = (name: string, required = true) => field(data, name, required);
  const values: Row = {};
  let tithes: ReturnType<typeof items> = [];
  switch (key) {
    case "membros": {
      const email = get("email", false).toLowerCase();
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        invalid("Email inválido.");
      Object.assign(values, {
        name: get("name"),
        phone: get("phone", false),
        city: get("city", false),
        email: email || null,
        active: get("active", false) === "1" ? 1 : 0,
        celula_id: get("celula_id", false) || null,
      });
      break;
    }
    case "celulas":
      for (const name of [
        "nome",
        "lider",
        "dia_encontro",
        "horario",
        "endereco",
      ])
        values[name] = get(name);
      break;
    case "categorias":
      values.name = get("name");
      values.type = get("type");
      if (!["entrada", "saida"].includes(values.type)) invalid();
      break;
    case "orcamento":
      values.category_id = get("category_id");
      values.year = integer(get("year"), 1900, 2199);
      values.amount_cents = cents(get("amount"));
      values.notes = get("notes", false);
      break;
    case "entradas":
    case "despesas": {
      const expense = key === "despesas";
      const lines = items(data, expense);
      values.category_id = get("category_id");
      values.user_id = user;
      values.comments = field(data, "comments", false, 1000);
      values.amount_cents = lines.reduce((n, x) => n + x.qty * x.price, 0);
      if (expense) {
        values.transaction_date = date(get("transaction_date"));
        values.description = JSON.stringify(lines);
        values.paid_to = get("paid_to");
        values.received_by = get("received_by");
      } else {
        values.service_date = date(get("service_date"));
        values.theme = get("theme");
        values.offering_cents = cents(get("offering", false) || "0");
        values.special_offering_cents = cents(
          get("special_offering", false) || "0",
        );
        values.amount_cents +=
          values.offering_cents + values.special_offering_cents;
        for (const name of Object.keys(counts))
          values[name] = integer(get(name, false) || "0");
        tithes = lines;
      }
      break;
    }
  }
  if (
    "amount_cents" in values &&
    (!Number.isSafeInteger(values.amount_cents) ||
      Number(values.amount_cents) <= 0 ||
      Number(values.amount_cents) > 999999999999)
  )
    invalid("O valor total deve estar entre 0,01 e 9 999 999 999,99 MZN.");
  return { values, tithes };
}
export async function save(c: Ctx) {
  const key = moduleName(c);
  requireAccess(c, key, true);
  const db = c.env.DB,
    u = c.var.user,
    table = modules[key][2];
  const oldId = c.req.param("id");
  const id = oldId || crypto.randomUUID();
  if (oldId) await find(c, key, id);
  const remove = c.req.path.endsWith("/eliminar");
  const batch: D1PreparedStatement[] = [];
  // Os identificadores SQL vêm exclusivamente da lista de módulos e de parse().
  if (remove) {
    batch.push(
      sql(
        db,
        "DELETE FROM " + table + " WHERE church_id=? AND id=?",
        u.church_id,
        id,
      ),
    );
  } else {
    const { values, tithes } = parse(key, await c.req.formData(), u.id);
    const names = Object.keys(values);
    batch.push(
      oldId
        ? sql(
            db,
            "UPDATE " +
              table +
              " SET " +
              names.map((n) => n + "=?").join(",") +
              " WHERE church_id=? AND id=?",
            ...Object.values(values),
            u.church_id,
            id,
          )
        : sql(
            db,
            "INSERT INTO " +
              table +
              "(church_id,id," +
              names.join(",") +
              ") VALUES(?,?," +
              names.map(() => "?").join(",") +
              ")",
            u.church_id,
            id,
            ...Object.values(values),
          ),
    );
    if (key === "entradas") {
      if (oldId)
        batch.push(
          sql(
            db,
            "DELETE FROM tithes WHERE church_id=? AND report_id=?",
            u.church_id,
            id,
          ),
        );
      if (tithes.length)
        batch.push(
          sql(
            db,
            `INSERT INTO tithes(church_id,report_id,tither_name,amount_cents)
 SELECT ?,?,json_extract(value,'$.name'),json_extract(value,'$.price') FROM json_each(?)`,
            u.church_id,
            id,
            JSON.stringify(tithes),
          ),
        );
    }
  }
  batch.push(
    audit(db, u, remove ? "eliminar" : oldId ? "editar" : "criar", key, id),
  );
  await db.batch(batch);
  return c.redirect("/" + key + "?ok=1", 303);
}
