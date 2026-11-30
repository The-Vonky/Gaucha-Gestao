import type { ReactNode } from "react";
import { chartScale, compactMoney, competency, stackCoordinates, unitColor } from "../dashboard";
import type { SalesDashboard, SalesUnitMonth } from "../types";

const width = 960, left = 130, right = 920, top = 16, bottom = 128;
const green = "var(--brand-green-700)", orange = "var(--brand-orange-700)";
const line = <T,>(values: T[], x: (point: T) => number, y: (point: T) => number) =>
  values.map((p, i) => `${i ? "L" : "M"}${x(p)},${y(p)}`).join(" ");

function Plot({ label, scale, children }: { label: string; scale: ReturnType<typeof chartScale>; children: ReactNode }) {
  return <svg className="sales-print-plot" role="img" aria-label={label} viewBox={`0 0 ${width} 158`}>
    {scale.ticks.map(tick => <g key={tick}>
      <line x1={left} x2={right} y1={scale.y(tick)} y2={scale.y(tick)} stroke="#cbd9d0" />
      <text x={left - 7} y={scale.y(tick) + 4} textAnchor="end">{compactMoney(tick)}</text>
    </g>)}
    {children}
  </svg>;
}

const monthIndex = (v: string) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5, 7));

export function PrintEvolution({ data }: { data: SalesDashboard }) {
  const { months, filters, summary } = data;
  const from = monthIndex(filters.from), span = monthIndex(filters.to) - from;
  const x = (value: string) => left + 23 + (span ? (monthIndex(value) - from) / span : .5) * (right - left - 46);
  const scale = chartScale(months.map(m => m.total).concat(summary.monthly_average ?? "0.00"), top, bottom);
  return <Plot label="Evolução mensal e média do período" scale={scale}>
    {summary.monthly_average !== null && <line x1={left} x2={right} y1={scale.y(summary.monthly_average)} y2={scale.y(summary.monthly_average)} stroke={orange} strokeDasharray="6 4" />}
    {months.map((m, i) => {
      const previous = months[i - 1];
      const contiguous = previous && monthIndex(m.competency) - monthIndex(previous.competency) === 1;
      return <g key={m.competency}>
        {contiguous && <line x1={x(previous.competency)} y1={scale.y(previous.total)} x2={x(m.competency)} y2={scale.y(m.total)} stroke={green} strokeWidth="2.5" />}
        <circle cx={x(m.competency)} cy={scale.y(m.total)} r="4" fill={m.partial ? orange : green} />
        {(span < 12 || (monthIndex(m.competency) - from) % 3 === 0) &&
          <text x={x(m.competency)} y="147" textAnchor="middle">{competency(m.competency)}</text>}
      </g>;
    })}
  </Plot>;
}

export function PrintStacked({ data, cells }: { data: SalesDashboard; cells: Map<string, SalesUnitMonth> }) {
  const groups = data.months.map(month => {
    const values = data.units.flatMap(unit => {
      const cell = cells.get(`${unit.id}/${month.competency}`);
      return cell ? [cell] : [];
    });
    const coordinates = stackCoordinates(values.map(c => c.total));
    return values.map((cell, i) => ({ ...cell, ...coordinates[i] }));
  });
  const scale = chartScale(groups.flatMap(group => group.flatMap(s => [s.start, s.end])), top, bottom);
  const slot = (right - left) / Math.max(1, groups.length);
  const barWidth = Math.min(48, slot * .66);
  return <Plot label="Barras empilhadas da composição mensal por unidade" scale={scale}>
    {groups.map((group, i) => {
      const center = left + slot * (i + .5);
      return <g key={data.months[i].competency}>
        {group.filter(s => s.start !== s.end).map(s => <rect key={s.unit_id} x={center - barWidth / 2}
          y={Math.min(scale.y(s.start), scale.y(s.end))} width={barWidth}
          height={Math.abs(scale.y(s.start) - scale.y(s.end))} fill={unitColor(s.unit_id)} />)}
        {(groups.length < 13 || i % 3 === 0) &&
          <text x={center} y="147" textAnchor="middle">{competency(data.months[i].competency)}</text>}
      </g>;
    })}
  </Plot>;
}

type Daily = ReturnType<typeof import("../dashboard").dailySeries>;

export function PrintDailyChart({ series, cutoff }: { series: Daily; cutoff: number | null }) {
  const { observed, reference, month, estimate } = series;
  const last = observed.at(-1);
  const scale = chartScale([...observed, ...reference].map(p => p.cumulative).concat(estimate ?? "0.00"), top, bottom);
  const maxDay = Math.max(month?.days_in_month ?? 31, reference.at(-1)?.day ?? 0);
  const x = (day: number) => left + 13 + (day - 1) / (maxDay - 1) * (right - left - 26);
  return <Plot label="Acumulado diário, competência anterior e projeção" scale={scale}>
    {cutoff !== null && <line x1={x(cutoff)} x2={x(cutoff)} y1={top} y2={bottom} stroke="#84968b" strokeDasharray="2 3" />}
    <path d={line(reference, p => x(p.day), p => scale.y(p.cumulative))} fill="none" stroke="#386aaa" strokeWidth="2.5" strokeDasharray="6 3" />
    <path d={line(observed, p => x(p.day), p => scale.y(p.cumulative))} fill="none" stroke={green} strokeWidth="2.5" />
    {reference.map(p => <circle key={p.day} cx={x(p.day)} cy={scale.y(p.cumulative)} r="2.5" fill="#386aaa" />)}
    {observed.map(p => <circle key={p.day} cx={x(p.day)} cy={scale.y(p.cumulative)} r="3" fill={green} />)}
    {last && month && estimate !== null && <line x1={x(last.day)} y1={scale.y(last.cumulative)} x2={x(month.days_in_month)}
      y2={scale.y(estimate)} stroke={orange} strokeWidth="2.5" strokeDasharray="6 4" />}
    {[1, 5, 10, 15, 20, 25, maxDay].map(day => <text key={day} x={x(day)} y="147" textAnchor="middle">{day}</text>)}
  </Plot>;
}
