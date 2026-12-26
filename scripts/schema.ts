// Apenas metadados. Nenhum dado de aplicação é lido ou exportado.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0001_initial.sql", "utf8"));
const query =
  "SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','index','trigger') AND sql IS NOT NULL AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name!='d1_migrations' ORDER BY name";
type ObjectInfo = { name: string; type: string; sql: string };
const expected = db.prepare(query).all() as ObjectInfo[];
db.close();
const target = process.argv.includes("--remote") ? "--remote" : "--local";
const output = execFileSync(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "d1",
    "execute",
    "DB",
    target,
    "--json",
    "--command",
    query,
  ],
  { encoding: "utf8" },
);
const actual = JSON.parse(output)[0].results as ObjectInfo[];
const normalize = (s: string) =>
  s
    .replace(/--[^\n]*/g, "")
    .trim()
    .replace(/\s+/g, " ");
const differences: string[] = [];
for (const row of expected) {
  const current = actual.find(
    (r) => r.name === row.name && r.type === row.type,
  );
  if (!current) differences.push("Em falta • " + row.name);
  else if (normalize(current.sql) !== normalize(row.sql))
    differences.push("DDL diferente • " + row.name);
}
for (const row of actual)
  if (!expected.some((e) => e.name === row.name))
    differences.push("Adicional • " + row.name);
if (differences.length) {
  console.error(differences.join("\n"));
  console.error(
    "[CONFIRMAR] Rever as diferenças antes da publicação. A formatação do SQL também pode causar divergências.",
  );
  process.exitCode = 1;
} else
  console.log("OK • " + expected.length + " definições verificadas " + target);
