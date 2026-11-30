import type { ReactNode } from "react";
import { BrandMark } from "../../../shared/brand";
import { comparisonLabel, competency, dailySeries, dashboardMoney as money, intensity, monthStatus, percent, unitColor, visualMaximum, visualRatio, type DashboardSelection } from "../dashboard";
import type { SalesDashboard, SalesMonth, SalesUnitMonth } from "../types";
import { PrintDailyChart, PrintEvolution, PrintStacked } from "./PrintCharts";

const issuedAt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium",
});
const ratio = (v: string | null | undefined) => v == null ? "Indisponível" : percent(v);
const unitName = (u: SalesDashboard["units"][number]) => `${u.code} · ${u.name}${u.active ? "" : " (inativa)"}`;

function Facts({ items }: { items: [string, ReactNode][] }) {
  return <dl className="sales-print-facts">{items.map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function Table({ columns, title, widths = [], children }: { columns: string[]; title: string; widths?: string[]; children: ReactNode }) {
  return <table aria-label={title}>
    <colgroup>{columns.map((column, i) => <col key={column} style={{ width: widths[i] }} />)}</colgroup>
    <thead>
      <tr className="sales-print-table-title"><th colSpan={columns.length}>{title}</th></tr>
      <tr>{columns.map(c => <th scope="col" key={c}>{c}</th>)}</tr>
    </thead>
    <tbody>{children}</tbody>
  </table>;
}

function KpiAmount({ value }: { value?: string }) {
  const formatted = money(value);
  return <strong className={formatted.length > 20 ? "sales-print-large-amount" : undefined}>{formatted}</strong>;
}

function Comparison({ month }: { month: SalesMonth | null }) {
  const comparison = month?.comparison;
  return <>{comparisonLabel(month)}{comparison?.reference_amount != null &&
    <small>{money(comparison.current_amount)} × {money(comparison.reference_amount)}</small>}</>;
}

function Executive({ data, selection, readAt }: { data: SalesDashboard; selection: DashboardSelection; readAt: Date }) {
  const { filters, summary: s, daily, months } = data;
  const { strongest_advance: advance, largest_decline: decline, pace } = data.insights;
  const leader = data.units.find(u => u.id === s.leader?.unit_id);
  const { latest, best_closed: best } = s;
  return <>
    <header className="sales-print-header">
      <div><p className="sales-print-brand"><BrandMark className="sales-print-mark" /> Gaúcha Gestão</p>
        <h1>Dashboard gerencial de Vendas</h1><p>Vendas / Maquininhas</p></div>
      <p className="sales-print-issued">Leitura / emissão<time dateTime={readAt.toISOString()}>{issuedAt.format(readAt)}</time>America/Sao_Paulo</p>
    </header>
    <Facts items={[
      ["Período efetivo", `${competency(filters.from)} a ${competency(filters.to)}`],
      ["Escopo financeiro", filters.scope === "stone" ? "Stone" : "Stone + PIX"],
      ["Unidades no recorte", data.units.length === 1 ? unitName(data.units[0]) : `${data.units.length} unidades autorizadas`],
      ["Competência diária", daily.competency ? competency(daily.competency) : selection.daily ? `${competency(selection.daily)} · sem movimento` : "Indisponível"],
    ]} />
    {(selection.unit || selection.from !== selection.baseFrom || selection.to !== selection.baseTo || selection.day) &&
      <p className="sales-print-note"><strong>Foco ativo</strong> · {selection.unit && data.units[0] ? `${unitName(data.units[0])} · ` : ""}
        {competency(filters.from)} a {competency(filters.to)}{selection.day && ` · dia ${selection.day} da competência diária`}.
        Janela base de comparação na tela: {competency(selection.baseFrom)} a {competency(selection.baseTo)}.</p>}
    {!months.length && <p className="sales-print-note"><strong>Sem movimento no período.</strong> A consulta não retornou competências disponíveis para este recorte.</p>}
    {months.some(m => m.partial === true) && <p className="sales-print-note">Há competências parciais. As comparações respeitam o corte diário e as projeções identificadas são estimativas lineares.</p>}
    {months.some(m => m.status_basis === "historical_unavailable") &&
      <p className="sales-print-note">Status histórico indisponível para este acesso. A comparação, a média diária e a projeção podem ficar indisponíveis.</p>}
    <h2>Visão executiva</h2>
    <div className="sales-print-kpis">
      <div><h3>Total financeiro do período</h3><KpiAmount value={s.total} /><p>Diário + ajuste mensal</p></div>
      <div><h3>Competência mais recente</h3><KpiAmount value={latest?.total} />
        <p>{latest ? `${competency(latest.competency)} · ${monthStatus(latest)}` : "Indisponível"}
          {latest?.comparison.available && <small>Variação {ratio(latest.comparison.variation_pct)}</small>}</p></div>
      <div><h3>{best?.is_closed ? "Melhor competência fechada confirmada" : "Melhor competência completa"}</h3><KpiAmount value={best?.total} /><p>{best ? `${competency(best.competency)} · ${monthStatus(best)}` : "Sem competência completa confirmada"}</p></div>
      <div><h3>Unidade líder no período</h3><strong>{leader ? unitName(leader) : "Indisponível"}</strong><p>{money(s.leader?.total)} · {ratio(s.leader?.share_pct)}</p></div>
    </div>
    {months.length > 0 && <><h2>Panorama Gaúcha</h2>
    <Facts items={[
      ["Maior avanço", advance ? <>{competency(advance.competency)} · {ratio(advance.comparison.variation_pct)}<small><Comparison month={advance} /></small></> : "Sem competências fechadas comparáveis"],
      ["Ponto de atenção", decline ? <>{competency(decline.competency)} · {ratio(decline.comparison.variation_pct)}<small><Comparison month={decline} /></small></> : "Sem recuo comparável"],
      ["Ritmo da competência recente", pace ? <>{competency(pace.competency)} · {ratio(pace.comparison.variation_pct)}<small>Projeção linear (estimativa): {money(pace.is_estimate ? pace.projection : null)}</small><small>{pace.is_estimate && pace.reference_month ? `Referência ${competency(pace.reference_month)} · ${ratio(pace.projected_variation_pct)}` : "Comparação projetada indisponível"}</small></> : "Indisponível"],
      ["Concentração das duas maiores", ratio(s.top_two_share_pct)],
    ]} /></>}
  </>;
}

function Performance({ data, cells }: { data: SalesDashboard; cells: Map<string, SalesUnitMonth> }) {
  const names = new Map(data.units.map(u => [u.id, unitName(u)]));
  const max = visualMaximum(data.ranking.map(r => r.total));
  return <section>
    <h2>Desempenho das unidades</h2>
    {data.months.length > 0 && <>
      <figure><h3>Evolução mensal</h3>
        <PrintEvolution data={data} />
        <figcaption>Linha verde: total mensal. Pontos laranja: competências parciais. Linha laranja tracejada: média mensal {money(data.summary.monthly_average)}. Valores exatos no resumo mensal. Lacunas interrompem a linha.</figcaption>
      </figure>
      <figure><h3>Composição mensal por unidade</h3>
        <PrintStacked data={data} cells={cells} />
        <figcaption>Todas as séries autorizadas, inclusive as ocultas no gráfico interativo. As cores podem se repetir. O mapa de intensidade identifica cada unidade e seus valores exatos.</figcaption>
      </figure>
    </>}
    {data.ranking.length ? <Table title="Ranking das unidades" columns={["Unidade", "Posição", "Contribuição relativa", "Total financeiro", "Participação"]}
      widths={["40%", "9%", "17%", "21%", "13%"]}>
      {data.ranking.map(r => <tr key={r.unit_id}>
        <th scope="row">{names.get(r.unit_id)}</th><td>{r.position}</td>
        <td><svg className="sales-print-rank" viewBox="0 0 100 8" aria-hidden="true">
          <rect width="100" height="8" rx="2" fill="#e6eee8" />
          <rect width={Math.max(0, visualRatio(r.total, max)) * 100} height="8" rx="2" fill={unitColor(r.unit_id)} />
        </svg></td><td>{money(r.total)}</td><td>{ratio(r.share_pct)}</td>
      </tr>)}
    </Table> : <p>Ranking indisponível. Nenhuma unidade com total positivo.</p>}
  </section>;
}

function Monthly({ data }: { data: SalesDashboard }) {
  const combined = data.filters.scope === "combined";
  const positiveUnits = new Map<string, number>();
  for (const cell of data.unit_months) {
    if (!cell.total.startsWith("-") && cell.total !== "0.00") {
      positiveUnits.set(cell.competency, (positiveUnits.get(cell.competency) ?? 0) + 1);
    }
  }
  return <section>
    <h2>Comparativo financeiro</h2>
    <p>O resumo financeiro mensal traz os valores exatos da evolução e a média por dia de base.</p>
    <Table title="Resumo financeiro mensal" columns={["Competência", "Stone", ...(combined ? ["PIX"] : []), "Total exibido", "Média por dia"]}>
      {data.months.map(m => <tr key={m.competency}>
        <th scope="row">{competency(m.competency)}</th><td>{money(m.stone)}</td>{combined && <td>{money(m.pix)}</td>}
        <td>{money(m.total)}</td><td>{money(m.daily_average)}</td>
      </tr>)}
    </Table>
    <p>A base de comparação indica os dias considerados e as unidades com total positivo sobre o total do recorte.</p>
    <Table title="Base mensal e comparação" widths={["13%", "14%", "22%", "16%", "35%"]}
      columns={["Competência", "Base", "Situação", "Variação", "Referência e valores comparados"]}>
      {data.months.map(m => <tr key={m.competency}>
        <th scope="row">{competency(m.competency)}</th>
        <td>{m.partial === null ? "Dias indisponíveis" : `${m.partial ? m.last_day_with_data : m.days_in_month} dias`}<small>{positiveUnits.get(m.competency) ?? 0} / {data.units.length} unid.</small></td>
        <td>{monthStatus(m)}</td><td>{ratio(m.comparison.variation_pct)}</td><td><Comparison month={m} /></td>
      </tr>)}
    </Table>
  </section>;
}

function Heatmap({ data, cells }: { data: SalesDashboard; cells: Map<string, SalesUnitMonth> }) {
  const monthsPerTable = 4;
  const blocks = Array.from({ length: Math.ceil(data.months.length / monthsPerTable) }, (_, i) =>
    data.months.slice(i * monthsPerTable, (i + 1) * monthsPerTable));
  return <section>
    <h2>Mapa de intensidade · unidade × competência</h2>
    <p>Valores exatos das barras empilhadas. O verde mais intenso representa os maiores valores relativos no recorte, conforme a escala da API. O marcador identifica a cor da unidade no gráfico.</p>
    {blocks.map((months, i) => <Table key={months[0].competency} widths={["29%"]} title={`Mapa de intensidade · bloco ${i + 1} de ${blocks.length}`}
      columns={["Unidade", ...months.map(m => `${competency(m.competency)}${m.partial ? " · parcial" : ""}`)]}>
      {data.units.map(u => <tr key={u.id}><th scope="row"><span className="sales-print-dot" style={{ background: unitColor(u.id) }} />{unitName(u)}</th>
        {months.map(m => {
          const cell = cells.get(`${u.id}/${m.competency}`);
          return <td key={m.competency} style={cell && { backgroundColor: `color-mix(in srgb, var(--brand-green-700) ${intensity(cell.intensity) * 32}%, white)` }}>{money(cell?.total)}</td>;
        })}
      </tr>)}
    </Table>)}
  </section>;
}

function Daily({ data, selection }: { data: SalesDashboard; selection: DashboardSelection }) {
  const { daily } = data, series = dailySeries(data);
  const { observed, reference, estimate, month } = series;
  const selected = observed.find(p => String(p.day) === selection.day);
  return <section>
    <h2>Ritmo de vendas</h2>
    <Facts items={[
      ["Competência observada", month ? <>{competency(month.competency)}<small>{monthStatus(month)}</small></> : "Indisponível"],
      ["Referência anterior disponível", daily.reference_month ? competency(daily.reference_month) : "Indisponível"],
      ["Corte da comparação", daily.cutoff_day === null ? "Indisponível" : `Até dia ${daily.cutoff_day}`],
      ["Projeção linear (estimativa)", money(estimate)],
    ]} />
    {selection.day && <p className="sales-print-note">Dia em foco {selection.day} · {selected ? `${money(selected.total)} no dia e ${money(selected.cumulative)} acumulado` : "sem valor observado disponível"}.</p>}
    {!observed.length && <p>Sem detalhamento diário observado nesta competência.</p>}
    {(observed.length > 0 || reference.length > 0) && <>
      <figure><h3>Acumulado diário</h3><PrintDailyChart series={series} cutoff={daily.cutoff_day} />
        <figcaption>Verde: observado ({money(observed.at(-1)?.cumulative)}). Azul tracejado: referência. Laranja tracejado: estimativa, quando disponível. Ajustes mensais ficam fora da curva.</figcaption>
      </figure>
      <Table title="Valores diários e referência anterior" columns={["Série", "Data", "Total no dia", "Acumulado sem ajustes"]}>
        {[...observed, ...reference].map(p => <tr key={p.sale_date} className={p === selected ? "sales-print-selected" : undefined}>
          <th scope="row">{p.competency === daily.competency ? "Observado" : "Referência anterior"}</th><td>{p.sale_date.split("-").reverse().join("/")}</td>
          <td>{money(p.total)}</td><td>{money(p.cumulative)}</td>
        </tr>)}
      </Table>
    </>}
  </section>;
}

function Complement({ data }: { data: SalesDashboard }) {
  const { summary: s, filters, metadata, payment_mix: mix, months } = data;
  return <section>
    <h2>Indicadores complementares</h2>
    <Facts items={[
      ["Variação da competência recente", <>{ratio(s.latest?.comparison.variation_pct)}<small><Comparison month={s.latest} /></small></>],
      ["Média diária do período", money(s.daily_average)],
      ["Média mensal do período", money(s.monthly_average)],
      ["Participação da líder", ratio(s.leader?.share_pct)],
    ]} />
    <div className="sales-print-mix">
      <h3>Composição Stone / PIX</h3>
      <p>A composição usa os dois métodos. O total financeiro segue o escopo selecionado.</p>
      {mix.stone_share_pct !== null && mix.pix_share_pct !== null &&
        <svg viewBox="0 0 1000 6" aria-hidden="true">
          <rect width={`${mix.stone_share_pct}%`} height="6" fill="var(--brand-green-700)" />
          <rect x={`${mix.stone_share_pct}%`} width={`${mix.pix_share_pct}%`} height="6" fill="var(--brand-orange-700)" />
        </svg>}
      <Facts items={[
        ["Stone", `${money(mix.stone)} · ${ratio(mix.stone_share_pct)}`],
        ["PIX", `${money(mix.pix)} · ${ratio(mix.pix_share_pct)}`],
      ]} />
    </div>
    <h3>Contexto da base de cálculo</h3>
    <p>{months.length} competências disponíveis. Lacunas: {metadata.missing_months.map(competency).join(", ") || "nenhuma"}. Disponibilidade até {competency(filters.to)}:
      {" "}{metadata.first_available_month ? `${competency(metadata.first_available_month)} a ${competency(metadata.latest_available_month)}` : "indisponível"}.</p>
    <p>{metadata.global_status_visible ? "Status global conforme snapshot quando existente, com derivação prevista no contrato." : "O status histórico global está indisponível para este recorte. A situação do mês corrente usa somente as datas autorizadas."}
      {" "}A média mensal usa as competências disponíveis. A média diária usa os dias considerados e requer situação determinável.</p>
    <h3>Reconciliação interna</h3>
    <p>Total financeiro menos lançamentos diários e ajustes mensais. A diferença vem da API. O ajuste mensal fica sem atribuição a dias. A conferência bancária é uma etapa distinta.</p>
    <Table title="Diário, ajustes mensais e total financeiro" widths={["14%", "18%", "15%", "18%", "12%", "23%"]} columns={["Competência", "Lançamentos diários", "Ajuste mensal", "Total financeiro", "Diferença", "Cobertura / situação"]}>
      {months.map(m => <tr key={m.competency}><th scope="row">{competency(m.competency)}</th><td>{money(m.daily_total)}</td>
        <td>{money(m.adjustment_total)}</td><td>{money(m.total)}</td><td>{money(m.reconciliation_difference)}</td>
        <td>{monthStatus(m)}<small>Último dia informado: {m.last_day_with_data || "indisponível"}</small></td></tr>)}
      <tr className="sales-print-selected"><th scope="row">Total do período</th><td>{money(s.daily_total)}</td><td>{money(s.adjustment_total)}</td>
        <td>{money(s.total)}</td><td>{money(s.reconciliation_difference)}</td><td>Consolidado da API</td></tr>
    </Table>
  </section>;
}

export function SalesPrintReport({ data, readAt, selection }: { data: SalesDashboard; readAt: Date; selection: DashboardSelection }) {
  const cells = new Map(data.unit_months.map(cell => [`${cell.unit_id}/${cell.competency}`, cell]));
  return <article className="sales-print-report" aria-label="Relatório gerencial de vendas">
    <Executive data={data} readAt={readAt} selection={selection} />
    {data.months.length > 0 ? <>
      <Performance data={data} cells={cells} />
      <Monthly data={data} />
      {data.units.length > 0 && <Heatmap data={data} cells={cells} />}
      <Daily data={data} selection={selection} />
      <Complement data={data} />
    </> : data.units.length > 1 && <section>
      <h2>Unidades consideradas</h2>
      <ul className="sales-print-units">{data.units.map(u => <li key={u.id}>{unitName(u)}</li>)}</ul>
    </section>}
  </article>;
}
