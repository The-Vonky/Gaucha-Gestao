import { client, database } from "../../../core/client";
import { identityEnabled, identityStatus } from "../../../core/auth/identity";
import { can, type AccessGrant } from "../../../core/auth/permissions";
import type { DashboardFilters, SalesDashboard } from "../types";

const permission = "sales.dashboard.read";
const sessionError = "Sua sessão está indisponível. Entre novamente para imprimir.";
const accessError = "O acesso ao recorte mudou. Atualize o Dashboard e tente novamente.";
const networkError = "Não foi possível consultar o relatório. Confira a conexão e tente novamente.";

export function printGrantKey(grants: AccessGrant[]) {
  return JSON.stringify(grants.map(g => JSON.stringify([g.permission, g.scope_type, g.unit_id, g.sector_id])).sort());
}

export class SalesPrintError extends Error {}

export function printMessage(error: unknown) {
  if (error instanceof SalesPrintError) return error.message;
  const code = (error as { code?: string } | null)?.code;
  if (code && ["28000", "28P01", "PGRST301", "PGRST302", "PGRST303"].includes(code)) return sessionError;
  if (code === "42501") return accessError;
  if (code === "23514") return "Confira o recorte de até 100 unidades e 24 competências antes de imprimir.";
  return networkError;
}

export async function verifyPrintAccess(token: string, userId: string, grantKey: string, signal: AbortSignal) {
  if (!client || !token) throw new SalesPrintError(sessionError);
  // No modo Identity, /me confere o usuário no GoTrue e sua admissão.
  // O gateway desse modo restringe o acesso direto a /auth/v1/user.
  const [user, identity, access] = await Promise.all([
    identityEnabled ? undefined : client.auth.getUser(token),
    identityEnabled ? identityStatus(token).catch(error => {
      if (error instanceof TypeError) throw new SalesPrintError(networkError);
      return null;
    }) : undefined,
    database().rpc("my_access").setHeader("Authorization", `Bearer ${token}`).abortSignal(signal),
  ]);
  signal.throwIfAborted();
  if (user?.error && (!user.error.status || user.error.status >= 500)) throw new SalesPrintError(networkError);
  if ((user && (user.error || user.data.user?.id !== userId)) || identity === null || identity?.passwordChangeRequired) {
    throw new SalesPrintError(sessionError);
  }
  if (access.error) throw access.error;
  if (printGrantKey(access.data ?? []) !== grantKey || !access.data?.some(g => g.permission === permission && g.scope_type !== "sector"))
    throw new SalesPrintError(accessError);
  const current = await client.auth.getSession();
  signal.throwIfAborted();
  if (current.error || current.data.session?.access_token !== token || current.data.session.user.id !== userId) {
    throw new SalesPrintError(sessionError);
  }
  return access.data;
}

export function verifyPrintEnvelope(data: SalesDashboard, filters: DashboardFilters, grants: AccessGrant[]) {
  const ids = new Set(data.filters.unit_ids);
  if (data.filters.from !== filters.from || data.filters.to !== filters.to || data.filters.scope !== filters.scope
    || (filters.daily_month && data.daily.competency !== filters.daily_month
      && (data.daily.competency !== null || data.months.some(m => m.competency === filters.daily_month)))
    || (filters.unit_ids && (filters.unit_ids.length !== ids.size || filters.unit_ids.some(id => !ids.has(id.toLowerCase()))))
    || data.units.length !== ids.size || new Set(data.units.map(u => u.id)).size !== ids.size
    || data.units.some(u => !ids.has(u.id) || !can(true, grants, permission, { unit_id: u.id }))
    || (data.metadata.global_status_visible && !can(true, grants, permission))
    || data.ranking.some(r => !ids.has(r.unit_id))
    || (data.summary.leader && !ids.has(data.summary.leader.unit_id))
    || data.unit_months.some(m => !ids.has(m.unit_id))
    || data.daily.points.some(p => !ids.has(p.unit_id))) {
    throw new SalesPrintError(accessError);
  }
}

function analyticKey(value: unknown) {
  return JSON.stringify(value, (_key, field: unknown) =>
    field && typeof field === "object" && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => a.localeCompare(b)))
      : field);
}

export function verifyVisibleDashboard(
  fresh: SalesDashboard, dashboard: SalesDashboard, daily: Pick<SalesDashboard, "daily" | "months">,
) {
  // O painel preserva os agregados principais ao trocar a competência diária.
  // Cada parte visível precisa coincidir com a mesma leitura recém-autorizada.
  const comparableMain = (value: SalesDashboard) => ({ ...value, daily: undefined });
  if (analyticKey(comparableMain(fresh)) !== analyticKey(comparableMain(dashboard))
    || analyticKey({ daily: fresh.daily, months: fresh.months }) !== analyticKey(daily)) {
    throw new SalesPrintError("Os dados do Dashboard mudaram. Use Atualizar, confira os valores e tente imprimir novamente.");
  }
}
