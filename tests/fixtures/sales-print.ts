import { A, B, dashboardFixture } from "./sales-dashboard.ts";

const decimal = (cents: bigint) => `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;

export function scopedPrintFixture(combined: boolean) {
  const data = dashboardFixture(combined);
  const month = data.months[0];
  const rank = data.ranking[0];
  data.filters.unit_ids = [A];
  data.units = data.units.filter(u => u.id === A);
  data.units[0] = { id: A, code: "SINT", name: "Unidade sintética de nome extenso · Centro de Distribuição e Operações da Região Metropolitana", active: false };
  const total = combined ? "0.40" : "0.11";
  const current = combined ? "0.30" : "0.01";
  const prior = combined ? "0.50" : "0.10";
  month.comparison = { ...month.comparison, current_amount: current, reference_amount: prior, available: false, cutoff_day: null, variation_pct: null, trend: "unavailable" };
  Object.assign(month, {
    status_basis: "historical_unavailable", partial: null, is_closed: null,
    stone: "0.11", pix: "0.29", total, daily_total: current, adjustment_total: "0.10",
    daily_average: null, projection: null, projection_is_estimate: false, last_day_with_data: 1,
  });
  Object.assign(rank, { stone: month.stone, pix: month.pix, total, share_pct: "100.000000" });
  data.metadata.global_status_visible = false;
  data.ranking = [rank];
  data.unit_months = [{ ...rank, competency: month.competency, daily_total: current, adjustment_total: "0.10", intensity: combined ? "0.400000" : "0.110000" }];
  Object.assign(data.summary, {
    total, stone: month.stone, pix: month.pix, daily_total: current, adjustment_total: "0.10",
    monthly_average: total, daily_average: null, leader: rank,
  });
  data.daily.cutoff_day = null;
  data.daily.totals = data.daily.totals.filter(p => p.day === 1).map(p => {
    const observed = p.competency === month.competency;
    const shown = observed ? current : prior;
    return { ...p, stone: observed ? "0.01" : "0.10", pix: observed ? "0.29" : "0.40", total: shown, cumulative: shown };
  });
  data.daily.points = data.daily.totals.map(p => ({ ...p, unit_id: A, has_elapsed: true }));
  data.insights.pace = { competency: month.competency, projection: null, is_estimate: false, reference_month: data.daily.reference_month, projected_variation_pct: null, comparison: month.comparison };
  data.payment_mix = { stone: "0.11", pix: "0.29", stone_share_pct: "27.500000", pix_share_pct: "72.500000" };
  return data;
}

export function globalPrintFixture(dense = false, count = dense ? 100 : 5) {
  const data = dashboardFixture(true);
  const dates = dense ? Array.from({ length: 24 }, (_, i) =>
    `${2025 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, "0")}-01`)
    : ["2026-07-01", "2026-09-01"];
  const latest = dates.at(-1)!;
  const unitIds = Array.from({ length: count }, (_, i) => i === 0 ? A : i === 1 ? B : `20000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`);
  data.units = unitIds.map((id, i) => ({
    id, code: `U${String(i + 1).padStart(3, "0")}`,
    name: i % 5 === 0 ? `Unidade Sintética ${i + 1} · Centro de Distribuição e Operações Regional` : `Unidade Sintética ${i + 1}`,
    active: i !== 1,
  }));
  const base = dense ? 99_000_000_000_000n : 1_100_000n;
  const amount = (month: number, unit: number) => base + BigInt((dates.length - month) * 1000 + unit + 1) * (dense ? 4n : 1n);
  const payments = (cents: bigint) => {
    const pix = dense ? cents / 2n : 0n;
    return { stone: decimal(cents - pix), pix: decimal(pix) };
  };
  const sum = (rows: bigint[]) => rows.reduce((total, a) => total + a, 0n);
  const monthlyTotals = dates.map((_, m) => sum(unitIds.map((_, u) => amount(m, u))));
  const period = sum(monthlyTotals);
  const rounded = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator;
  const decimalRatio = (numerator: bigint, denominator: bigint) => {
    const sign = numerator < 0n ? "-" : "";
    const scaled = rounded((numerator < 0n ? -numerator : numerator) * 1_000_000n, denominator);
    return `${sign}${scaled / 1_000_000n}.${String(scaled % 1_000_000n).padStart(6, "0")}`;
  };
  const firstReference = dense ? "2024-12-01" : "2026-05-01";
  data.months = dates.map((date, i) => {
    const [year, month] = date.split("-").map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cents = monthlyTotals[i], total = decimal(cents);
    const partial = date === latest;
    const baseDays = partial ? 2 : days;
    const previous = monthlyTotals[i - 1] ?? cents / 2n;
    return {
      ...data.summary.latest!, competency: date, total, ...payments(cents), daily_total: total,
      adjustment_total: "0.00", partial, is_closed: !partial, days_in_month: days, last_day_with_data: baseDays,
      daily_average: decimal(rounded(cents, BigInt(baseDays))),
      projection: partial ? decimal(rounded(cents * BigInt(days), 2n)) : null, projection_is_estimate: partial,
      comparison: { ...data.summary.latest!.comparison, reference_month: dates[i - 1] ?? firstReference, reference_amount: decimal(previous),
        cutoff_day: partial ? 2 : null, current_amount: total, variation_pct: decimalRatio((cents - previous) * 100n, previous),
        trend: i ? "down" : "up" },
    };
  });
  data.filters = { ...data.filters, from: dates[0], to: latest, unit_ids: unitIds };
  data.metadata.latest_available_month = latest;
  data.metadata.first_available_month = firstReference;
  data.metadata.missing_months = dense ? [] : ["2026-08-01"];
  const greatestCell = amount(0, count - 1);
  data.unit_months = dates.flatMap((date, m) => unitIds.map((unit_id, u) => {
    const cents = amount(m, u), total = decimal(cents);
    return { competency: date, unit_id, ...payments(cents), total, daily_total: total, adjustment_total: "0.00",
      intensity: decimalRatio(cents, greatestCell) };
  }));
  data.ranking = [...unitIds].reverse().map((unit_id, i) => {
    const cents = sum(dates.map((_, m) => amount(m, count - i - 1)));
    const total = decimal(cents);
    return { unit_id, position: i + 1, total, ...payments(cents), share_pct: decimalRatio(cents * 100n, period) };
  });
  const total = decimal(period), current = data.months.at(-1)!, previous = data.months.at(-2)!;
  const leadingTotal = sum(dates.flatMap((_, m) => [amount(m, count - 1), amount(m, count - 2)]));
  const allBaseDays = data.months.reduce((days, month) => days + BigInt(month.last_day_with_data), 0n);
  data.summary = { ...data.summary, total, ...payments(period), daily_total: total, adjustment_total: "0.00",
    monthly_average: decimal(rounded(period, BigInt(dates.length))), daily_average: decimal(rounded(period, allBaseDays)),
    latest: current, best_closed: data.months[0], leader: data.ranking[0], top_two_share_pct: decimalRatio(leadingTotal * 100n, period) };
  data.payment_mix = { ...payments(period), stone_share_pct: dense ? "50.000000" : "100.000000", pix_share_pct: dense ? "50.000000" : "0.000000" };
  data.daily.competency = latest;
  data.daily.reference_month = previous.competency;
  const dailyPoints = (month: typeof current, cents: bigint) =>
    Array.from({ length: month.days_in_month }, (_, i) => {
      const day = i + 1;
      const first = cents / 2n;
      const value = day === 1 ? first : day === 2 ? cents - first : 0n;
      const total = decimal(value), cumulative = day === 1 ? first : cents;
      return { competency: month.competency, sale_date: `${month.competency.slice(0, 7)}-${String(day).padStart(2, "0")}`, day,
        ...payments(value), total, cumulative: decimal(cumulative), cumulative_stone: payments(cumulative).stone, cumulative_pix: payments(cumulative).pix };
    });
  data.daily.totals = [previous, current].flatMap(month => dailyPoints(month, monthlyTotals[dates.indexOf(month.competency)]));
  data.daily.points = [previous, current].flatMap(month => unitIds.flatMap((unit_id, u) =>
    dailyPoints(month, amount(dates.indexOf(month.competency), u)).map(p => ({
      ...p, unit_id, has_elapsed: p.day <= month.last_day_with_data,
    }))));
  const currentCents = monthlyTotals.at(-1)!, referenceCents = monthlyTotals.at(-2)!;
  data.insights = { ...data.insights, strongest_advance: data.months[0],
    largest_decline: data.months.length > 2 ? previous : null,
    pace: { ...data.insights.pace!, competency: latest, reference_month: data.daily.reference_month,
      projection: current.projection, comparison: current.comparison,
      projected_variation_pct: decimalRatio((rounded(currentCents * BigInt(current.days_in_month), 2n) - referenceCents) * 100n, referenceCents),
    } };
  return data;
}

export function emptyPrintFixture() {
  const data = scopedPrintFixture(false);
  data.months = [];
  data.unit_months = [];
  data.ranking = [];
  data.metadata.missing_months = ["2026-09-01"];
  data.summary = { ...data.summary, total: "0.00", stone: "0.00", pix: "0.00", daily_total: "0.00", adjustment_total: "0.00",
    monthly_average: null, latest: null, leader: null, top_two_share_pct: null };
  data.payment_mix = { stone: "0.00", pix: "0.00", stone_share_pct: null, pix_share_pct: null };
  data.daily = { competency: null, reference_month: null, cutoff_day: null, points: [], totals: [] };
  data.insights.pace = null;
  return data;
}
