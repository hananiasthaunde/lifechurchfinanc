import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
const password = process.env.TEST_PASSWORD;
if (!password) throw new Error("Indique a senha local em TEST_PASSWORD.");
const url = "http://127.0.0.1:" + (process.env.TEST_PORT || "8787");
const browser = await chromium.launch({
  channel: process.env.TEST_BROWSER || "chrome",
});
mkdirSync("test-results", { recursive: true });
try {
  for (const path of [
    "/login.php",
    "/index.php",
    "/register.php",
    "/.assetsignore",
    "/data/database.sql",
  ]) {
    assert.equal((await fetch(url + path)).status, 404, path);
  }
  const page = await browser.newPage({
    viewport: { width: 1366, height: 900 },
  });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url() + " " + r.status());
  });
  async function capture(name: string) {
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.screenshot({
      path: "test-results/" + name + ".png",
      fullPage: true,
    });
  }
  await page.goto(url);
  await capture("home");
  await page.getByText("Aceder ao portal").click();
  await capture("login");
  await page.fill("[name=email]", "admin@example.invalid");
  await page.fill("#password", password);
  await page.click("button[type=submit], #login button");
  await page.waitForURL(url + "/dashboard");
  await capture("dashboard");
  for (const w of [1280, 375]) {
    await page.setViewportSize({ width: w, height: 820 });
    for (const p of [
      "dashboard",
      "entradas",
      "entradas/novo",
      "entradas/s1/editar",
      "despesas",
      "despesas/e1/editar",
      "membros",
      "categorias",
      "celulas",
      "orcamento",
      "presencas",
      "relatorios",
      "actividade",
    ]) {
      await page.goto(url + "/" + p);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
        p + " " + w,
      );
      if (
        w === 375 &&
        ["dashboard", "entradas/s1/editar", "relatorios"].includes(p)
      )
        await capture("mobile-" + p.replaceAll("/", "-"));
    }
  }
  await page.goto(url + "/entradas/novo");
  await page.fill("[name=offering]", "16,05");
  assert.match(await page.locator("#total").innerText(), /16[.,]05 MZN/);
  await page.click("[data-add]");
  assert.equal(await page.locator("[name=item]").count(), 2);
  await page.locator("[data-remove]").last().click();
  assert.equal(await page.locator("[name=item]").count(), 1);
  await page.click('[aria-label="Abrir menu"]');
  await page.click('form[action="/logout"] button');
  await page.waitForURL(url + "/login");
  assert.deepEqual(errors, []);
  console.log(
    "Chrome OK • sessão, 13 páginas em 2 larguras, linhas dinâmicas, menu móvel, saída",
  );
} finally {
  await browser.close();
}
