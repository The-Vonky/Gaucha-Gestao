import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useLocation } from "react-router-dom";
import { useAuth } from "../../../core/auth/AuthProvider";
import { LoadingState, Modal } from "../../../shared/ui";
import { salesDashboard } from "../api";
import type { DashboardFilters, SalesDashboard } from "../types";
import { printGrantKey, printMessage, verifyPrintAccess, verifyPrintEnvelope, verifyVisibleDashboard } from "./authorize";
import "./print.css";

const browserLocation = () => window.location.pathname + window.location.search + window.location.hash;
const presentationChanged = "A apresentação mudou durante a preparação. Confira a Visão geral e tente novamente.";
const visualChange = (records: MutationRecord[]) =>
  records.some(record => (record.target as Element).matches("details, .sales-legend button"));

type PrintAttempt = {
  controller: AbortController;
  observer: MutationObserver;
  timer: number;
  printed: boolean;
  inPrintMedia: boolean;
};

export function SalesPrintAction({ filters, snapshot, dailySnapshot, blocked, revision, onPaperChange }: {
  filters: DashboardFilters;
  snapshot?: SalesDashboard;
  dailySnapshot?: Pick<SalesDashboard, "daily" | "months">;
  blocked: boolean;
  revision: string;
  onPaperChange: (ready: boolean) => void;
}) {
  const { session, grants } = useAuth();
  const { pathname, search, hash } = useLocation();
  const location = pathname + search + hash;
  const grantKey = printGrantKey(grants);
  const context = JSON.stringify([session?.user.id, grantKey, filters, blocked, revision]);
  const token = session?.access_token;
  const hintId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const attempt = useRef<PrintAttempt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const discard = useCallback(() => {
    const current = attempt.current;
    attempt.current = null;
    if (marker.current) delete marker.current.dataset.active;
    if (!current) return;
    window.clearTimeout(current.timer);
    current.observer.disconnect();
    current.controller.abort();
  }, []);

  const finish = useCallback((message = "") => {
    discard();
    onPaperChange(false);
    setBusy(false);
    setError(message);
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  }, [discard, onPaperChange]);

  useLayoutEffect(() => {
    const media = window.matchMedia?.("print");
    function close() {
      if (marker.current?.dataset.active) finish();
    }
    function beforePrint() {
      const current = attempt.current;
      if (!current || !marker.current?.dataset.active) return;
      if (current.printed || browserLocation() !== location) {
        finish();
        return;
      }
      current.printed = true;
      window.clearTimeout(current.timer);
      current.timer = window.setTimeout(close, 60_000);
    }
    function mediaChanged(event: MediaQueryListEvent) {
      const current = attempt.current;
      if (!current || !marker.current?.dataset.active) return;
      if (event.matches) current.inPrintMedia = true;
      else if (current.inPrintMedia) close();
    }
    onPaperChange(false);
    setBusy(false);
    setError("");
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", close);
    media?.addEventListener("change", mediaChanged);
    return () => {
      discard();
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", close);
      media?.removeEventListener("change", mediaChanged);
    };
  }, [context, token, location, snapshot, dailySnapshot, discard, finish, onPaperChange]);

  async function prepare() {
    const dashboard = button.current?.closest(".sales-dashboard");
    if (blocked || !snapshot || !dailySnapshot || !session || !token || !dashboard
      || attempt.current || browserLocation() !== location) return;

    const controller = new AbortController();
    const { signal } = controller;
    const observer = new MutationObserver(records => {
      if (visualChange(records)) {
        finish(presentationChanged);
      }
    });
    observer.observe(dashboard, { subtree: true, attributes: true, attributeFilter: ["open", "aria-pressed"] });
    const current = {
      controller, observer, printed: false, inPrintMedia: false,
      timer: window.setTimeout(() => finish("A preparação demorou mais que o esperado. Confira a conexão e tente novamente."), 45_000),
    };
    attempt.current = current;
    const assertCurrent = () => {
      signal.throwIfAborted();
      // A URL pode avançar antes do commit da transição de rota do React.
      if (browserLocation() !== location) throw new DOMException("Recorte alterado", "AbortError");
      if (visualChange(observer.takeRecords())) {
        finish(presentationChanged);
        signal.throwIfAborted();
      }
    };

    setBusy(true);
    setError("");
    try {
      await verifyPrintAccess(token, session.user.id, grantKey, signal);
      assertCurrent();
      const data = await salesDashboard(filters, token, signal);
      assertCurrent();
      await document.fonts?.ready;
      assertCurrent();
      const confirmed = await verifyPrintAccess(token, session.user.id, grantKey, signal);
      assertCurrent();
      verifyPrintEnvelope(data, filters, confirmed);
      verifyVisibleDashboard(data, snapshot, dailySnapshot);

      flushSync(() => {
        setBusy(false);
        onPaperChange(true);
      });
      assertCurrent();
      window.clearTimeout(current.timer);
      current.timer = window.setTimeout(() => finish(), 10_000);
      marker.current!.dataset.active = "true";
      window.print();
    } catch (cause) {
      if (!signal.aborted) finish(browserLocation() === location ? printMessage(cause) : "");
    }
  }

  return <>
    <button ref={button} type="button" onClick={() => void prepare()} disabled={blocked || !snapshot || !dailySnapshot || busy}
      aria-describedby={hintId} title="Imprime a Visão geral com o recorte aplicado">Imprimir / PDF</button>
    <span className="visually-hidden" id={hintId}>Mantém os filtros aplicados, as séries visíveis e as seções abertas da Visão geral.</span>
    {error && <p className="sales-print-error" role="alert">{error}</p>}
    {createPortal(<>
      <div className="sales-print-root" ref={marker}>
        <h1>Impressão do Dashboard de Vendas</h1>
        <p>Use <strong>Imprimir / PDF</strong> no Dashboard para conferir seu recorte e preparar a impressão.</p>
      </div>
      {busy && <Modal title="Preparando impressão…" onClose={() => finish()}>
        <LoadingState label="Aguarde enquanto preparamos o Dashboard." />
      </Modal>}
    </>, document.body)}
  </>;
}
