import { HTTPException } from "hono/http-exception";
export const slug = (v: unknown) =>
  String(v)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 100);
export function found<T>(r: T | null | undefined): T {
  if (!r) throw new HTTPException(404, { message: "Registo não encontrado." });
  return r;
}
