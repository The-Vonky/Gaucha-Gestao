import assert from "node:assert/strict";
import { chromium } from "playwright";

export async function verifySalesPrintIdentity({ sql, rest, responseOf, identity, login, register, units, adminSecret, local, origin, email }) {
  const reader = "ven05b";
  const { id, secret } = register(reader);
  const [a, b] = units;
  const day = "1944-01-01";
  const args = { p_from: day, p_to: day, p_units: [a], p_scope: "stone", p_daily_month: day };
  const dashboard = async (token, params = args) => (await rest("sales_dashboard", token, params, "public")).json();
  const denied = (token, params = args) => responseOf("/rest/v1/rpc/sales_dashboard", {
    token, method: "POST", json: params, schema: "public",
  }, [401, 403]);
  const changeGrant = (role, scope) => sql(`begin;
    delete from core.user_role_assignments where user_id='${id}';
    ${role ? `insert into core.user_role_assignments(user_id,role_id,scope_type,unit_id)
      select '${id}', id, '${scope}', ${scope === "unit" ? `'${a}'` : "null"} from core.roles where key='${role}';` : ""}
    commit;`);
  const admin = (await login("operador", adminSecret)).access_token;
  assert.deepEqual((await dashboard(admin)).filters.unit_ids, [a]);
  const token = (await login(reader, secret)).access_token;
  await denied(token);
  await denied(undefined);
  for (const role of ["sales_manager", "sales_viewer"]) {
    changeGrant(role, "global");
    const global = await dashboard(token, { ...args, p_units: [a, b], p_scope: "combined" });
    assert.deepEqual(global.filters.unit_ids.toSorted(), [a, b].toSorted());
    assert.equal(global.metadata.global_status_visible, true);
    changeGrant(role, "unit");
    const scoped = await dashboard(token, { ...args, p_units: null });
    assert.deepEqual(scoped.filters.unit_ids, [a]);
    assert.equal(scoped.metadata.global_status_visible, false);
    assert.ok(!JSON.stringify(scoped).includes(b));
    await denied(token, { ...args, p_units: [a, b] });
  }
  changeGrant(null);
  await denied(token);

  changeGrant("sales_viewer", "unit");
  if (local) {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.addInitScript(() => { window.print = () => { window.salesPrintCalled = true; }; });
      await page.goto(`${origin}/sales/dashboard?from=1944-01&to=1944-01&unit=${a}`);
      await page.getByLabel("E-mail", { exact: true }).fill(email(reader));
      await page.getByLabel("Senha", { exact: true }).fill(secret);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await page.getByRole("button", { name: "Imprimir / PDF", exact: true }).click();
      await page.waitForFunction(() => window.salesPrintCalled === true);
      assert.equal(await page.locator(".sales-print-root[data-active]").count(), 1);
      const text = await page.locator(".sales-dashboard").textContent();
      assert.ok(text.includes("Sem movimento no período") && text.includes("Fixture GG05B A") && !text.includes("Fixture GG05B B"));
      await page.pdf({ preferCSSPageSize: true, printBackground: true });
      await page.locator(".sales-print-root[data-active]").waitFor({ state: "detached" });
    } finally {
      await browser.close();
    }
  }

  // O JWT original continua assinado e é testado após logout e depois com o perfil inativo.
  await responseOf("/auth/v1/logout?scope=local", { token, method: "POST" }, [204]);
  await identity("/me", token, undefined, [401, 403]);
  await denied(token);
  const second = (await login(reader, secret)).access_token;
  sql(`update core.profiles set active=false where id='${id}'`);
  await identity("/me", second, undefined, [401, 403]);
  await denied(second);
  console.log("VEN-05B Auth/Identity/PostgREST PASS · administrador, manager e viewer global/unitário, escopo indevido, sem grant, logout revogado e perfil inativo" + (local ? " · smoke Chromium no Vite do notebook" : ""));
}
