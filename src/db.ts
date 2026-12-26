import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

export type Actor = {
  id: string;
  church_id: string;
  church: string;
  name: string;
  role: "admin" | "pastor" | "tesoureiro" | "membro";
};
export type Env = {
  Bindings: { DB: D1Database };
  Variables: { user: Actor; session: string };
};
export type Ctx = Context<Env>;
export type Row = Record<string, string | number | null>;
export const modules = {
  entradas: ["Entradas", "arrow-right-circle", "service_reports"],
  despesas: ["Despesas", "arrow-left-circle", "expenses"],
  membros: ["Membros", "group", "members"],
  categorias: ["Categorias", "bookmark", "categories"],
  orcamento: ["Orçamento", "calculator", "budgets"],
  celulas: ["Células", "community", "celulas"],
} as const;
export type Module = keyof typeof modules;
export function allowed(user: Actor, area: string, write = false) {
  if (user.role === "admin") return true;
  if (user.role === "pastor")
    return !write || ["membros", "celulas", "presencas"].includes(area);
  if (user.role === "tesoureiro")
    return [
      "entradas",
      "despesas",
      "categorias",
      "orcamento",
      "relatorios",
    ].includes(area);
  return false;
}
export function requireAccess(c: Ctx, area: string, write = false) {
  if (!allowed(c.var.user, area, write))
    throw new HTTPException(403, {
      message: "Não tem permissão para esta acção.",
    });
}
export function invalid(message = "Verifique os campos obrigatórios."): never {
  throw new HTTPException(400, { message });
}
export function sql(
  db: D1Database,
  statement: string,
  ...args: (string | number | null)[]
) {
  const query = db.prepare(statement);
  return args.length ? query.bind(...args) : query;
}
export async function rows<T = Row>(
  db: D1Database,
  statement: string,
  ...args: (string | number | null)[]
) {
  return (await sql(db, statement, ...args).all<T>()).results;
}
export function audit(
  db: D1Database,
  u: Actor,
  action: string,
  entity: string,
  id: string | null = null,
) {
  return sql(
    db,
    "INSERT INTO registo_atividades(church_id,user_id,action,entity,entity_id) VALUES(?,?,?,?,?)",
    u.church_id,
    u.id,
    action,
    entity,
    id,
  );
}
export const today = () =>
  new Date(Date.now() + 7200000).toISOString().slice(0, 10);
export function date(value: string) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    isNaN(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    invalid("Indique uma data válida.");
  return value;
}
export function field(
  data: FormData,
  key: string,
  required = false,
  max = 160,
) {
  const val = String(data.get(key) ?? "").trim();
  if ((required && !val) || val.length > max) invalid();
  return val;
}
export function cents(raw: string) {
  const value = raw.trim();
  if (!/^\d{1,10}([.,]\d{1,2})?$/.test(value))
    invalid("Indique um valor em MZN com até duas casas decimais.");
  const [whole, fraction = ""] = value.split(/[.,]/);
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function integer(input: string, min = 0, max = 99999) {
  if (!/^\d+$/.test(input) || Number(input) < min || Number(input) > max)
    invalid("Número fora do intervalo permitido.");
  return Number(input);
}
export const decimal = (n: number) =>
  Math.trunc(n / 100) + "," + String(n % 100).padStart(2, "0");
export const money = (n: number) =>
  (n < 0 ? "−" : "") +
  decimal(Math.abs(n)).replace(/\B(?=(\d{3})+,)/g, " ") +
  " MZN";
export const displayDate = (s: string) =>
  s.slice(0, 10).split("-").reverse().join("/");
