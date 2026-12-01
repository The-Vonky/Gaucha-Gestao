import { useId, useState, type ReactNode } from "react";
import { Modal } from "../../shared/ui";
import { CompactPercent, Figure } from "./DashboardCharts";
import { comparisonLabel, competency, dashboardMoney as money, monthStatus, percent } from "./dashboard";
import type { SalesComparison, SalesDashboard, SalesMonth } from "./types";

const titles = {
  advance: "Maior avanço",
  decline: "Ponto de atenção",
  pace: "Ritmo atual e concentração",
};

type Indicator = keyof typeof titles;

export function DashboardInsights({ data }: { data: SalesDashboard }) {
  const [indicator, setIndicator] = useState<Indicator>();
  const titleId = useId();
  const { strongest_advance: advance, largest_decline: decline, pace } = data.insights;
  const trigger = (id: Indicator) => <>
    <h3 id={`${titleId}-${id}`}>{titles[id]}</h3>
    <button type="button" className="sales-insight-trigger" aria-haspopup="dialog" aria-labelledby={`${titleId}-${id}`}
      onClick={event => { event.currentTarget.focus({ preventScroll: true }); setIndicator(id); }}>
      <span className="sales-insight-chevron" aria-hidden="true" />
    </button>
  </>;
  return <Figure title="Panorama Gaúcha" description="Principais movimentos no recorte selecionado, fornecidos pelo motor analítico.">
    <div className="sales-insights">
      <article className="sales-insight" data-tone={advance?.comparison.trend ?? "neutral"}>{trigger("advance")}
        <p>{advance ? <><strong>{competency(advance.competency)} · <CompactPercent value={advance.comparison.variation_pct} /></strong><small>{comparisonLabel(advance)}</small></> : "Sem competências fechadas comparáveis"}</p></article>
      <article className="sales-insight" data-tone={decline ? "down" : "neutral"}>{trigger("decline")}
        <p>{decline ? <><strong>{competency(decline.competency)} · <CompactPercent value={decline.comparison.variation_pct} /></strong><small>Maior recuo · {comparisonLabel(decline)}</small></> : "Sem recuo comparável disponível"}</p></article>
      <article className="sales-insight" data-tone="neutral">{trigger("pace")}
        <p>{pace ? <><strong>{competency(pace.competency)} · <CompactPercent value={pace.comparison.available ? pace.comparison.variation_pct : null} /></strong><small>Ritmo da competência recente</small></> : "Indisponível"}</p>
        <p>Projeção linear — estimativa: <strong>{money(pace?.is_estimate ? pace.projection : null)}</strong>
          <small>Comparação projetada: {pace?.is_estimate ? <><CompactPercent value={pace.projected_variation_pct} /> · referência {competency(pace.reference_month)}</> : "Sem comparação projetada disponível"}</small></p>
        <p>As duas principais: <strong><CompactPercent value={data.summary.top_two_share_pct} /></strong></p>
        <details><summary>Precisão dos percentuais</summary><small>Ritmo: {percent(pace?.comparison.available ? pace.comparison.variation_pct : null)} · concentração: {percent(data.summary.top_two_share_pct)} · projeção: {pace?.is_estimate ? `${percent(pace.projected_variation_pct)} · referência ${competency(pace.reference_month)}` : "Sem comparação"}</small></details>
      </article>
    </div>
    {indicator && <Modal title={titles[indicator]} onClose={() => setIndicator(undefined)} closeOnBackdrop>
      <div className="sales-insight-modal">
        {indicator === "pace" ? <PaceExplanation data={data} /> : <MovementExplanation
          month={indicator === "advance" ? advance : decline} decline={indicator === "decline"} />}
      </div>
    </Modal>}
  </Figure>;
}

function MovementExplanation({ month, decline }: { month: SalesMonth | null; decline: boolean }) {
  return <>
    <p>{decline
      ? "Mostra a maior queda percentual no recorte. Esse indicador exige uma variação negativa."
      : "Mostra a maior variação percentual no recorte. Se todas as competências elegíveis recuaram, o destaque é a menor queda."}</p>
    {month ? <dl className="sales-definition">
      <Detail label="Competência em destaque">{competency(month.competency)} · {monthStatus(month)}</Detail>
      <ComparisonDetails comparison={month.comparison} />
    </dl> : <p><strong>{decline ? "Sem recuo comparável disponível." : "Sem competências fechadas comparáveis."}</strong></p>}
    <p>A referência é a última competência disponível antes da atual. Ambas precisam estar completas e dentro do período selecionado, com referência diferente de zero. Em caso de empate, fica a competência mais antiga.</p>
    <VariationRule />
  </>;
}

function PaceExplanation({ data }: { data: SalesDashboard }) {
  const { pace } = data.insights;
  const latest = data.summary.latest;
  const concentration = data.summary.top_two_share_pct;
  return <>
    <p>O ritmo compara a competência mais recente do recorte com a anterior disponível, mesmo quando há meses sem dados entre elas. Em competência parcial, usa as somas diárias até o mesmo dia nos dois meses. Em competência completa, usa os totais mensais.</p>
    {pace ? <dl className="sales-definition">
      <Detail label="Competência mais recente">{competency(pace.competency)}{latest && ` · ${monthStatus(latest)}`}</Detail>
      <ComparisonDetails comparison={pace.comparison} />
      <Detail label="Projeção linear">
        {pace.is_estimate ? <>{money(pace.projection)} · estimativa
          {pace.projected_variation_pct !== null
            ? <small>Comparação projetada: {percent(pace.projected_variation_pct)} · referência {competency(pace.reference_month)}</small>
            : <small>Sem comparação projetada disponível{pace.reference_month && ` · referência ${competency(pace.reference_month)}`}</small>}
        </> : "Sem projeção disponível"}
      </Detail>
    </dl> : <p><strong>Sem competência disponível neste recorte.</strong></p>}
    <p>A projeção divide o total diário acumulado pelo último dia com dados e multiplica pelos dias do mês. Só é calculada com parcialidade confirmada e dias de base. Exclui ajustes mensais. A comparação projetada usa o total mensal da referência.</p>
    <dl className="sales-definition">
      <Detail label="Concentração das duas maiores">{concentration === null ? "Indisponível" : percent(concentration)}
        <small>{competency(data.filters.from)} a {competency(data.filters.to)}</small>
      </Detail>
    </dl>
    <p>A concentração divide a soma das duas unidades com maiores totais pelo total financeiro do período e multiplica por 100, no mesmo escopo de unidades e meios de pagamento. Usa a unidade disponível quando há somente uma. A base total zero torna o percentual indisponível.</p>
    <VariationRule />
  </>;
}

function ComparisonDetails({ comparison }: { comparison: SalesComparison }) {
  const { reference_month, cutoff_day, current_amount, reference_amount, available, variation_pct } = comparison;
  return <>
    <Detail label="Competência de referência">{reference_month ? competency(reference_month) : "Sem competência anterior disponível"}
      {cutoff_day !== null && ` · corte até dia ${cutoff_day}`}
    </Detail>
    <Detail label="Valor atual">{money(current_amount)}</Detail>
    <Detail label="Valor de referência">{money(reference_amount)}</Detail>
    <Detail label="Variação observada">{percent(available ? variation_pct : null)}</Detail>
  </>;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function VariationRule() {
  return <p>Variação percentual = (valor atual − valor de referência) ÷ valor absoluto da referência × 100. Sem referência válida, com base zero ou status indeterminado, a variação fica indisponível. Os percentuais usam até seis casas decimais da API.</p>;
}
