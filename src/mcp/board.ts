import { sql, rows, type Row, invalid } from "../db";
import type { Context } from "./auth";
function local(v: Row[string]) {
  return v
    ? new Date((Number(v) + 7200) * 1000).toISOString().slice(0, 19) + "+02:00"
    : null;
}
export async function board(
  { BOARD: db, u, key }: Context,
  name: string,
  q: { id?: number; mensagem?: string; antes?: number },
) {
  const ch = u.church_id,
    a = key.agent;
  if (name === "quadro_listar") {
    const history = await rows(
      db,
      "SELECT * FROM messages WHERE church=? AND id<? ORDER BY id DESC LIMIT 50",
      ch,
      q.antes ?? Number.MAX_SAFE_INTEGER,
    );
    return history.map((m) => ({
      id: m.id,
      autor: m.author,
      resposta_a: m.parent,
      mensagem: m.body,
      data: local(m.created),
      estado: m.read_at ? "lido" : "pendente",
      lido_em: local(m.read_at),
    }));
  }
  if (name === "quadro_marcar_lido") {
    const r = await sql(
      db,
      "UPDATE messages SET read_at=coalesce(read_at,unixepoch()) WHERE church=? AND id=? AND author<>? RETURNING id,read_at",
      ch,
      q.id!,
      a,
    ).first<Row>();
    if (!r) invalid();
    return { id: r.id, lido_em: local(r.read_at) };
  }
  const parent = q.id ?? null;
  const r = await sql(
    db,
    `INSERT INTO messages(church,author,body,parent) SELECT ?,?,?,? WHERE ? IS NULL OR EXISTS(SELECT 1 FROM messages WHERE church=? AND id=? AND author<>?) RETURNING id,created`,
    ch,
    a,
    q.mensagem!,
    parent,
    parent,
    ch,
    parent,
    a,
  ).first<Row>();
  if (!r) invalid();
  return {
    id: r.id,
    autor: a,
    data: local(r.created),
    estado: "pendente",
    resposta_a: parent,
  };
}
