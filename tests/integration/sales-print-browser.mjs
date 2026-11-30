import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { A, B } from "../fixtures/sales-dashboard.ts";
import { globalPrintFixture, scopedPrintFixture } from "../fixtures/sales-print.ts";

const backend = "http://127.0.0.1:65439";
const local = process.env.VEN05B_LOCAL_WEB === "gaucha-gestao-local";
const user = { id: "00000000-0000-0000-0000-000000000015", email: "ven05b-browser@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const payload = Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const session = { access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.synthetic`, refresh_token: "synthetic-refresh", token_type: "bearer", expires_in: 3600, user };
const grant = unit => ({ permission: "sales.dashboard.read", scope_type: unit ? "unit" : "global", unit_id: unit ?? null, sector_id: null });
const directory = process.env.VEN05B_ARTIFACT_DIR ?? await mkdtemp(join(tmpdir(), "ven05b-chromium-"));
const cleanText = text => text.replace(/\s+/g, " ").trim();
const dashboardMoney = amount => {
  const [whole, cents] = amount.split(".");
  return `R$ ${BigInt(whole).toLocaleString("pt-BR")},${cents}`;
};
let browser, server, origin;

async function open(params, report, initialGrants, viewport = { width: 1440, height: 960 }) {
  const context = await browser.newContext({ viewport, locale: "pt-BR", serviceWorkers: "block" });
  const page = await context.newPage();
  let grants = initialGrants, outcome = "ok", pending, release;
  const requests = [];
  await page.addInitScript(() => { window.print = () => { window.printCalls = (window.printCalls ?? 0) + 1; }; });
  const routeApi = async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const reply = (body, status = 200) => route.fulfill({
      status, contentType: "application/json",
      headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body),
    });
    if (path === "/auth/v1/token") return reply(session);
    if (path === "/auth/v1/user") {
      if (outcome === "expired") return reply({ code: "session_not_found", msg: "Synthetic session expired" }, 401);
      return reply(user);
    }
    if (path === "/auth/v1/identity/me") {
      if (outcome === "expired") return reply({ code: "session_not_found" }, 403);
      return reply({ passwordChangeRequired: false, provision: false, resetPassword: false });
    }
    if (path === "/rest/v1/profiles") return reply({ id: user.id, display_name: "Pessoa sintética proibida no PDF", active: true });
    if (path.endsWith("/rpc/my_access")) return reply(grants);
    if (path.endsWith("/rpc/announcements_published")) return reply({ version: 1, enabled: false, announcements: [], serverNow: new Date().toISOString(), nextRefreshAt: null });
    if (path.endsWith("/rpc/sales_dashboard")) {
      const args = request.postDataJSON();
      requests.push(args);
      if (outcome === "deny") return reply({ code: "42501", message: "negado" }, 403);
      if (outcome === "offline") return route.abort();
      if (outcome === "hold") {
        outcome = "ok";
        await new Promise(resolve => { release = resolve; pending?.(); });
      }
      if (outcome === "mismatch") return reply(globalPrintFixture());
      const data = structuredClone(report(args));
      if (outcome === "changed") data.summary.total = "999.99";
      if (outcome === "daily-changed") data.daily.totals[0].cumulative = "888.88";
      return reply(data);
    }
    assert.fail(`Endpoint sintético inesperado: ${path}`);
  };
  // No notebook intercepta tanto o proxy same-origin de Identity como a API Supabase.
  await page.route("**/{auth,rest}/v1/**", routeApi);
  await page.goto(`${origin}/sales/dashboard?${params}`);
  await page.getByLabel("E-mail", { exact: true }).fill(user.email);
  await page.getByLabel("Senha", { exact: true }).fill("Synthetic-browser-aA1!");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  const print = page.getByRole("button", { name: "Imprimir / PDF", exact: true });
  if (initialGrants.some(g => g.scope_type !== "sector")) await page.waitForFunction(() =>
    [...document.querySelectorAll("button")].some(b => b.textContent === "Imprimir / PDF" && !b.disabled));
  return {
    page, context, print, requests,
    calls: () => page.evaluate(() => window.printCalls ?? 0),
    setOutcome: value => { outcome = value; },
    setGrants: value => { grants = value; },
    hold: () => { outcome = "hold"; return new Promise(resolve => { pending = resolve; }); },
    release: () => release?.(),
    async pdf(name) {
      const path = join(directory, `${name}.pdf`);
      await page.pdf({ path, preferCSSPageSize: true, printBackground: true });
      return path;
    },
  };
}

const pdfText = path => execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" });
function validatePdf(path, required, { maximumPages = 10, minimumPages = 1, report = true } = {}) {
  const info = execFileSync("pdfinfo", [path], { encoding: "utf8" });
  assert.match(info, /Page size:\s+84[01](?:\.\d+)? x 59[45](?:\.\d+)? pts/);
  const pages = pdfText(path).split("\f").slice(0, -1);
  assert.ok(pages.length >= minimumPages && pages.length <= maximumPages, `Páginas inesperadas: ${pages.length}`);
  pages.forEach((page, i) => assert.ok(page.trim().length >= 25, `Página vazia ${i + 1}`));
  const text = cleanText(pages.join(" "));
  for (const value of required) assert.ok(text.toLocaleLowerCase("pt-BR").includes(value.toLocaleLowerCase("pt-BR")), `Texto obrigatório no PDF: ${value}`);
  assert.doesNotMatch(text, /Aplicar filtros|Ir para lançamentos|Redefinir|Comparar tudo|Usuários|Pessoa sintética proibida|justificativa privada|00000000-0000|localhost|127\.0\.0\.1|Dashboard gerencial de Vendas|Mapa de intensidade · bloco|Preparando impressão/);
  if (report) assert.doesNotMatch(text, /Use Imprimir \/ PDF/);
  const boxes = execFileSync("pdftotext", ["-bbox", path, "-"], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  for (const match of boxes.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/g)) {
    const [left, top, right, bottom] = match.slice(1).map(Number);
    assert.ok(left >= 33 && right <= 813 && top >= 27 && bottom <= 570, `Texto fora das margens: ${match[0]}`);
  }
  return { pages, text };
}

const marker = ".sales-print-root[data-active]";
const selectedFigures = ".sales-dashboard figure";
const dailyTable = ".sales-daily-content details";

async function structure(page) {
  return page.locator(selectedFigures).evaluateAll(figures => figures.map(figure => ({
    title: figure.querySelector("h2").textContent,
    plots: figure.querySelectorAll(".sales-plot").length,
    summaries: Array.from(figure.querySelectorAll("details"), detail => detail.open),
  })));
}

async function prepare(fixture, calls) {
  const { page, print } = fixture;
  const original = await structure(page);
  await print.click();
  await page.waitForFunction(n => window.printCalls === n, calls);
  assert.equal(await page.locator(marker).count(), 1);
  assert.equal(await page.getByRole("dialog", { name: "Preparando impressão…" }).count(), 0);
  assert.deepEqual(await structure(page), original, "As mesmas figuras e as mesmas seções abertas");
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.getByRole("heading", { name: "Dashboard gerencial", exact: true }).count(), 1);
  assert.equal(await page.locator(".sales-dashboard-filters").isVisible(), false);
  assert.equal(await page.locator(".sidebar").isVisible(), false);
  const overflow = await page.locator(".sales-dashboard .sales-plot").evaluateAll(charts => charts.flatMap(chart => {
    const available = chart.closest(".sales-chart-scroll").getBoundingClientRect();
    const bounds = chart.getBoundingClientRect();
    const view = chart.viewBox.baseVal;
    const errors = [];
    if (bounds.left < available.left - 1 || bounds.right > available.right + 1) {
      errors.push(`${chart.getAttribute("aria-label")} · largura ${bounds.width} / ${available.width}`);
    }
    for (const node of chart.querySelectorAll("text")) {
      const { x, y, width, height } = node.getBBox();
      if (x < view.x || x + width > view.width || y < view.y || y + height > view.height) {
        errors.push(`${chart.getAttribute("aria-label")} · ${node.textContent} em ${x},${y} (${width}×${height})`);
      }
    }
    return errors;
  }));
  assert.deepEqual(overflow, [], "SVGs e rótulos cabem nas áreas de impressão");
}

async function closed(fixture) {
  await fixture.page.emulateMedia({ media: "screen" });
  await fixture.page.locator(marker).waitFor({ state: "detached" });
  assert.equal(await fixture.print.isEnabled(), true);
  assert.equal(await fixture.page.locator(".sales-dashboard").isVisible(), true);
}

async function buttonLayout(page) {
  return page.locator(".sales-filter-toolbar button").evaluateAll(buttons => buttons.map(button => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return { x, y, width, height };
  }));
}

async function capture(page, name, fullPage = false) {
  if (!process.env.VEN05B_ARTIFACT_DIR) return;
  if (fullPage) await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: join(directory, `${name}.png`), fullPage });
}

function ordered(text, titles) {
  let index = -1;
  for (const title of titles) {
    index = text.indexOf(title, index + 1);
    assert.ok(index >= 0, `Ordem da Visão geral: ${title}`);
  }
}

let phase = "inicialização";
try {
  await mkdir(directory, { recursive: true });
  if (local) origin = "http://127.0.0.1:5173";
  else {
    process.env.VITE_SUPABASE_URL = backend;
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_browser-synthetic";
    process.env.VITE_GG_IDENTITY_ENABLED = "false";
    server = await createServer({ configFile: "apps/web/vite.config.ts", root: "apps/web", server: { host: "127.0.0.1", port: 0 } });
    await server.listen();
    origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  }
  browser = await chromium.launch({ headless: true });
  phase = "toolbar, modal, rascunho e impressão Stone com detalhes recolhidos";
  const scope = await open(`from=2026-09&to=2026-09&unit=${A}&daily=2026-09&day=1`, args => scopedPrintFixture(args.p_scope === "combined"), [grant(A)]);
  const { page, print } = scope;
  const modal = page.getByRole("dialog", { name: "Preparando impressão…" });
  assert.equal(await page.getByRole("link", { name: "Ir para lançamentos" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Imprimir / PDF" }).evaluate(button =>
    button.type === "button" && !!button.closest(".sales-dashboard-filters") && !button.closest(".page-title")), true);
  assert.equal(await page.getByText("Filtros avançados").count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "Competência do gráfico" }).count(), 1);
  const alignment = await buttonLayout(page);
  assert.equal(alignment.length, 6);
  assert.ok(alignment.slice(1).every(rect => rect.x > alignment[0].x
    && Math.abs(rect.y - alignment[0].y) <= 1 && Math.abs(rect.height - alignment[0].height) <= 1));
  await page.locator(".sales-dashboard-filters").getByText("Stone + PIX", { exact: true }).click();
  await capture(page, "filtros-aplicados-e-rascunho");
  const direct = validatePdf(await scope.pdf("impressao-direta"), ["Use Imprimir / PDF"], { report: false, maximumPages: 1 });
  assert.doesNotMatch(direct.text, /0,11|Unidade sintética/);

  let held = scope.hold();
  const callsBefore = scope.requests.length;
  await print.click();
  await held;
  await modal.waitFor();
  assert.equal(await modal.getByText("Aguarde enquanto preparamos o Dashboard.").count(), 1);
  assert.equal(await modal.getByRole("button", { name: "Fechar" }).evaluate(el => el === document.activeElement), true);
  assert.deepEqual(await buttonLayout(page), alignment, "Preparar mantém a posição dos controles");
  await print.evaluate(button => button.click());
  assert.equal(scope.requests.length, callsBefore + 1, "Preparação única mesmo com novo clique");
  await capture(page, "modal-preparando-impressao");
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "detached" });
  scope.release();
  assert.equal(scope.requests.length, callsBefore + 1, "Imprimir não aplica os filtros");
  assert.equal(await scope.calls(), 0);

  await capture(page, "visao-geral-stone-recolhida", true);
  await prepare(scope, 1);
  assert.deepEqual(scope.requests.at(-1), { p_from: "2026-09-01", p_to: "2026-09-01", p_units: [A], p_scope: "stone", p_daily_month: "2026-09-01" });
  assert.equal(await page.locator(dailyTable).getAttribute("open"), null);
  const unitPdf = validatePdf(await scope.pdf("visao-geral-stone-recolhida"), [
    "Dashboard gerencial", "Foco ativo", "Foco no dia 1", "Competência do gráfico",
    "R$ 0,01", "R$ 0,10", "R$ 0,11", "R$ 0,00", "Status histórico indisponível", "Composição Stone × PIX",
  ]);
  assert.doesNotMatch(unitPdf.text, /Histórica Beta|Acumulado sem ajustes|Data Série/i);
  await closed(scope);
  await prepare(scope, 2);
  await page.evaluate(() => { dispatchEvent(new Event("beforeprint")); dispatchEvent(new Event("afterprint")); });
  await closed(scope);
  await prepare(scope, 3);
  validatePdf(await scope.pdf("stone-repetido"), ["R$ 0,11"]);
  await closed(scope);

  phase = "negações, rede, mudanças financeiras e de autorização";
  for (const [outcome, message] of [["deny", /acesso ao recorte mudou/], ["expired", /sessão está indisponível/],
    ["offline", /não foi possível consultar/i], ["mismatch", /acesso ao recorte mudou/],
    ["changed", /Use Atualizar/], ["daily-changed", /Use Atualizar/]]) {
    scope.setOutcome(outcome);
    await print.click();
    await page.getByRole("alert").filter({ hasText: message }).waitFor();
    assert.equal(await scope.calls(), 3);
    assert.equal(await page.locator(marker).count(), 0);
    assert.equal(await modal.count(), 0);
    assert.match(await page.locator(".sales-kpis").first().innerText(), /R\$ 0,11/);
  }
  held = scope.hold();
  await print.click();
  await held;
  scope.setGrants([]);
  scope.release();
  await page.getByRole("alert").filter({ hasText: /acesso ao recorte mudou/ }).waitFor();
  assert.equal(await scope.calls(), 3);
  assert.equal(await page.locator(marker).count(), 0);
  scope.setGrants([grant(A)]);

  phase = "tempo máximo de preparação";
  await page.clock.install();
  held = scope.hold();
  await print.click();
  await held;
  await page.clock.fastForward(45_100);
  await page.getByRole("alert").filter({ hasText: /demorou mais/ }).waitFor();
  assert.equal(await modal.count(), 0);
  assert.equal(await scope.calls(), 3);
  scope.release();

  phase = "abortar ao mudar detalhes ou URL e repetir com filtros aplicados";
  held = scope.hold();
  await print.click();
  await held;
  await page.locator(dailyTable).evaluate(detail => { detail.open = true; });
  await page.getByRole("alert").filter({ hasText: /apresentação mudou/ }).waitFor();
  scope.release();
  assert.equal(await scope.calls(), 3);

  held = scope.hold();
  await print.click();
  await held;
  const startingUrl = await page.evaluate(() => {
    const current = location.pathname + location.search;
    const pending = new URL(location.href);
    pending.searchParams.set("scope", "combined");
    history.replaceState(history.state, "", pending);
    return current;
  });
  scope.release();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent === "Imprimir / PDF" && !b.disabled));
  assert.equal(await scope.calls(), 3);
  assert.equal(await page.locator(marker).count(), 0);
  await page.evaluate(url => history.replaceState(history.state, "", url), startingUrl);

  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await page.waitForURL(/scope=combined/);
  await page.locator(".sales-applied").filter({ hasText: "Stone + PIX" }).waitFor();
  await print.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent === "Imprimir / PDF" && !b.disabled));
  if (await page.locator(dailyTable).getAttribute("open") === null) {
    await page.locator(`${dailyTable} > summary`).click();
  }
  await page.locator(`${dailyTable}[open]`).waitFor();
  await capture(page, "visao-geral-combinado-aberta", true);
  await prepare(scope, 4);
  assert.equal(scope.requests.at(-1).p_scope, "combined");
  assert.notEqual(await page.locator(dailyTable).getAttribute("open"), null);
  validatePdf(await scope.pdf("visao-geral-combinado-aberta"), ["Stone + PIX", "R$ 0,40", "R$ 0,29", "Acumulado sem ajustes", "01/07/2026"]);
  await closed(scope);
  await scope.context.close();

  phase = "fidelidade, estado das séries, grupos e ordem original";
  const sample = await open("from=2026-07&to=2026-09&scope=combined", () => globalPrintFixture(), [grant(), { ...grant(), permission: "sales.entry.read" }]);
  assert.equal(await sample.page.locator(".page-title .page-actions").innerText(), "Ir para lançamentos");
  await capture(sample.page, "filtros-visao-geral");
  const legend = sample.page.getByRole("group", { name: "Séries das barras empilhadas" });
  await legend.getByRole("button", { name: /U002/ }).click();
  assert.equal(await legend.getByRole("button", { name: /U002.*oculta/ }).getAttribute("aria-pressed"), "false");
  assert.equal(await sample.page.locator(`svg .sales-chart-mark rect[data-unit="${B}"]`).count(), 0);
  await sample.page.locator(".sales-insight details > summary").click();
  await capture(sample.page, "visao-geral-series-e-detalhes", true);
  await prepare(sample, 1);
  assert.equal(sample.requests.at(-1).p_daily_month, "2026-09-01");
  assert.equal(await sample.page.locator(`svg .sales-chart-mark rect[data-unit="${B}"]`).count(), 0);
  assert.deepEqual(await sample.page.locator(".sales-dashboard table:visible").count(), 3, "Heatmap, resumo e reconciliação existentes");
  const familiar = validatePdf(await sample.pdf("visao-geral-series-e-detalhes"), [
    "08/2026", "Fechado confirmado", "Parcial até dia 2", "-0,090744%", "05/2026", "R$ 825.752,25",
    "Unidade Sintética 2", "oculta", "Precisão dos percentuais", "Indicadores complementares",
  ], { maximumPages: 15 });
  ordered(familiar.text, ["Dashboard gerencial", "Panorama Gaúcha", "Desempenho das unidades", "Evolução mensal", "Ranking de unidades",
    "Composição mensal por unidade", "Comparativo por unidade", "Heatmap", "Resumo mensal", "Ritmo de vendas",
    "Acumulado diário e projeção", "Indicadores complementares", "Composição Stone × PIX", "Contexto da base e reconciliação"]);
  assert.doesNotMatch(familiar.text, /Base mensal e comparação|Acumulado sem ajustes|Visão executiva/i);
  await closed(sample);
  await sample.context.close();

  phase = "100 × 24, adaptação de largura da mesma matriz e conteúdo além da rolagem";
  const data = globalPrintFixture(true);
  const dense = await open("from=2025-01&to=2026-12&scope=combined", () => data, [grant()], { width: 375, height: 820 });
  assert.ok(await dense.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await capture(dense.page, "filtros-tela-estreita");
  await prepare(dense, 1);
  const rows = dense.page.locator(".sales-heatmap-paper tbody tr");
  assert.equal(await rows.count(), 600);
  assert.equal(await dense.page.locator(".sales-ranking li:visible").count(), 100);
  assert.equal(await dense.page.locator(".sales-heatmap-full").isVisible(), false);
  const large = validatePdf(await dense.pdf("visao-geral-densa"), [
    "1. U100", "100. U001", "Heatmap", dashboardMoney(data.summary.total),
  ], { maximumPages: 85, minimumPages: 16 });
  const matrixText = cleanText(large.pages.filter(p => /Unidade.*\d\d\/202[56]/i.test(p)).join(" "));
  assert.equal(data.unit_months.length, 2400);
  for (const cell of data.unit_months) assert.ok(matrixText.includes(dashboardMoney(cell.total)), "Cada uma das 2.400 células da tela é extraível");
  await closed(dense);
  await dense.context.close();
  phase = "sem movimento";
  const none = await open("from=2026-09&to=2026-09", () => {
    const data = scopedPrintFixture(false);
    data.months = []; data.unit_months = []; data.ranking = [];
    data.metadata.missing_months = ["2026-09-01"];
    data.summary = { ...data.summary, total: "0.00", stone: "0.00", pix: "0.00", daily_total: "0.00", adjustment_total: "0.00",
      monthly_average: null, latest: null, leader: null, top_two_share_pct: null };
    data.payment_mix = { stone: "0.00", pix: "0.00", stone_share_pct: null, pix_share_pct: null };
    data.daily = { competency: null, reference_month: null, cutoff_day: null, points: [], totals: [] };
    data.insights.pace = null;
    return data;
  }, [grant(A)]);
  await prepare(none, 1);
  validatePdf(await none.pdf("sem-movimento"), ["Sem movimento no período", "R$ 0,00"]);
  await closed(none);
  await none.context.close();

  phase = "sem capacidade ou apenas setor";
  for (const grants of [[], [{ ...grant(A), scope_type: "sector", sector_id: B }]]) {
    const denied = await open("from=2026-09&to=2026-09", () => scopedPrintFixture(false), grants);
    await denied.page.getByText(/Você não possui|Acesso negado|Acesso não autorizado/i).first().waitFor();
    assert.equal(await denied.print.count(), 0);
    assert.equal(denied.requests.length, 0);
    await denied.context.close();
  }
  console.log(`VEN-05B Chromium ${browser.version()} PASS · ${large.pages.length} páginas no cenário denso · A4 paisagem · PDF real e texto extraível · 2.400 células · cancelamento, repetição e negativas · transporte sintético`);
} catch (error) {
  console.error(`VEN-05B Chromium falhou em: ${phase}`);
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  if (!process.env.VEN05B_ARTIFACT_DIR) await rm(directory, { recursive: true, force: true });
}
