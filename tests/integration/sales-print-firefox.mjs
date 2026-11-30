// Prova opt-in do motor de impressão real do Firefox, com transporte sintético.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { globalPrintFixture } from "../fixtures/sales-print.ts";

assert.equal(process.env.VEN05B_LOCAL_WEB, "gaucha-gestao-local");
const output = process.env.VEN05B_ARTIFACT_DIR;
assert.ok(output, "Informe a pasta para as evidências sintéticas");
const port = process.env.VEN05B_FIREFOX_BIDI_PORT ?? "9234";
assert.match(port, /^\d{4,5}$/);
const origin = "http://127.0.0.1:5173";
const kong = "http://127.0.0.1:54321";
const user = { id: "00000000-0000-0000-0000-000000000015", email: "ven05b-firefox@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const payload = Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const session = { access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.synthetic`, refresh_token: "synthetic-refresh", token_type: "bearer", expires_in: 3600, user };
const dense = process.env.VEN05B_FIREFOX_DENSE === "true";
const fixture = globalPrintFixture(dense);
const name = dense ? "firefox-visao-geral-densa" : "firefox-visao-geral";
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
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout em ${method}`)); }, 30_000);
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
  if (![origin, kong].includes(destination)) return send("network.failRequest", { request });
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
  if (pathname.endsWith("/rpc/my_access")) return reply([{ permission: "sales.dashboard.read", scope_type: "global", unit_id: null, sector_id: null }]);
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

let userContext;
try {
  const { capabilities } = await send("session.new", { capabilities: {} });
  ({ userContext } = await send("browser.createUserContext"));
  const { context } = await send("browsingContext.create", { type: "tab", userContext });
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
    assert.fail(`Estado esperado no Firefox: ${expression} · estados ${state} · ${[...transport].join(", ")}`);
  }
  async function save(name, base64, extension) {
    const path = join(output, `${name}.${extension}`);
    await writeFile(path, Buffer.from(base64, "base64"));
    return path;
  }
  async function pdf(name) {
    const result = await send("browsingContext.print", {
      context, orientation: "landscape", background: true, shrinkToFit: false,
      page: { width: 21, height: 29.7 }, margin: { top: 1.2, bottom: 1.2, left: 1.2, right: 1.2 },
    });
    const path = await save(name, result.data, "pdf");
    assert.match(execFileSync("pdfinfo", [path], { encoding: "utf8" }), /Page size:\s+84[012](?:\.\d+)? x 59[456](?:\.\d+)? pts/);
    const pages = execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f").slice(0, -1);
    assert.ok(pages.every(page => page.trim().length >= 25), "PDF do Firefox sem páginas vazias");
    return pages.join(" ").replace(/\s+/g, " ");
  }

  await mkdir(output, { recursive: true });
  await send("session.subscribe", { events: ["network.beforeRequestSent"] });
  await send("network.addIntercept", { phases: ["beforeRequestSent"], contexts: [context] });
  const from = fixture.filters.from.slice(0, 7), to = fixture.filters.to.slice(0, 7);
  await send("browsingContext.navigate", { context, url: `${origin}/sales/dashboard?from=${from}&to=${to}&scope=combined`, wait: "complete" });
  await wait('!!document.querySelector(".login-v3-form input[name=email]")');
  await evaluate(`(() => {
    document.querySelector("input[name=email]").value = ${JSON.stringify(user.email)};
    document.querySelector("input[name=password]").value = "Synthetic-only-aA1!";
    document.querySelector(".login-v3-form").requestSubmit();
  })()`);
  const enabled = '[...document.querySelectorAll(".sales-filter-toolbar button")].some(b => b.textContent === "Imprimir / PDF" && !b.disabled)';
  await wait(enabled);
  await evaluate(`(() => {
    document.querySelector(".sales-legend button:nth-child(2)").click();
    document.querySelector(".sales-daily-content details").open = true;
    window.print = () => { window.salesPrintCalled = true; };
  })()`);
  await wait('document.querySelector(".sales-legend button:nth-child(2)").getAttribute("aria-pressed") === "false"');
  const screenshot = await send("browsingContext.captureScreenshot", { context, origin: "document" });
  await save(name, screenshot.data, "png");
  const direct = await pdf(dense ? "firefox-impressao-direta-densa" : "firefox-impressao-direta");
  assert.match(direct, /Use Imprimir \/ PDF/);
  assert.doesNotMatch(direct, /110\.150,30|Panorama Gaúcha/);

  pauseDashboard = true;
  await evaluate('document.querySelector(".sales-filter-toolbar button").click()');
  await wait('document.querySelector("dialog[open]")?.textContent.includes("Aguarde enquanto preparamos o Dashboard.") === true');
  for (let i = 0; i < 100 && !blockedDashboard; i++) await delay(50);
  assert.ok(blockedDashboard);
  blockedDashboard();
  await wait('window.salesPrintCalled === true && !document.querySelector("dialog[open]")');
  const printed = await pdf(name);
  for (const phrase of ["Dashboard gerencial", "Panorama Gaúcha", "Ranking de unidades", "Resumo mensal",
    "Acumulado sem ajustes", "oculta", "Contexto da base e reconciliação",
    ...(dense ? ["1. U100", "100. U001"] : ["R$ 110.150,30", "R$ 825.752,25"])]) {
    assert.ok(printed.toLocaleLowerCase("pt-BR").includes(phrase.toLocaleLowerCase("pt-BR")), `Texto preservado no Firefox: ${phrase}`);
  }
  assert.doesNotMatch(printed, /Aplicar filtros|localhost|Pessoa sintética proibida|Preparando impressão|Impressão do Dashboard de Vendas/);
  if (dense) {
    for (const cell of fixture.unit_months) {
      const [whole, cents] = cell.total.split(".");
      const amount = `R$ ${BigInt(whole).toLocaleString("pt-BR")},${cents}`;
      assert.ok(printed.includes(amount), `Célula do heatmap extraível no Firefox: ${amount}`);
    }
  }
  await wait('!document.querySelector(".sales-print-root[data-active]")');
  console.log(`Firefox ${capabilities.browserVersion} PASS · A4 paisagem via WebDriver BiDi · PDF real${dense ? " · 2.400 células do heatmap" : ""} · detalhes e séries preservados · impressão direta protegida`);
} finally {
  if (socket.readyState === WebSocket.OPEN) {
    if (userContext) await send("browser.removeUserContext", { userContext }).catch(() => {});
    socket.close();
  }
}
