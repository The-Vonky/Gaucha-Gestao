// Motor de impressão real do Firefox, com transporte sintético.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vite";
import { emptyPrintFixture, globalPrintFixture, scopedPrintFixture } from "../fixtures/sales-print.ts";
import { salesPrintScreen, validateSalesPdf } from "./sales-print-pdf.mjs";

const local = process.env.VEN05B_LOCAL_WEB === "gaucha-gestao-local";
const output = process.env.VEN05B_ARTIFACT_DIR;
assert.ok(output, "Informe a pasta para as evidências sintéticas");
const port = process.env.VEN05B_FIREFOX_BIDI_PORT ?? "9234";
assert.match(port, /^\d{4,5}$/);
let origin = "http://127.0.0.1:5173";
const api = local ? "http://127.0.0.1:54321" : "http://127.0.0.1:65439";
const user = { id: "00000000-0000-0000-0000-000000000015", email: "ven05b-firefox@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const payload = Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const session = { access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.synthetic`, refresh_token: "synthetic-refresh", token_type: "bearer", expires_in: 3600, user };
let fixture, unit;
const bytes = value => ({ type: "string", value });
const header = (name, value) => ({ name, value: bytes(value) });

const socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", () => reject(new Error("Abra um perfil temporário do Firefox com WebDriver BiDi.")), { once: true });
});
const pending = new Map();
let serial = 0, failure, pauseDashboard = false, blockedDashboard;
const transport = new Set();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout em ${method}`)); }, 60_000);
    pending.set(id, result => {
      clearTimeout(timer);
      if (result.type === "success") resolve(result.result);
      else reject(new Error(`${method}: ${result.error} · ${result.message}`));
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function respond({ request: { url, request, method, headers: requestHeaders } }) {
  const { origin: destination, pathname } = new URL(url);
  if (![origin, api].includes(destination)) return send("network.failRequest", { request });
  if (!/^\/(rest|auth)\/v1\//.test(pathname)) return send("network.continueRequest", { request });
  transport.add(`${method} ${pathname}`);
  const requested = requestHeaders.find(h => h.name.toLowerCase() === "access-control-request-headers")?.value.value;
  const headers = [
    header("Content-Type", "application/json"), header("Access-Control-Allow-Origin", origin),
    header("Access-Control-Allow-Methods", "GET, POST, OPTIONS"), header("Access-Control-Allow-Headers", requested || "authorization, apikey, x-client-info, content-type, x-supabase-api-version, accept-profile, content-profile"),
  ];
  const reply = body => send("network.provideResponse", { request, statusCode: 200, headers, body: bytes(JSON.stringify(body)) });
  if (method === "OPTIONS") return send("network.provideResponse", { request, statusCode: 204, headers });
  if (pathname === "/auth/v1/token") return reply(session);
  if (pathname === "/auth/v1/user") return reply(user);
  if (pathname === "/auth/v1/identity/me") return reply({ passwordChangeRequired: false, provision: false, resetPassword: false });
  if (pathname === "/rest/v1/profiles") return reply({ id: user.id, active: true, display_name: "Pessoa sintética proibida no PDF" });
  if (pathname.endsWith("/rpc/my_access")) return reply([{ permission: "sales.dashboard.read", scope_type: unit ? "unit" : "global", unit_id: unit ?? null, sector_id: null }]);
  if (pathname.endsWith("/rpc/announcements_published")) {
    return reply({ version: 1, enabled: false, announcements: [], serverNow: new Date().toISOString(), nextRefreshAt: null });
  }
  if (pathname.endsWith("/rpc/sales_dashboard")) {
    if (pauseDashboard) {
      pauseDashboard = false;
      await new Promise(resolve => { blockedDashboard = resolve; });
    }
    return reply(fixture);
  }
  await send("network.failRequest", { request });
  throw new Error(`Endpoint sintético inesperado: ${pathname}`);
}
socket.addEventListener("message", event => {
  const result = JSON.parse(event.data);
  if (result.id) {
    pending.get(result.id)?.(result);
    pending.delete(result.id);
  } else if (result.method === "network.beforeRequestSent" && result.params.isBlocked) {
    void respond(result.params).catch(error => { failure = error; });
  }
});

async function runScenario(name, report, { openDaily = false, hideSeries = false, modal = false, scoped = false, ...options } = {}) {
  fixture = report;
  unit = scoped ? fixture.filters.unit_ids[0] : null;
  const { userContext } = await send("browser.createUserContext");
  const { context } = await send("browsingContext.create", { type: "tab", userContext });
  const { intercept } = await send("network.addIntercept", { phases: ["beforeRequestSent"], contexts: [context] });
  const evaluate = async expression => {
    const result = await send("script.evaluate", { expression, target: { context }, awaitPromise: false });
    assert.equal(result.type, "success", "A expressão deve executar no contexto de teste");
    return result.result.value;
  };
  async function wait(expression) {
    for (let i = 0; i < 160; i++) {
      if (failure) throw failure;
      if (await evaluate(expression)) return;
      await delay(125);
    }
    const state = await evaluate('JSON.stringify(["Entrar na plataforma", "Não foi possível entrar", "Acesso não autorizado", "Carregando", "Dashboard gerencial"].filter(label => document.body.innerText.includes(label)))');
    assert.fail(`Estado esperado em ${name}: ${expression} · estados ${state} · ${[...transport].join(", ")}`);
  }
  async function pdf(label) {
    const result = await send("browsingContext.print", {
      context, orientation: "landscape", background: true, shrinkToFit: false,
      page: { width: 21, height: 29.7 }, margin: { top: 1.2, bottom: 1.2, left: 1.2, right: 1.2 },
    });
    const path = join(output, `firefox-${label}.pdf`);
    await writeFile(path, Buffer.from(result.data, "base64"));
    return path;
  }

  try {
    const { from, to, scope } = fixture.filters;
    const params = new URLSearchParams({ from: from.slice(0, 7), to: to.slice(0, 7), scope });
    if (unit) params.set("unit", unit);
    await send("browsingContext.navigate", { context, url: `${origin}/sales/dashboard?${params}`, wait: "complete" });
    await wait('!!document.querySelector(".login-v3-form input[name=email]")');
    await evaluate(`(() => {
      document.querySelector("input[name=email]").value = ${JSON.stringify(user.email)};
      document.querySelector("input[name=password]").value = "Synthetic-only-aA1!";
      document.querySelector(".login-v3-form").requestSubmit();
    })()`);
    await wait('[...document.querySelectorAll(".sales-filter-toolbar button")].some(b => b.textContent === "Imprimir / PDF" && !b.disabled)');
    if (hideSeries) {
      await evaluate('document.querySelector(".sales-legend button:nth-child(2)").click()');
      await wait('document.querySelector(".sales-legend button:nth-child(2)").getAttribute("aria-pressed") === "false"');
    }
    await evaluate(`(() => {
      document.querySelector(".sales-daily-content details").open = ${openDaily};
      document.querySelector(".sales-insight details").open = ${options.common === true};
      window.print = () => { window.salesPrintCalled = true; };
    })()`);
    if (options.common || options.dense) {
      const screenshot = await send("browsingContext.captureScreenshot", { context, origin: "document" });
      await writeFile(join(output, `firefox-${name}-tela.png`), Buffer.from(screenshot.data, "base64"));
    }
    if (modal) validateSalesPdf(await pdf("impressao-direta"));
    const screen = JSON.parse(await evaluate(`JSON.stringify((${salesPrintScreen.toString()})())`));
    assert.equal(await evaluate('[...document.querySelectorAll(".sales-paper-block")].every(block => getComputedStyle(block).display === "contents")'), true);
    pauseDashboard = modal;
    await evaluate('document.querySelector(".sales-filter-toolbar button").click()');
    if (modal) {
      await wait('document.querySelector("dialog[open]")?.textContent.includes("Aguarde enquanto preparamos o Dashboard.") === true');
      for (let i = 0; i < 100 && !blockedDashboard; i++) await delay(50);
      assert.ok(blockedDashboard);
      blockedDashboard();
    }
    await wait('window.salesPrintCalled === true && !document.querySelector("dialog[open]")');
    const required = [...(options.required ?? []), ...(hideSeries ? ["oculta"] : [])];
    const { pages } = validateSalesPdf(await pdf(name), { ...options, screen, required });
    if (options.dense) {
      const matrixText = pages.filter(page => /Unidade.*\d\d\/202[56]/i.test(page)).join(" ").replace(/\s+/g, " ");
      assert.equal(fixture.unit_months.length, 2400);
      for (const cell of fixture.unit_months) {
        const [whole, cents] = cell.total.split(".");
        const amount = `R$ ${BigInt(whole).toLocaleString("pt-BR")},${cents}`;
        assert.ok(matrixText.includes(amount), `Célula do heatmap extraível no Firefox: ${amount}`);
      }
    }
    await wait('!document.querySelector(".sales-print-root[data-active]")');
    assert.deepEqual(JSON.parse(await evaluate(`JSON.stringify((${salesPrintScreen.toString()})())`)), screen);
  } finally {
    await send("network.removeIntercept", { intercept });
    await send("browser.removeUserContext", { userContext });
  }
}

let server;
try {
  await mkdir(output, { recursive: true });
  if (!local) {
    process.env.VITE_SUPABASE_URL = api;
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_browser-synthetic";
    process.env.VITE_GG_IDENTITY_ENABLED = "false";
    server = await createServer({ configFile: "apps/web/vite.config.ts", root: "apps/web", server: { host: "127.0.0.1", port: 0 } });
    await server.listen();
    origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  }
  const { capabilities } = await send("session.new", { capabilities: {} });
  await send("session.subscribe", { events: ["network.beforeRequestSent"] });
  await runScenario("visao-geral-series-e-detalhes", globalPrintFixture(), {
    common: true, modal: true, hideSeries: true, capture: true, required: ["R$ 110.150,30", "R$ 825.752,25"],
  });
  await runScenario("visao-geral-diaria-aberta", globalPrintFixture(), { openDaily: true, hideSeries: true, capture: true });
  await runScenario("visao-geral-stone-recolhida", scopedPrintFixture(false), { scoped: true, required: ["R$ 0,11", "Status histórico indisponível"] });
  await runScenario("visao-geral-combinado-aberta", scopedPrintFixture(true), { scoped: true, openDaily: true, required: ["R$ 0,40"] });
  await runScenario("visao-geral-ranking-extenso", globalPrintFixture(false, 25), { extended: true, maximumPages: 20, capture: true });
  await runScenario("visao-geral-densa", globalPrintFixture(true), { dense: true, openDaily: true, hideSeries: true, minimumPages: 16, maximumPages: 95, capture: true });
  await runScenario("sem-movimento", emptyPrintFixture(), { scoped: true, required: ["Sem movimento no período", "R$ 0,00"] });
  console.log(`Firefox ${capabilities.browserVersion} PASS · A4 paisagem via WebDriver BiDi · 2.400 células do heatmap · autorização sintética, detalhes e séries preservados`);
} finally {
  socket.close();
  await server?.close();
}
