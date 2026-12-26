import { getCookie, setCookie } from "hono/cookie";
import { compareSync } from "bcryptjs";
import type { MiddlewareHandler } from "hono";
import { audit, sql, field, type Actor, type Env, type Ctx } from "./db";
import { digest, hex, verifier } from "./password";

const cookie = "__Host-life";
const seconds = 8 * 3600;
const options = {
  httpOnly: true,
  secure: true,
  sameSite: "Lax",
  path: "/",
} as const;
const enc = new TextEncoder();

export async function login(c: Ctx) {
  const db = c.env.DB;
  const data = await c.req.formData();
  const email = field(data, "email", true, 254).toLowerCase();
  const value = field(data, "proof", true, 64);
  if (!/^[0-9a-f]{64}$/.test(value)) return c.redirect("/login?erro=1", 303);
  const ip = await digest(
    "ip:" + (c.req.header("cf-connecting-ip") || "local"),
  );
  const account = await digest("email:" + email);
  const count = await sql(
    db,
    `SELECT COUNT(*) n FROM registo_atividades WHERE action='tentativa'
 AND entity_id IN (?,?) AND created_at>datetime('now','-10 minutes') GROUP BY entity_id
 HAVING COUNT(*)>=CASE WHEN entity_id=? THEN 30 ELSE 8 END`,
    ip,
    account,
    ip,
  ).first();
  if (count)
    return c.text(
      "Muitas tentativas. Volte a tentar dentro de 10 minutos.",
      429,
    );
  await db.batch([
    sql(
      db,
      "DELETE FROM registo_atividades WHERE action='tentativa' AND created_at<=datetime('now','-10 minutes')",
    ),
    sql(
      db,
      "INSERT INTO registo_atividades(action,entity,entity_id) VALUES('tentativa','ip',?),('tentativa','conta',?)",
      ip,
      account,
    ),
  ]);
  const user = await sql(
    db,
    "SELECT id,church_id,password_hash FROM users WHERE email=? AND is_approved=1",
    email,
  ).first<Actor & { password_hash: string }>();
  // Only the PHP bcrypt format present in the migration is eligible.
  // Never accept a hash derived from the old database as a bearer credential.
  const legacy =
    user && /^\$2y\$10\$[./A-Za-z0-9]{53}$/.test(user.password_hash);
  const reject = () => c.redirect("/login?erro=1", 303);
  const upgrade: D1PreparedStatement[] = [];
  if (legacy) {
    const password = data.get("password");
    if (
      typeof password !== "string" ||
      !password ||
      password.length > 256 ||
      password.includes("\0") ||
      !compareSync(password, user.password_hash)
    )
      return reject();
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
    const next = "v1:" + salt + ":" + (await verifier(value, salt));
    // Conditional update prevents overwriting a concurrent reset.
    const changed = await sql(
      db,
      "UPDATE users SET password_hash=? WHERE id=? AND church_id=? AND is_approved=1 AND email=? AND password_hash=? RETURNING id",
      next,
      user.id,
      user.church_id,
      email,
      user.password_hash,
    ).first();
    if (!changed) return reject();
    upgrade.push(audit(db, user, "actualizar credencial", "conta"));
  } else {
    const [version, salt, expected] = user?.password_hash.split(":") ?? [
      "",
      "0".repeat(32),
      "0".repeat(64),
    ];
    const result = await verifier(value, salt || "");
    if (
      !user ||
      version !== "v1" ||
      expected?.length !== 64 ||
      !crypto.subtle.timingSafeEqual(enc.encode(result), enc.encode(expected))
    )
      return c.redirect("/login?erro=1", 303);
  }
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  await db.batch([
    ...upgrade,
    sql(
      db,
      "DELETE FROM sessions WHERE expires_at<=unixepoch() OR token_hash=?",
      await digest(getCookie(c, cookie) ?? ""),
    ),
    sql(
      db,
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,unixepoch()+?)",
      await digest(token),
      user.id,
      seconds,
    ),
    sql(
      db,
      "DELETE FROM registo_atividades WHERE action='tentativa' AND entity_id=?",
      account,
    ),
    audit(db, user, "entrar", "sessão"),
  ]);
  setCookie(c, cookie, token, { ...options, maxAge: seconds });
  return c.redirect("/dashboard", 303);
}
export const authenticate: MiddlewareHandler<Env> = async (c, next) => {
  const token = getCookie(c, cookie);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return c.redirect("/login", 303);
  const hash = await digest(token);
  const user = await sql(
    c.env.DB,
    `SELECT u.id,u.name,u.church_id,u.role,ch.name church FROM sessions s JOIN users u ON u.id=s.user_id
 JOIN churches ch ON ch.id=u.church_id WHERE token_hash=? AND expires_at>unixepoch() AND u.is_approved=1`,
    hash,
  ).first<Actor>();
  if (!user) return c.redirect("/login", 303);
  c.set("user", user);
  c.set("session", hash);
  await next();
};
export async function logout(c: Ctx) {
  await c.env.DB.batch([
    sql(c.env.DB, "DELETE FROM sessions WHERE token_hash=?", c.var.session),
    audit(c.env.DB, c.var.user, "sair", "sessão"),
  ]);
  setCookie(c, cookie, "", { ...options, maxAge: 0 });
  return c.redirect("/login", 303);
}
