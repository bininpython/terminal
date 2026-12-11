import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(18000);
  page.on("pageerror", (err) => console.error(err.message));
  page.on("requestfailed", (r) =>
    console.log(r.url().slice(0, 80), r.failure()?.errorText),
  );
  const input = page.getByLabel("Comando", { exact: true });
  const enter = async (value) => {
    await input.fill(value);
    await input.press("Enter");
  };
  async function layout() {
    const result = await page.evaluate(() => {
      const visible = document
        .querySelector("section.active")
        .getBoundingClientRect();
      return [
        document.documentElement.scrollWidth - innerWidth,
        document.querySelector("footer").getBoundingClientRect().top -
          visible.bottom,
        document.documentElement.scrollHeight - innerHeight,
      ];
    });
    console.log("overflow X, gap, overflow Y", result);
    assert.ok(result[0] <= 0 && result[1] >= 0 && result[2] <= 0);
  }
  const response = page.waitForResponse((r) => r.url().endsWith("/api/macro"));
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:3000", {
    waitUntil: "domcontentloaded",
  });
  const data = await (await response).json();
  for (const [a, r] of Object.entries(data))
    console.log(a, r.state, r.items.length);
  await page.locator(".checks a.ok").first().waitFor();
  await page.waitForTimeout(4500);
  await page.screenshot({ path: "test-results/desktop.png" });
  await layout();
  console.log(
    "chart frames",
    page.frames().map((f) => f.url().slice(0, 90)),
  );
  await page.keyboard.press("/");
  await input.pressSequentially("agen");
  await input.press("Tab");
  assert.equal(await input.inputValue(), "agenda hoje");
  await input.press("Enter");
  await page.getByRole("button", { name: "Hoje", pressed: true }).waitFor();
  await input.press("ArrowUp");
  assert.equal(await input.inputValue(), "agenda hoje");
  await input.press("ArrowDown");
  assert.equal(await input.inputValue(), "");
  await enter("agenda semana");
  await page.getByRole("button", { name: "Semana", pressed: true }).waitFor();
  await enter("invalido");
  await page.getByText(/Comando desconhecido/).waitFor();
  await input.press("Escape");
  await page.locator("aside").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 844 });
  await enter("feed fed");
  await page.locator("section.active a.row").first().waitFor();
  await enter("limpar");
  await layout();
  await page.screenshot({ path: "test-results/mobile.png" });
  await enter("evento cpi");
  if (!data.BLS.items.length)
    await page.getByText(/Sem registros de CPI/).waitFor();
  const opened = page.waitForEvent("popup");
  await enter("evento pce");
  const popup = await opened;
  await popup.waitForURL("https://www.bea.gov/**", { waitUntil: "commit" });
  await popup.close();
  await page
    .locator("section.active .row .tag", { hasText: "PCE" })
    .first()
    .waitFor();
  await layout();
  await enter("ouro");
  await page.locator(".chart.active").waitFor();
  await enter("ajuda");
  await layout();
  await enter("limpar");
  await page.screenshot({ path: "test-results/chart.png" });
  await page.setViewportSize({ width: 360, height: 740 });
  await layout();
  await page.route("**/embed-widget-advanced-chart.js", (r) => r.abort());
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('.empty a[href*="tradingview"]').waitFor();
  await layout();
  console.log("UI OK");
} finally {
  await browser.close();
}
