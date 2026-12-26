import { z } from "zod";
import { sql, date, invalid } from "../db";
import { digest, type Context } from "./auth";
export const id = z.string().min(1).max(160);
const amount = z.int().positive().max(999999999999),
  count = z.int().min(0).max(99999);
const common = {
  data: z.iso.date(),
  categoria: id,
  observacoes: z.string().max(1500).optional(),
  total_cents: amount,
};
const service = z.strictObject({
  ...common,
  tema: id,
  adultos_membros: count,
  adultos_visitantes: count,
  criancas_membros: count,
  criancas_visitantes: count,
  adultos_salvos: count,
  criancas_salvas: count,
  oferta_cents: amount.or(z.literal(0)),
  especial_cents: amount.or(z.literal(0)),
  dizimos: z.array(z.strictObject({ nome: id, amount_cents: amount })).max(80),
});
const expense = z.strictObject({
  ...common,
  pago_a: id,
  responsavel: id,
  artigos: z
    .array(
      z.strictObject({
        nome: id,
        preco_cents: amount,
        quantidade: count.min(1),
      }),
    )
    .min(1)
    .max(80),
});
const approval = { aprovacao: z.uuid().optional() };
export const createService = service.extend(approval),
  createExpense = expense.extend(approval);
export const update = z.strictObject({
  ...approval,
  id,
  total_anterior_cents: amount,
  registo: z.union([service, expense]),
});
type Input =
  | z.infer<typeof createService>
  | z.infer<typeof createExpense>
  | z.infer<typeof update>;
export async function write(ctx: Context, tool: string, input: Input) {
  const { u, key, DB: db, BOARD: b } = ctx;
  const edit = "registo" in input ? input : null;
  const v = "registo" in input ? input.registo : input;
  date(v.data);
  const total =
    "tema" in v
      ? v.dizimos.reduce(
          (n, t) => n + t.amount_cents,
          v.oferta_cents + v.especial_cents,
        )
      : v.artigos.reduce((n, x) => n + x.preco_cents * x.quantidade, 0);
  if (!Number.isSafeInteger(total) || total !== v.total_cents)
    invalid("O total não confere.");
  const table = "tema" in v ? "service_reports" : "expenses",
    day = "tema" in v ? "service_date" : "transaction_date";
  const ch = u.church_id,
    record = edit?.id ?? crypto.randomUUID();
  const { aprovacao, ...params } = input;
  const hash = await digest(JSON.stringify(params));
  const binding = [ch, u.id, key.agent, tool, hash];
  if (!aprovacao) {
    const proposal = crypto.randomUUID();
    await sql(
      b,
      "INSERT INTO approvals(id,church,actor,agent,tool,digest,expires) VALUES(?,?,?,?,?,?,unixepoch()+900)",
      proposal,
      ...binding,
    ).run();
    return {
      estado: "pendente",
      aprovacao: proposal,
      sha256: hash,
      parametros: params,
      validade_minutos: 15,
    };
  }
  const accepted = await sql(
    b,
    `UPDATE approvals SET used=unixepoch() WHERE id=? AND church=? AND actor=? AND agent=? AND tool=? AND digest=? AND expires>unixepoch() AND used IS NULL AND length(trim(approved_by))>0 RETURNING id`,
    aprovacao,
    ...binding,
  ).first();
  if (!accepted)
    invalid("Aprovação ausente, expirada, diferente ou já utilizada.");
  const fields: Record<string, string | number> = {
    category_id: v.categoria,
    [day]: v.data,
    comments: v.observacoes || "",
    ...("tema" in v
      ? {
          theme: v.tema,
          adults_members: v.adultos_membros,
          adults_visitors: v.adultos_visitantes,
          children_members: v.criancas_membros,
          children_visitors: v.criancas_visitantes,
          adult_saved: v.adultos_salvos,
          child_saved: v.criancas_salvas,
          offering_cents: v.oferta_cents,
          special_offering_cents: v.especial_cents,
        }
      : {
          paid_to: v.pago_a,
          received_by: v.responsavel,
          description: JSON.stringify(
            v.artigos.map((x) => ({
              name: x.nome,
              qty: x.quantidade,
              price: x.preco_cents,
            })),
          ),
        }),
  };
  // A condição faz parte da mesma instrução que grava o total. NULL anula o lote.
  const guard = `CASE WHEN EXISTS(SELECT 1 FROM ${table} WHERE church_id=? AND ${day}=? AND amount_cents=? AND id<>?) OR NOT EXISTS(SELECT 1 FROM users WHERE church_id=? AND id=? AND is_approved=1 AND role IN ('admin','tesoureiro')) THEN NULL ELSE ? END`;
  const args = [
    ...Object.values(fields),
    ch,
    v.data,
    total,
    record,
    ch,
    u.id,
    total,
  ];
  const names = Object.keys(fields);
  const statements = [
    edit
      ? sql(
          db,
          `UPDATE ${table} SET ${names.map((n) => n + "=?").join(",")},amount_cents=${guard} WHERE church_id=? AND id=? AND amount_cents=?`,
          ...args,
          ch,
          record,
          edit.total_anterior_cents,
        )
      : sql(
          db,
          `INSERT INTO ${table}(id,church_id,user_id,${names.join(",")},amount_cents) VALUES(?,?,?,${names.map(() => "?").join(",")},${guard})`,
          record,
          ch,
          u.id,
          ...args,
        ),
  ];
  // Impedir substituição de dízimos se o registo mudou desde a aprovação.
  statements.push(
    sql(
      db,
      `INSERT INTO registo_atividades(church_id,user_id,action,entity,entity_id) VALUES(?,?,CASE WHEN changes()=1 THEN ? ELSE NULL END,?,?)`,
      ch,
      u.id,
      "MCP " + key.agent + " " + tool + " " + aprovacao,
      table,
      record,
    ),
  );
  if ("tema" in v) {
    if (edit)
      statements.push(
        sql(
          db,
          "DELETE FROM tithes WHERE church_id=? AND report_id=?",
          ch,
          record,
        ),
      );
    statements.push(
      sql(
        db,
        `INSERT INTO tithes(church_id,report_id,tither_name,amount_cents) SELECT ?,?,json_extract(value,'$.nome'),json_extract(value,'$.amount_cents') FROM json_each(?)`,
        ch,
        record,
        JSON.stringify(v.dizimos),
      ),
    );
  }
  await db.batch(statements);
  return { estado: "gravado", id: record, amount_cents: total };
}
