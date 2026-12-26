const bytes = new TextEncoder();
export function hex(data: ArrayBuffer) {
  return Array.from(new Uint8Array(data), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
async function derive(input: string, salt: string, iterations: number) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(input),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: bytes.encode(salt), iterations },
      key,
      256,
    ),
  );
}
// A derivação mais cara corre no dispositivo do utilizador. A prova é confidencial.
export function proof(email: string, password: string) {
  return derive(
    password,
    "lifechurchfinanc:v1:" + email.trim().toLowerCase(),
    600000,
  );
}
export function verifier(value: string, salt: string) {
  return derive(value, salt, 10000);
}
export async function digest(value: string) {
  return hex(await crypto.subtle.digest("SHA-256", bytes.encode(value)));
}
