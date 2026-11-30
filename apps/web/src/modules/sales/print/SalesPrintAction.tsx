import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useLocation } from "react-router-dom";
import { useAuth } from "../../../core/auth/AuthProvider";
import { salesDashboard } from "../api";
import type { DashboardSelection } from "../dashboard";
import type { DashboardFilters, SalesDashboard } from "../types";
import { printGrantKey, printMessage, verifyPrintAccess, verifyPrintEnvelope } from "./authorize";
import { SalesPrintReport } from "./SalesPrintReport";
import "./print.css";

type PreparedReport = { data: SalesDashboard; readAt: Date; selection: DashboardSelection };
const browserLocation = () => window.location.pathname + window.location.search + window.location.hash;

export function SalesPrintAction({ filters, selection, blocked, revision }: {
  filters: DashboardFilters; selection: DashboardSelection; blocked: boolean; revision: string;
}) {
  const { session, grants } = useAuth();
  const { pathname, search, hash } = useLocation();
  const location = pathname + search + hash;
  const grantKey = printGrantKey(grants);
  const context = JSON.stringify([session?.user.id, grantKey, selection, filters.daily_month, blocked, revision]);
  const token = session?.access_token;
  const hintId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const attempt = useRef<AbortController | null>(null);
  const print = useRef<() => void>(() => {});
  const [report, setReport] = useState<PreparedReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const surface = root.current!;
    let printed = false;
    let fallback: number | undefined;
    const media = window.matchMedia?.("print");
    let enteredPrintMedia = false;
    function release() {
      window.clearTimeout(fallback);
      delete surface.dataset.active;
      enteredPrintMedia = false;
      printed = false;
      attempt.current?.abort();
      attempt.current = null;
    }
    function close() {
      if (!surface.dataset.active) return;
      release();
      setReport(null);
      setBusy(false);
      requestAnimationFrame(() => button.current?.focus());
    }
    function beforePrint() {
      if (!surface.dataset.active) return;
      if (printed || browserLocation() !== location) close();
      else {
        printed = true;
        window.clearTimeout(fallback);
        fallback = window.setTimeout(close, 60_000);
      }
    }
    function mediaChanged(event: MediaQueryListEvent) {
      if (!surface.dataset.active) return;
      if (event.matches) enteredPrintMedia = true;
      else if (enteredPrintMedia) close();
    }
    setReport(null);
    setBusy(false);
    setError("");
    print.current = () => {
      surface.dataset.active = "true";
      fallback = window.setTimeout(close, 10_000);
      try {
        window.print();
      } catch (error) {
        window.clearTimeout(fallback);
        throw error;
      }
    };
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", close);
    media?.addEventListener("change", mediaChanged);
    return () => {
      release();
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", close);
      media?.removeEventListener("change", mediaChanged);
    };
  }, [context, token, location]);

  async function prepare() {
    if (blocked || !session || !token || attempt.current || browserLocation() !== location) return;
    const controller = new AbortController();
    attempt.current = controller;
    const { signal } = controller;
    const surface = root.current!;
    function assertCurrent() {
      signal.throwIfAborted();
      // A URL pode avançar antes do commit da transição de rota do React.
      if (browserLocation() !== location) throw new DOMException("Recorte alterado", "AbortError");
    }
    setBusy(true);
    setError("");
    try {
      await verifyPrintAccess(token, session.user.id, grantKey, signal);
      const data = await salesDashboard(filters, token);
      const readAt = new Date();
      assertCurrent();
      // A folha usa recursos vetoriais inline e a tipografia do próprio aplicativo.
      await document.fonts?.ready;
      const confirmed = await verifyPrintAccess(token, session.user.id, grantKey, signal);
      assertCurrent();
      verifyPrintEnvelope(data, filters, confirmed);
      flushSync(() => setReport({ data, readAt, selection }));
      assertCurrent();
      print.current();
    } catch (cause) {
      if (signal.aborted) return;
      delete surface.dataset.active;
      setReport(null);
      attempt.current = null;
      setBusy(false);
      if (browserLocation() === location) setError(printMessage(cause));
    }
  }

  return <>
    <button ref={button} type="button" onClick={() => void prepare()} disabled={blocked || busy}
      aria-describedby={hintId} title="Usa os filtros aplicados e todas as séries autorizadas">Imprimir / PDF</button>
    <span className="visually-hidden" id={hintId}>Usa os filtros aplicados e todas as séries autorizadas, inclusive as ocultas no gráfico.</span>
    {busy && <span className="sales-print-status" role="status">Preparando impressão…</span>}
    {error && <span className="sales-print-status" role="alert">{error}</span>}
    {createPortal(<div className="sales-print-root" ref={root}>
      <div className="sales-print-instructions">
        <h1>Impressão do Dashboard de Vendas</h1>
        <p>Use <strong>Imprimir / PDF</strong> no Dashboard para consultar seu recorte e preparar o relatório.</p>
      </div>
      {report && <SalesPrintReport {...report} />}
    </div>, document.body)}
  </>;
}
