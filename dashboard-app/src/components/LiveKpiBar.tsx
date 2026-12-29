import { CheckCircle2, RefreshCw, ShieldCheck, TrendingUp, X } from 'lucide-react';
import {
  type AdsConversionFlashedEvent,
  type BusinessKpiSnapshot,
  type SseConnectionState,
  formatEgp,
} from '../types';

export interface LiveKpiBarProps {
  kpis: BusinessKpiSnapshot | null;
  connectionState: SseConnectionState;
  flashBanner: AdsConversionFlashedEvent | null;
  roasPulseActive: boolean;
  kpiHighlight: 'refill' | 'rescue' | 'ads' | 'reset' | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  onDismissFlash: () => void;
}

const CONNECTION_META: Record<
  SseConnectionState,
  { label: string; dotClass: string; textClass: string }
> = {
  connected: {
    label: 'Live',
    dotClass: 'bg-emerald-400',
    textClass: 'text-emerald-300',
  },
  connecting: {
    label: 'Connecting',
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-300',
  },
  reconnecting: {
    label: 'Reconnecting',
    dotClass: 'bg-amber-400 animate-pulse',
    textClass: 'text-amber-300',
  },
  disconnected: {
    label: 'Offline',
    dotClass: 'bg-rose-400',
    textClass: 'text-rose-300',
  },
};

export function LiveKpiBar({
  kpis,
  connectionState,
  flashBanner,
  roasPulseActive,
  kpiHighlight,
  isRefreshing,
  onRefresh,
  onDismissFlash,
}: LiveKpiBarProps) {
  const status = CONNECTION_META[connectionState];

  const refillCardActive = kpiHighlight === 'refill';
  const rescueCardActive = kpiHighlight === 'rescue';
  const adsCardActive = roasPulseActive || kpiHighlight === 'ads';

  return (
    <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 px-3 pb-2.5 pt-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
            <TrendingUp className="h-3 w-3" aria-hidden="true" />
          </span>
          <h1 className="truncate text-xs font-semibold tracking-wide text-slate-100">
            Growth OS
          </h1>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium ${status.textClass}`}
            role="status"
            aria-live="polite"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${status.dotClass}`} aria-hidden="true" />
            {status.label}
          </span>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-label="Refresh dashboard data"
          title="Refresh"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-800 bg-slate-900 text-slate-300 transition-colors hover:border-slate-700 hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/60 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <div
          className={`min-w-0 rounded-md border px-2 py-1.5 transition-colors duration-300 ${
            refillCardActive
              ? 'border-amber-500/60 bg-amber-950/40'
              : 'border-slate-800 bg-slate-900'
          }`}
        >
          <div className="truncate text-[10px] font-medium text-slate-400">Auto-Refill Rev</div>
          <div className="tabular-nums mt-0.5 truncate text-xs font-semibold text-slate-100">
            {kpis ? formatEgp(kpis.autoRefillRevenueEgp) : '--'}
          </div>
        </div>

        <div
          className={`min-w-0 rounded-md border px-2 py-1.5 transition-colors duration-300 ${
            rescueCardActive
              ? 'border-teal-500/60 bg-teal-950/40'
              : 'border-slate-800 bg-slate-900'
          }`}
        >
          <div className="truncate text-[10px] font-medium text-slate-400">J&amp;T Rescued</div>
          <div className="tabular-nums mt-0.5 flex items-baseline gap-1 text-xs font-semibold text-teal-300">
            <span>{kpis ? kpis.jntReturnsRescuedCount : '--'}</span>
            <span className="truncate text-[10px] font-normal text-slate-400">orders</span>
          </div>
        </div>

        <div
          className={`min-w-0 rounded-md border px-2 py-1.5 transition-colors duration-300 ${
            adsCardActive
              ? 'animate-roas-pulse border-emerald-500/80 bg-emerald-950/50'
              : 'border-slate-800 bg-slate-900'
          }`}
        >
          <div className="flex items-center gap-1 truncate text-[10px] font-medium text-slate-400">
            <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="truncate">Real ROAS</span>
          </div>
          <div className="tabular-nums mt-0.5 truncate text-xs font-semibold text-emerald-300">
            {kpis ? `${kpis.googleAdsSyncedCount} synced` : '--'}
          </div>
          <div className="tabular-nums truncate text-[10px] text-slate-400">
            {kpis ? formatEgp(kpis.googleAdsSyncedRevenueEgp) : ''}
          </div>
        </div>
      </div>

      {flashBanner && (
        <div
          role="alert"
          className="animate-banner-in mt-2 flex items-start justify-between gap-2 rounded-md border border-emerald-500/50 bg-emerald-950/70 px-2.5 py-2 text-emerald-100"
        >
          <div className="flex min-w-0 items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold leading-tight text-emerald-200">
                {flashBanner.message}
              </div>
              <div className="tabular-nums mt-0.5 truncate text-[10px] text-emerald-300/90">
                {flashBanner.orderId ? `${flashBanner.orderId} · ` : ''}
                +{formatEgp(flashBanner.valueEgp)}
                {flashBanner.gclid ? ` · gclid ${flashBanner.gclid.slice(0, 12)}` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissFlash}
            aria-label="Dismiss conversion alert"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-emerald-300 hover:bg-emerald-900/60 hover:text-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-400/60"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}
    </header>
  );
}
