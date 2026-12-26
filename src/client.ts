import { proof } from "./password.ts";
const login = document.querySelector<HTMLFormElement>("#login");
if (login && crypto.subtle) {
  const button = login.querySelector("button")!;
  const status = document.querySelector("#login-status")!;
  status.textContent = "";
  button.disabled = false;
  login.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    const input = login.querySelector<HTMLInputElement>("#password")!;
    try {
      login.querySelector<HTMLInputElement>("[name=proof]")!.value =
        await proof(
          login.querySelector<HTMLInputElement>("[name=email]")!.value,
          input.value,
        );
      // Só o servidor verifica bcrypt. Não guardar a senha no armazenamento local.
      input.name = "password";
      login.submit();
      input.value = "";
      input.removeAttribute("name");
    } catch {
      status.textContent = "Não foi possível validar a senha neste navegador.";
      button.disabled = false;
    }
  });
  window.addEventListener("pageshow", () => {
    button.disabled = false;
  });
}
document.addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (!button) return;
  if (button.hasAttribute("data-menu")) document.body.classList.toggle("open");
  if (button.hasAttribute("data-back")) history.back();
  if (button.hasAttribute("data-print")) window.print();
  if (button.hasAttribute("data-add")) {
    const list = document.querySelector("#lines")!;
    const line = list.firstElementChild!.cloneNode(true) as HTMLElement;
    line
      .querySelectorAll("input")
      .forEach((i) => (i.value = i.name === "qty" ? "1" : ""));
    list.append(line);
    line.querySelector("input")?.focus();
  }
  if (button.hasAttribute("data-remove")) {
    const line = button.closest(".line")!;
    if (line.parentElement!.children.length > 1) line.remove();
    else
      line
        .querySelectorAll("input")
        .forEach((i) => (i.value = i.name === "qty" ? "1" : ""));
  }
  updateTotal();
});
document.querySelectorAll("form[data-delete]").forEach((form) =>
  form.addEventListener("submit", (event) => {
    if (!confirm("Eliminar este registo? Esta acção é irreversível."))
      event.preventDefault();
  }),
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") document.body.classList.remove("open");
});
function updateTotal() {
  const total = document.querySelector<HTMLOutputElement>("#total");
  if (!total) return;
  let sum = 0;
  for (const input of document.querySelectorAll<HTMLInputElement>(
    'input[inputmode="decimal"]',
  )) {
    const raw = input.value.trim() || "0";
    const [whole, part = ""] = raw.split(/[,.]/);
    const qty = Number(
      input.closest(".line")?.querySelector<HTMLInputElement>('[name="qty"]')
        ?.value ?? 1,
    );
    if (
      !/^\d{1,10}([.,]\d{1,2})?$/.test(raw) ||
      !Number.isSafeInteger(qty) ||
      qty <= 0
    ) {
      total.value = "Verifique os valores e as quantidades.";
      return;
    }
    sum += (Number(whole) * 100 + Number(part.padEnd(2, "0"))) * qty;
  }
  total.value =
    Number.isSafeInteger(sum) && sum <= 999999999999
      ? "Total · " +
        (sum / 100).toLocaleString("pt-MZ", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }) +
        " MZN"
      : "Total acima do limite.";
}
document.addEventListener("input", updateTotal);
updateTotal();
