import { z } from "zod";
import { sql, type Actor } from "../db";
export type Bindings = {
  DB: D1Database;
  BOARD: D1Database;
  MCP_CLIENTS?: string;
};
const grant = z.strictObject({
  agent: z.enum(["grace", "seline"]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  userId: z.string().min(1),
  churchId: z.string().min(1),
  expires: z.int().positive(),
  scopes: z.array(z.enum(["quadro", "leitura", "escrita", "pdf"])),
});
export type Context = Bindings & { u: Actor; key: z.infer<typeof grant> };
export async function digest(input: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function authenticate(
  req: Request,
  env: Bindings,
): Promise<Context | null> {
  const token = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(
    req.headers.get("Authorization") || "",
  )?.[1];
  if (!token || !env.MCP_CLIENTS) return null;
  const grants = grant.array().parse(JSON.parse(env.MCP_CLIENTS));
  const encode = new TextEncoder(),
    hash = encode.encode(await digest(token));
  const matches = grants.filter((g) =>
    crypto.subtle.timingSafeEqual(encode.encode(g.sha256), hash),
  );
  const key = matches[0];
  if (matches.length !== 1 || key.expires <= Date.now() / 1000) return null;
  const u = await sql(
    env.DB,
    `SELECT u.id,u.church_id,u.role,u.name,c.name church FROM users u JOIN churches c ON c.id=u.church_id WHERE u.id=? AND u.church_id=? AND u.is_approved=1`,
    key.userId,
    key.churchId,
  ).first<Actor>();
  return u ? { DB: env.DB, BOARD: env.BOARD, u, key } : null;
}
