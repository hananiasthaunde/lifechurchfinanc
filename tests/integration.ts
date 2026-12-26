import assert from "node:assert/strict";
import { hashSync } from "bcryptjs";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_splitSqlQuery } from "wrangler";
import { proof, verifier, digest } from "../src/password.ts";

const bundle = await build({
  entryPoints: ["src/index.ts"],
  format: "esm",
  bundle: true,
  write: false,
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    script: bundle.outputFiles[0].text,
    modules: true,
    d1Databases: ["DB"],
    compatibilityDate: "2026-12-01",
  }),
);
try {
  const db = await mf.getD1Database("DB");
  const schema = readFileSync("migrations/0001_initial.sql", "utf8");
  await db.batch(unstable_splitSqlQuery(schema).map((s) => db.prepare(s)));
  const origin = "https://test.invalid";
  let cookie = "";
  let requests = 0;
  type Data = Record<string, string | string[]>;
  async function request(
    path: string,
    data?: Data,
    status = data ? 303 : 200,
    source = origin,
  ) {
    const body = new URLSearchParams();
    for (const [key, v] of Object.entries(data || {}))
      for (const s of [v].flat()) body.append(key, s);
    const res = await mf.dispatchFetch(origin + path, {
      method: data ? "POST" : "GET",
      headers: {
        cookie,
        origin: source,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: data ? body.toString() : undefined,
      redirect: "manual",
    });
    requests++;
    assert.equal(res.status, status, path + " " + res.status);
    return res;
  }
  const get = async (path: string) => (await request(path)).text();
  const value = async (s: string) =>
    Object.values((await db.prepare(s).first())!)[0];
  assert.deepEqual(JSON.parse(await get("/api/health")), {
    ok: true,
    tables: 13,
  });
  await request("/dashboard", undefined, 303);
  const email = "admin@example.invalid",
    salt = crypto.randomUUID(),
    secret = await proof(email, crypto.randomUUID());
  const hash = await verifier(secret, salt);
  await db.batch([
    db.prepare("INSERT INTO churches(id,name) VALUES ('a','A'),('b','B')"),
    db
      .prepare(
        "INSERT INTO users(id,church_id,name,email,password_hash,role,is_approved) VALUES('u','a','Teste',?,?,'admin',1)",
      )
      .bind(email, "v1:" + salt + ":" + hash),
    db.prepare(
      "INSERT INTO categories VALUES ('foreign','b','Fora','entrada')",
    ),
  ]);
  const bad = await request("/login", { email, proof: "0".repeat(64) });
  assert.equal(bad.headers.get("set-cookie"), null);
  const login = await request("/login", { email, proof: secret });
  const header = login.headers.get("set-cookie")!;
  assert.match(header, /HttpOnly/i);
  assert.match(header, /Secure/i);
  assert.match(header, /SameSite=Lax/i);
  cookie = header.split(";")[0];
  assert.equal(
    await value("SELECT token_hash FROM sessions"),
    await digest(cookie.split("=")[1]),
  );
  await request("/logout", {}, 403, "https://other.invalid");
  await request("/categorias/foreign/editar", undefined, 404);
  await request("/categorias/foreign/eliminar", {}, 404);
  assert.doesNotMatch(await get("/categorias"), /Fora/);
  const create = async (key: string, data: Data, table = key) => {
    await request("/" + key, data);
    return String(
      await value(
        "SELECT id FROM " +
          table +
          " WHERE church_id='a' ORDER BY rowid DESC LIMIT 1",
      ),
    );
  };
  const remove = async (key: string, id: string, status = 303) =>
    request("/" + key + "/" + id + "/eliminar", {}, status);
  const income = await create(
    "categorias",
    { name: "Oferta", type: "entrada" },
    "categories",
  );
  const expense = await create(
    "categorias",
    { name: "Equipamento", type: "saida" },
    "categories",
  );
  await request("/categorias/" + income, { name: "Ofertas", type: "entrada" });
  const member = await create(
    "membros",
    { name: "Teste", active: "1" },
    "members",
  );
  await request("/membros/" + member, { name: "<em>Outro</em>", active: "1" });
  assert.match(await get("/membros"), /&lt;em&gt;Outro/);
  const entry = {
    theme: "=Exemplo",
    category_id: income,
    service_date: "2026-01-01",
    offering: "10,09",
    special_offering: "2.10",
    item: ["A", "B"],
    price: ["0,01", "0,80"],
  };
  await request("/entradas", { ...entry, category_id: "foreign" }, 409);
  await request("/entradas", { ...entry, category_id: expense }, 409);
  await request("/entradas", { ...entry, offering: "2,005" }, 400);
  await request("/entradas", { ...entry, service_date: "2026-02-29" }, 400);
  const id = await create("entradas", entry, "service_reports");
  const balance = () =>
    value("SELECT balance_cents FROM churches WHERE id='a'");
  assert.equal(await balance(), 1300);
  assert.equal(await value("SELECT count(*) FROM tithes"), 2);
  await request("/entradas/" + id, { ...entry, offering: "11.09" });
  assert.equal(await balance(), 1400);
  assert.equal(await value("SELECT count(*) FROM tithes"), 2);
  const bill = {
    paid_to: "Loja",
    received_by: "Ana",
    category_id: expense,
    transaction_date: "2026-01-02",
    item: ["Papel", "Caneta"],
    price: ["1.05", "0.95"],
    qty: ["2", "2"],
  };
  const out = await create("despesas", bill, "expenses");
  assert.equal(await balance(), 1000);
  await request("/despesas/" + out, { ...bill, qty: ["3", "2"] });
  assert.equal(await balance(), 895);
  await request("/despesas/" + out, { ...bill, qty: ["30", "2"] }, 409);
  await remove("entradas", id, 409);
  await remove("categorias", expense, 409);
  assert.equal(await balance(), 895);
  assert.match(await get("/dashboard"), /8,95 MZN/);
  assert.doesNotMatch(await get("/despesas?de=2026-01-03"), /Loja/);
  assert.doesNotMatch(await get("/entradas?categoria=" + expense), /=Exemplo/);
  const csv = await get("/relatorios.csv?ate=2026-01-01");
  assert.match(csv, /'=Exemplo/);
  assert.doesNotMatch(csv, /Loja/);
  await request("/presencas", { report: id, member });
  assert.match(await get("/presencas"), /1 membro presente/);
  const budget = await create(
    "orcamento",
    { category_id: expense, amount: "25", year: "2026" },
    "budgets",
  );
  assert.match(await get("/orcamento"), /300,00 MZN/);
  const cell = await create("celulas", {
    nome: "A",
    lider: "Teste",
    endereco: "Sala",
    horario: "10:00",
    dia_encontro: "Sábado",
  });
  await remove("celulas", cell);
  await remove("orcamento", budget);
  for (const role of ["pastor", "tesoureiro", "membro", "admin"]) {
    await db.prepare("UPDATE users SET role=?").bind(role).run();
    if (role === "pastor") {
      await request("/entradas", entry, 403);
      await get("/membros/novo");
    }
    if (role === "tesoureiro") {
      await request("/membros", undefined, 403);
      await get("/despesas/novo");
    }
    if (role === "membro") {
      await request("/relatorios.csv", undefined, 403);
      assert.doesNotMatch(await get("/dashboard"), /MZN/);
    }
  }
  await remove("despesas", out);
  await remove("entradas", id);
  assert.equal(await balance(), 0);
  assert.equal(await value("SELECT count(*) FROM tithes"), 0);
  await remove("categorias", expense);
  await remove("categorias", income);
  await remove("membros", member);
  assert.match(await get("/actividade"), /eliminar/);
  await db.prepare("UPDATE users SET is_approved=0").run();
  await request("/dashboard", undefined, 303);
  await db.prepare("UPDATE users SET is_approved=1").run();
  await request("/logout", {});
  await request("/dashboard", undefined, 303);
  assert.equal(await value("SELECT count(*) FROM sessions"), 0);
  const password = " ç " + crypto.randomUUID() + " ";
  const legacy = hashSync(password, 10).replace(/^\$2b\$/, "$2y$");
  const derived = await proof(email, password);
  await db
    .prepare("UPDATE users SET password_hash=?,is_approved=0 WHERE id='u'")
    .bind(legacy)
    .run();
  const credentials = { email: email.toUpperCase(), password, proof: derived };
  const attempt = async (input: Data) =>
    (await request("/login", input)).headers.get("set-cookie");
  assert.equal(await attempt(credentials), null);
  await db.prepare("UPDATE users SET is_approved=1 WHERE id='u'").run();
  assert.equal(
    await attempt({ ...credentials, password: password.trim() }),
    null,
  );
  assert.equal(await attempt({ email, proof: derived }), null);
  assert.equal(
    (await value("SELECT password_hash FROM users WHERE id='u'")) === legacy,
    true,
  );
  const upgraded = await attempt(credentials);
  assert.ok(upgraded);
  cookie = upgraded.split(";")[0];
  await get("/dashboard");
  assert.equal(
    await value("SELECT count(*) FROM users WHERE password_hash LIKE 'v1:%'"),
    1,
  );
  await request("/logout", {});
  const again = await attempt({ email, proof: derived });
  assert.ok(again);
  cookie = again.split(";")[0];
  await request("/logout", {});
  for (let i = 0; i < 8; i++)
    await request("/login", { email, proof: "0".repeat(64) });
  await request("/login", { email, proof: secret }, 429);
  console.log(
    "OK • " +
      requests +
      " pedidos • autenticação, papéis, igrejas, CRUD, saldo, filtros, presenças, orçamento, CSV, actividade",
  );
} finally {
  await mf.dispose();
}
