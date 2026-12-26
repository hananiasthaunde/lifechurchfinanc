import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { proof, verifier } from "../src/password.ts";

const password = randomBytes(18).toString("base64url");
const email = "admin@example.invalid";
const salt = randomBytes(16).toString("hex");
const hash = await verifier(await proof(email, password), salt);
const sql = `
INSERT OR IGNORE INTO churches(id,name) VALUES ('demo','Life Church • Demonstração');
INSERT INTO users(id,church_id,name,email,password_hash,role,is_approved)
VALUES ('demo-admin','demo','Ana Exemplo','${email}','v1:${salt}:${hash}','admin',1)
ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash WHERE users.church_id='demo' AND users.email=excluded.email;
DELETE FROM sessions WHERE user_id='demo-admin';
INSERT OR IGNORE INTO categories(id,church_id,name,type) VALUES
('culto','demo','Culto de domingo','entrada'),('ofertas','demo','Ofertas','entrada'),
('material','demo','Material de escritório','saida'),('transporte','demo','Transporte','saida');
INSERT OR IGNORE INTO celulas(id,church_id,nome,lider,dia_encontro,horario,endereco)
VALUES ('esperanca','demo','Esperança','Bela Exemplo','Sábado','15:00','Sala A');
INSERT OR IGNORE INTO members(id,church_id,name,active,celula_id) VALUES
('m1','demo','Bela Exemplo',1,'esperanca'),('m2','demo','Carlos Exemplo',1,NULL),('m3','demo','Dora Exemplo',0,NULL);
INSERT OR IGNORE INTO service_reports(id,church_id,user_id,service_date,theme,category_id,offering_cents,special_offering_cents,amount_cents)
VALUES ('s1','demo','demo-admin',date('now','+2 hours','-6 days'),'Fé e esperança','culto',100000,10000,150000),
('s2','demo','demo-admin',date('now','+2 hours','-2 days'),'Gratidão','ofertas',85000,0,85000);
INSERT INTO tithes(church_id,report_id,tither_name,amount_cents)
SELECT 'demo','s1','Bela Exemplo',40000 WHERE NOT EXISTS(SELECT 1 FROM tithes WHERE report_id='s1');
INSERT OR IGNORE INTO expenses(id,church_id,user_id,category_id,transaction_date,description,paid_to,received_by,amount_cents)
VALUES ('e1','demo','demo-admin','material',date('now','+2 hours','-4 days'),'[{"name":"Papel","qty":2,"price":7500}]','Papelaria Exemplo','Ana Exemplo',15000),
('e2','demo','demo-admin','transporte',date('now','+2 hours'),'[{"name":"Deslocação","qty":1,"price":25000}]','Transportes Exemplo','Ana Exemplo',25000);
`;
mkdirSync(".wrangler", { recursive: true });
const file = ".wrangler/" + crypto.randomUUID() + ".sql";
writeFileSync(file, sql, { mode: 0o600 });
try {
  execFileSync(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "DB",
      "--local",
      "--file",
      file,
    ],
    { stdio: "inherit" },
  );
  console.log("Acesso local fictício", email, password);
} finally {
  unlinkSync(file);
}
