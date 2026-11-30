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
      const data = report(args);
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
  pages.forEach((page, i) => {
    assert.match(page, /Gaúcha Gestão/);
    assert.ok(page.replace(/Gaúcha Gestão · Vendas \/ Maquininhas|\d+ \/ \d+/g, "").trim().length >= 30, `Página vazia ${i + 1}`);
  });
  const text = cleanText(pages.join(" "));
  for (const value of required) assert.ok(text.includes(value), `Texto obrigatório no PDF: ${value}`);
  assert.doesNotMatch(text, /Aplicar filtros|Ir para lançamentos|Redefinir|Comparar tudo|Usuários|Pessoa sintética proibida|justificativa privada|00000000-0000/);
  if (report) assert.doesNotMatch(text, /Use Imprimir \/ PDF/);
  const boxes = execFileSync("pdftotext", ["-bbox", path, "-"], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  for (const match of boxes.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/g)) {
    const [left, top, right, bottom] = match.slice(1).map(Number);
    assert.ok(left >= 34 && right <= 807 && top >= 30 && bottom <= 588, `Texto fora das margens: ${match[0]}`);
  }
  return { pages, text };
}

async function prepare(fixture, calls) {
  const { page, print } = fixture;
  await print.click();
  await page.waitForFunction(n => window.printCalls === n, calls);
  assert.equal(await page.locator(".sales-print-report").count(), 1);
  assert.equal(await page.locator(".sales-print-report button, .sales-print-report input, .sales-print-report [tabindex]").count(), 0);
  await page.emulateMedia({ media: "print" });
  const fits = await page.locator(".sales-print-plot").evaluateAll(charts => charts.every(chart => {
    const view = chart.viewBox.baseVal;
    const labels = Array.from(chart.querySelectorAll("text"), node => node.getBBox());
    return labels.every((a, i) =>
      a.x >= view.x && a.x + a.width <= view.width && a.y >= view.y && a.y + a.height <= view.height
      && !labels.slice(i + 1).some(b => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
  }));
  assert.ok(fits, "Rótulos SVG inteiros e sem sobreposição");
  // O ciclo de mídia é encerrado pelo Chromium durante page.pdf na sequência.
}

async function closed(fixture) {
  await fixture.page.emulateMedia({ media: "screen" });
  await fixture.page.locator(".sales-print-report").waitFor({ state: "detached" });
  assert.equal(await fixture.print.isEnabled(), true);
  assert.equal(await fixture.page.locator(".sales-dashboard").isVisible(), true);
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
  phase = "Stone unitário, rascunho, foco diário e limpeza";
  const scope = await open(`from=2026-09&to=2026-09&unit=${A}&daily=2026-09&day=1`, args => scopedPrintFixture(args.p_scope === "combined"), [grant(A)]);
  const { page, print } = scope;
  assert.equal(await page.getByRole("link", { name: "Ir para lançamentos" }).count(), 0);
  await page.locator(".sales-dashboard-filters").getByText("Stone + PIX", { exact: true }).click();
  if (process.env.VEN05B_ARTIFACT_DIR) await page.screenshot({ path: join(directory, "dashboard-sintetico.png") });
  const direct = validatePdf(await scope.pdf("impressao-direta"), ["Use Imprimir / PDF"], { report: false, maximumPages: 1 });
  assert.doesNotMatch(direct.text, /0,11|Financeiro|Unidade sintética/);
  await prepare(scope, 1);
  assert.deepEqual(scope.requests.at(-1), { p_from: "2026-09-01", p_to: "2026-09-01", p_units: [A], p_scope: "stone", p_daily_month: "2026-09-01" });
  for (const secret of [B, "Histórica Beta", user.id, user.email]) {
    assert.ok(!(await page.locator(".sales-print-report").innerHTML()).includes(secret));
  }
  const unitPdf = validatePdf(await scope.pdf("stone-unitario"), [
    "Dashboard gerencial de Vendas", "Unidade sintética de nome extenso", "Região Metropolitana (inativa)", "Foco ativo", "Dia em foco 1",
    "07/2026", "R$ 0,01", "R$ 0,10", "R$ 0,11", "R$ 0,00", "Status histórico indisponível",
    "America/Sao_Paulo", "Ajuste mensal", "Composição Stone / PIX",
  ]);
  assert.match(unitPdf.text, /Total do período R\$ 0,01 R\$ 0,10 R\$ 0,11 R\$ 0,00/);
  await closed(scope);
  await prepare(scope, 2);
  await page.evaluate(() => { dispatchEvent(new Event("beforeprint")); dispatchEvent(new Event("afterprint")); });
  await closed(scope);
  await prepare(scope, 3);
  validatePdf(await scope.pdf("stone-repetido"), ["R$ 0,11"]);
  await closed(scope);

  phase = "negação, sessão expirada, rede e mudança de grants depois da leitura";
  for (const [outcome, message] of [["deny", /acesso ao recorte mudou/], ["expired", /sessão está indisponível/],
    ["offline", /não foi possível consultar/i], ["mismatch", /acesso ao recorte mudou/]]) {
    scope.setOutcome(outcome);
    await print.click();
    await page.getByRole("alert").filter({ hasText: message }).waitFor();
    assert.equal(await scope.calls(), 3);
    assert.equal(await page.locator(".sales-print-report").count(), 0);
  }
  let held = scope.hold();
  await print.click();
  await held;
  scope.setGrants([]);
  scope.release();
  await page.getByRole("alert").filter({ hasText: /acesso ao recorte mudou/ }).waitFor();
  assert.equal(await scope.calls(), 3);
  assert.equal(await page.locator(".sales-print-report").count(), 0);
  scope.setGrants([grant(A)]);

  phase = "mudança de filtros durante consulta, resposta obsoleta e nova tentativa";
  held = scope.hold();
  await print.click();
  await held;
  const startingUrl = await page.evaluate(() => {
    const current = location.pathname + location.search;
    const pending = new URL(location.href);
    pending.searchParams.set("scope", "combined");
    // URL avançou, mas o React ainda conserva a renderização anterior.
    history.replaceState(history.state, "", pending);
    return current;
  });
  scope.release();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent === "Imprimir / PDF" && !b.disabled));
  assert.equal(await scope.calls(), 3);
  assert.equal(await page.locator(".sales-print-report").count(), 0);
  await page.evaluate(url => history.replaceState(history.state, "", url), startingUrl);

  held = scope.hold();
  await print.click();
  await held;
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await page.waitForURL(/scope=combined/);
  scope.release();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent === "Imprimir / PDF" && !b.disabled));
  assert.equal(await scope.calls(), 3);
  assert.equal(await page.locator(".sales-print-report").count(), 0);
  await prepare(scope, 4);
  assert.equal(scope.requests.at(-1).p_scope, "combined");
  validatePdf(await scope.pdf("combinado-unitario"), ["Stone + PIX", "R$ 0,40", "R$ 0,29"]);
  await closed(scope);
  await scope.context.close();

  phase = "combinado global, lacunas, status fechado/parcial, rótulos e semântica da série oculta";
  const sample = await open("from=2026-07&to=2026-09&scope=combined", () => globalPrintFixture(), [grant()]);
  await sample.page.getByRole("group", { name: "Séries das barras empilhadas" }).getByRole("button", { name: /U002/ }).click();
  await prepare(sample, 1);
  assert.equal(sample.requests.at(-1).p_daily_month, "2026-09-01");
  validatePdf(await sample.pdf("executivo-combinado"), [
    "Visão executiva", "Panorama Gaúcha", "Ranking das unidades", "Resumo financeiro mensal", "Mapa de intensidade",
    "08/2026", "Fechado confirmado", "Parcial até dia 2", "-0,090744%", "05/2026", "R$ 825.752,25",
    "U002 · Unidade Sintética 2 (inativa)", "Todas as séries autorizadas, inclusive as ocultas", "Indicadores complementares",
  ]);
  await closed(sample);
  await sample.context.close();

  phase = "100 × 24, texto extraível, paginação de tabelas e rótulos vetoriais";
  const data = globalPrintFixture(true);
  const dense = await open("from=2025-01&to=2026-12&scope=combined", () => data, [grant()], { width: 375, height: 820 });
  assert.ok(await dense.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (process.env.VEN05B_ARTIFACT_DIR) await dense.page.screenshot({ path: join(directory, "dashboard-denso-mobile.png") });
  await prepare(dense, 1);
  const large = validatePdf(await dense.pdf("denso-100-unidades-24-competencias"), [
    "U100 · Unidade Sintética 100", "Mapa de intensidade · bloco 6 de 6", dashboardMoney(data.summary.total),
  ], { maximumPages: 52, minimumPages: 16 });
  const matrix = large.pages.filter(p => p.includes("Mapa de intensidade · bloco"));
  const monthly = cleanText(large.pages.filter(p => p.includes("Resumo financeiro mensal")).join(" "));
  for (const month of data.months) {
    assert.ok(monthly.includes(dashboardMoney(month.total)), "Total mensal de grande magnitude inteiro no resumo");
    assert.ok(monthly.includes(dashboardMoney(month.daily_average)), "Média de grande magnitude inteira no resumo");
  }
  assert.ok(matrix.length > 10, "Cabeçalhos da matriz se repetem");
  assert.ok(large.pages.filter(p => p.includes("Ranking das unidades")).length > 1, "Cabeçalho de ranking se repete");
  const matrixText = cleanText(matrix.join(" "));
  assert.equal(data.unit_months.length, 2400);
  for (const cell of data.unit_months) assert.ok(matrixText.includes(dashboardMoney(cell.total)), "Cada uma das 2.400 células é extraível");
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
