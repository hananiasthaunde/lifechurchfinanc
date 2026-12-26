import { Hono } from "hono";
import { download } from "./pdf";
import { HTTPException } from "hono/http-exception";
import { bodyLimit } from "hono/body-limit";
import { authenticate, login, logout } from "./auth";
import { type Env, rows, modules } from "./db";
import { dashboard, attendance, report, activity } from "./routes/reports";
import { save } from "./routes/records";
import { errorPage, loginPage, home } from "./views/layout";
import { list } from "./views/lists";
import { form } from "./views/forms";

const app = new Hono<Env>();
app.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "same-origin");
  if (c.req.method === "POST") {
    if (c.req.header("Origin") !== new URL(c.req.url).origin)
      throw new HTTPException(403, {
        message: "Origem do formulário inválida.",
      });
    if (
      c.req.header("Content-Type")?.split(";")[0] !==
      "application/x-www-form-urlencoded"
    )
      return c.text("Formato inválido.", 415);
  }
  await next();
});
app.use(
  "*",
  bodyLimit({
    maxSize: 128 * 1024,
    onError: (c) => c.text("Formulário demasiado grande.", 413),
  }),
);
app.get("/api/health", async (c) => {
  const tables = await rows(
    c.env.DB,
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name!='d1_migrations'`,
  );
  const expected = [
    "churches",
    "users",
    "sessions",
    "members",
    "categories",
    "tithes",
    "expenses",
    "budgets",
    "celulas",
    "attendances",
    "service_reports",
    "celula_relatorios",
    "registo_atividades",
  ];
  const ok =
    tables.length === expected.length &&
    expected.every((name) => tables.some((r) => r.name === name));
  return c.json({ ok, tables: tables.length }, ok ? 200 : 503);
});
app.get("/", (c) => c.html(home()));
app.get("/login", (c) => c.html(loginPage(!!c.req.query("erro"))));
app.post("/login", login);
app.use("*", async (c, next) => {
  const part = c.req.path.split("/")[1];
  if (
    !Object.hasOwn(modules, part) &&
    ![
      "dashboard",
      "logout",
      "presencas",
      "actividade",
      "relatorios",
      "relatorios.csv",
      "pdf",
    ].includes(part)
  )
    return c.notFound();
  return authenticate(c, next);
});
app.post("/logout", logout);
app.get("/dashboard", dashboard);
app.get("/pdf/:kind", download);
app.get("/relatorios", report);
app.get("/relatorios.csv", report);
app.get("/actividade", activity);
app.get("/presencas", attendance);
app.post("/presencas", attendance);
app.get("/:module", list);
app.get("/:module/novo", form);
app.get("/:module/:id/editar", form);
app.post("/:module", save);
app.post("/:module/:id", save);
app.post("/:module/:id/eliminar", save);
app.notFound((c) => c.html(errorPage("Página não encontrada."), 404));
app.onError((err, c) => {
  if (err instanceof HTTPException)
    return c.html(errorPage(err.message), err.status);
  if (err.message.includes("saldo_insuficiente"))
    return c.html(errorPage("Saldo insuficiente para esta operação."), 409);
  if (err.message.includes("UNIQUE constraint"))
    return c.html(errorPage("Já existe um registo com estes dados."), 409);
  if (err.message.includes("FOREIGN KEY"))
    return c.html(
      errorPage("A referência é inválida ou o registo está em uso."),
      409,
    );
  return c.html(errorPage("Erro interno. Tente novamente."), 500);
});
export default app;
