import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    if (window === window.top) Date.now = () => Date.UTC(2001, 0, 1, 0, 0, 0);
  });
  const network = page.waitForResponse((r) => r.url().endsWith("/api/hora"));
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
  const { utc } = await (await network).json();
  const expected = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(utc);
  const sec = (t) => t.split(":").reduce((r, a) => r * 60 + Number(a), 0);
  const diff =
    (sec(await page.locator(".clock span").innerText()) -
      sec(expected) +
      86400) %
    86400;
  assert.ok(diff < 35);
  await page.locator(".dailyPanel summary").click();
  await page.locator(".rates").waitFor();
  await page.getByLabel("Janela diária").selectOption("120");
  await page.getByLabel("Variação anterior").selectOption("1");
  await page.locator(".rates").waitFor();
  await page.locator(".dailyPanel summary").click();
  await enter("simular");
  const modal = page.getByRole("dialog");
  await modal.waitFor();
  await modal.locator(".quoteLine strong", { hasText: "US$" }).waitFor();
  await modal.getByLabel("Preço-alvo (USD)").fill("3750");
  await modal.getByRole("button", { name: "Calcular probabilidade" }).click();
  await modal.locator(".chance").waitFor();
  console.log(await modal.locator(".outcome").innerText());
  await page.screenshot({ path: "test-results/simulacao.png" });
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await page.getByLabel("Ativo", { exact: true }).selectOption("BTCUSD");
  await page.locator(".autoForecast").click();
  await modal.locator(".chance").waitFor({ timeout: 32000 });
  assert.match(
    await modal.locator(".chance").innerText(),
    /de tocar o alvo em até 30 min/,
  );
  assert.match(
    await modal.locator(".closingRange").innerText(),
    /de terminar entre/,
  );
  assert.equal(await modal.locator("input").count(), 0);
  console.log(await modal.locator(".outcome").innerText());
  await page.screenshot({ path: "test-results/auto.png" });
  await page.keyboard.press("Escape");
  if (process.env.CHECK_HISTORY) {
    await enter("simular");
    await modal.getByLabel("Preço-alvo (USD)").fill("48100");
    await modal.getByRole("button", { name: "Calcular probabilidade" }).click();
    const save = modal.getByRole("button", { name: "Salvar no checklist" });
    await save.waitFor({ timeout: 32000 });
    assert.equal(await page.locator(".personal details").count(), 0);
    await save.click();
    await modal.getByText("✓ Salvo no checklist").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".personal details").first().waitFor();
    assert.match(await page.locator(".personal").innerText(), /48\.100,00/);
    await page.screenshot({ path: "test-results/checklist.png" });
    await enter("historico");
    await modal.locator(".record").first().waitFor();
    await modal.getByLabel("Modo do histórico").selectOption("manual");
    await modal
      .locator(".record")
      .filter({ hasText: "48.100,00" })
      .first()
      .click();
    assert.equal(await modal.locator(".record").count(), 1);
    await page.screenshot({ path: "test-results/historico.png" });
    await page.keyboard.press("Escape");
    await page.locator(".board .scoreGroup").first().waitFor();
  }
  await enter("historico");
  if (!process.env.CHECK_HISTORY) {
    const row = {
      asset: "BTCUSD",
      mode: "manual",
      start: 48000,
      goal: 48100,
      probability: 0.72,
      state: "hit",
      time: Date.parse("2026-12-11T16:00:00Z"),
      minutes: 60,
      ends_at: "2026-12-11T17:00:00Z",
      first_hit_at: "2026-12-11T16:01:00Z",
      observed_at: "2026-12-11T16:01:00Z",
      observed_price: 48101,
    };
    await page.route("**/api/historico?asset=all&mode=all&*", (route) =>
      route.fulfill({
        json: {
          items: [
            row,
            {
              ...row,
              asset: "XAUUSD",
              start: 3700,
              goal: 3710,
              observed_price: 3711,
            },
          ],
          count: 2,
        },
      }),
    );
  }
  const file = page.waitForEvent("download");
  await modal.locator(".excel button").click();
  const download = await file;
  assert.equal(download.suggestedFilename(), "Aurum-Ouro-BTC-all.xlsx");
  await download.saveAs("test-results/export.xlsx");
  await page.keyboard.press("Escape");
  const agenda = page.locator("section").first();
  await agenda.locator("summary").click();
  await page.getByLabel("Buscar eventos").fill("renda gastos");
  await agenda
    .locator(".title", { hasText: "Renda e gastos" })
    .first()
    .waitFor();
  await agenda.getByRole("button", { name: "Limpar filtros" }).click();
  await agenda.locator("summary").click();
  await page.locator("h1").click();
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
  const feed = page.locator("section.active");
  await feed.locator("summary").click();
  await page.getByLabel("Buscar notícias").fill("projecoes");
  await feed.locator(".title", { hasText: "projeções" }).first().waitFor();
  assert.match(await feed.locator("time").first().innerText(), /BRT/);
  await layout();
  await feed.locator("summary").click();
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
  await page.locator(".openForecast").click();
  assert.equal(await modal.getByLabel("Preço inicial (USD)").count(), 0);
  await modal.getByLabel("Preço-alvo (USD)").fill("3695");
  await modal.getByLabel("Unidade do prazo").selectOption("sem");
  await modal.getByLabel("Prazo", { exact: true }).fill("2");
  await modal.getByRole("button", { name: "Calcular probabilidade" }).click();
  await modal.getByText("de tocar o alvo", { exact: false }).waitFor();
  assert.ok(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.screenshot({ path: "test-results/simulacao-mobile.png" });
  await modal.getByLabel("Fechar simulação").click();
  await page.getByRole("button", { name: "Acertos", exact: true }).click();
  await page.locator(".board.active").waitFor();
  await layout();
  await page.route("**/embed-widget-advanced-chart.js", (r) => r.abort());
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('.empty a[href*="tradingview"]').waitFor();
  await layout();
  console.log("UI OK");
} finally {
  await browser.close();
}
