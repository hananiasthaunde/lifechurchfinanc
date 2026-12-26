import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_splitSqlQuery } from "wrangler";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { PDFDocument } from "pdf-lib";
const bundle = await build({
  entryPoints: ["src/mcp/index.ts"],
  bundle: true,
  format: "esm",
  write: false,
});
const tokens = Array.from({ length: 4 }, () =>
  randomBytes(32).toString("base64url"),
);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const grants = tokens.map((t, i) => ({
  agent: i === 1 ? "seline" : "grace",
  userId: "u",
  churchId: "a",
  sha256: hash(t),
  expires: Math.floor(Date.now() / 1000) + (i === 3 ? -1 : 900),
  scopes: i === 2 ? ["leitura"] : ["quadro", "leitura", "escrita", "pdf"],
}));
const mf = new Miniflare(
  convertV4MiniflareOptions({
    script: bundle.outputFiles[0].text,
    modules: true,
    compatibilityDate: "2026-12-01",
    bindings: { MCP_CLIENTS: JSON.stringify(grants) },
    d1Databases: ["DB", "BOARD"],
  }),
);
const url = new URL("https://test.invalid/mcp");
async function connect(i: number) {
  const client = new Client({ name: "teste", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: "Bearer " + tokens[i] } },
      fetch: async (input, init) => {
        const r = new Request(input, init);
        const res = await mf.dispatchFetch(r.url, {
          method: r.method,
          headers: Object.fromEntries(r.headers),
          body: r.method === "POST" ? await r.text() : undefined,
        });
        return new Response(
          res.status === 202 || res.status === 204 ? null : await res.text(),
          { headers: Object.fromEntries(res.headers), status: res.status },
        );
      },
    }),
  );
  return client;
}
try {
  const db = await mf.getD1Database("DB"),
    board = await mf.getD1Database("BOARD");
  for (const [d, path] of [
    [db, "migrations/0001_initial.sql"],
    [board, "mcp/migrations/0001_board.sql"],
  ] as const)
    await d.batch(
      unstable_splitSqlQuery(readFileSync(path, "utf8")).map((s) =>
        d.prepare(s),
      ),
    );
  await db.batch(
    [
      "INSERT INTO churches(id,name) VALUES('a','Life Church Tete'),('b','Fictícia')",
      "INSERT INTO users(id,church_id,name,email,password_hash,role,is_approved) VALUES('u','a','Teste','teste@example.invalid','','admin',1)",
      "INSERT INTO categories VALUES('in','a','Entrada','entrada'),('out','a','Despesa','saida')",
      "INSERT INTO celulas(id,church_id,nome,lider,dia_encontro,horario,endereco) VALUES('cell','a','Teste','Líder','Sábado','09:00','Sala')",
    ].map((s) => db.prepare(s)),
  );
  for (const t of ["", tokens[3]])
    assert.equal(
      (
        await mf.dispatchFetch(url.href, {
          method: "POST",
          headers: { authorization: "Bearer " + t },
        })
      ).status,
      401,
    );
  assert.equal(
    (
      await mf.dispatchFetch(url.href, {
        method: "POST",
        headers: { origin: "https://other.invalid" },
      })
    ).status,
    403,
  );
  const grace = await connect(0),
    seline = await connect(1),
    reader = await connect(2);
  assert.equal((await grace.listTools()).tools.length, 15);
  assert.equal((await reader.listTools()).tools.length, 4);
  let calls = 0;
  async function call(
    name: string,
    args: Record<string, unknown> = {},
    client = grace,
    error = false,
  ) {
    const r = await client.callTool({ name, arguments: args });
    const part = (r.content as { text: string }[])[0];
    calls++;
    assert.equal(
      Boolean(r.isError),
      error,
      name + " " + part.text?.slice(0, 140),
    );
    return JSON.parse(part.text);
  }
  const msg = await call("quadro_enviar", {
    mensagem: "texto fictício reservado",
  });
  await call("quadro_marcar_lido", { id: msg.id }, grace, true);
  await call("quadro_marcar_lido", { id: msg.id }, seline);
  await call("quadro_responder", { id: msg.id, mensagem: "Recebido" }, seline);
  const history = await call("quadro_listar");
  assert.equal(history[1].estado, "lido");
  assert.equal(history[0].resposta_a, msg.id);
  assert.match(history[1].data, /\+02:00$/);
  await call("quadro_listar", {}, reader, true);
  const culto = "lifechurch_lancar_culto",
    expense = "lifechurch_lancar_despesa",
    edit = "lifechurch_actualizar_registo";
  const entry = {
    data: "2026-01-03",
    categoria: "in",
    tema: "Esperança",
    adultos_membros: 4,
    adultos_visitantes: 1,
    criancas_membros: 2,
    criancas_visitantes: 0,
    adultos_salvos: 1,
    criancas_salvas: 0,
    oferta_cents: 300,
    especial_cents: 100,
    dizimos: [{ nome: "Fictício", amount_cents: 200 }],
    total_cents: 600,
  };
  const bill = {
    data: "2026-01-04",
    categoria: "out",
    pago_a: "Loja",
    responsavel: "Teste",
    artigos: [{ nome: "Papel", quantidade: 2, preco_cents: 100 }],
    total_cents: 200,
  };
  async function approve(name: string, args: Record<string, unknown>) {
    const p = await call(name, args);
    assert.equal(p.estado, "pendente");
    assert.equal(hash(JSON.stringify(p.parametros)), p.sha256);
    await board
      .prepare(
        "UPDATE approvals SET approved_by='teste' WHERE id=? AND digest=?",
      )
      .bind(p.aprovacao, p.sha256)
      .run();
    return { ...args, aprovacao: p.aprovacao };
  }
  await call(culto, entry, reader, true);
  await call(culto, { ...entry, total_cents: 599 }, grace, true);
  await call(culto, { ...entry, aprovacao: crypto.randomUUID() }, grace, true);
  const approved = await approve(culto, entry);
  assert.equal((await call("lifechurch_dashboard")).balance_cents, 0);
  await call(culto, { ...approved, tema: "Outro" }, grace, true);
  await call(culto, approved, seline, true);
  const service = await call(culto, approved);
  await call(culto, approved, grace, true);
  await call(culto, await approve(culto, entry), grace, true);
  const paid = await call(expense, await approve(expense, bill));
  const over = {
    ...bill,
    total_cents: 1000,
    artigos: [{ nome: "Teste", quantidade: 1, preco_cents: 1000 }],
  };
  await call(expense, await approve(expense, over), grace, true);
  await call(expense, await approve(expense, bill), grace, true);
  assert.equal((await call("lifechurch_dashboard")).balance_cents, 400);
  const change = {
    registo: { ...entry, oferta_cents: 500, total_cents: 800 },
    id: service.id,
    total_anterior_cents: 600,
  };
  await call(
    edit,
    await approve(edit, { ...change, total_anterior_cents: 100 }),
    grace,
    true,
  );
  await call(edit, await approve(edit, change));
  assert.equal((await call("lifechurch_dashboard")).balance_cents, 600);
  assert.equal((await call("lifechurch_listar_entradas")).length, 1);
  await db.prepare("UPDATE users SET role='pastor'").run();
  await call(culto, entry, grace, true);
  await db.prepare("UPDATE users SET role='tesoureiro'").run();
  await call(
    "lifechurch_pdf_celula",
    { id: "cell", mes: "2026-01" },
    grace,
    true,
  );
  await db.prepare("UPDATE users SET role='admin'").run();
  assert.equal(
    (await call("lifechurch_listar_despesas", { categoria: "in" })).length,
    0,
  );
  assert.equal(
    (await call("lifechurch_relatorio", { ate: "2026-01-03" })).net,
    800,
  );
  for (const [k, args] of Object.entries({
    culto: { id: service.id },
    despesa: { id: paid.id },
    celula: { id: "cell", mes: "2026-01" },
    relatorio: {},
  })) {
    const r = await grace.callTool({
      name: "lifechurch_pdf_" + k,
      arguments: args,
    });
    const resource = (
      r.content as { resource: { blob: string; mimeType: string } }[]
    )[0].resource;
    assert.equal(resource.mimeType, "application/pdf");
    assert.equal(
      (
        await PDFDocument.load(Buffer.from(resource.blob, "base64"))
      ).getPageCount(),
      1,
    );
    calls++;
  }
  await db.prepare("UPDATE users SET role='membro'").run();
  assert.equal((await grace.listTools()).tools.length, 4);
  await call("lifechurch_dashboard", {}, grace, true);
  await call("lifechurch_pdf_culto", { id: service.id }, grace, true);
  await call(expense, bill, grace, true);
  const logs = (await board.prepare("SELECT * FROM audit").all()).results;
  assert.equal(logs.length, calls);
  assert.doesNotMatch(JSON.stringify(logs), /reservado|Fictício|Esperança/);
  await db.prepare("UPDATE users SET is_approved=0").run();
  assert.equal(
    (
      await mf.dispatchFetch(url.href, {
        method: "POST",
        headers: { authorization: "Bearer " + tokens[0] },
      })
    ).status,
    401,
  );
  await Promise.all([grace.close(), seline.close(), reader.close()]);
  console.log(
    "OK • cliente MCP oficial • 15 ferramentas • " +
      calls +
      " chamadas auditadas • escopos, quadro, aprovação, duplicados, D1 e PDFs",
  );
} finally {
  await mf.dispose();
}
