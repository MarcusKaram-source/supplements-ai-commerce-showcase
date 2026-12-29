import { AlertTriangle, Tag } from 'lucide-react';
import { type FefoClearanceBatch, formatEgp } from '../types';

export interface FefoAlertCardProps {
  batches: FefoClearanceBatch[];
}

export function FefoAlertCard({ batches }: FefoAlertCardProps) {
  return (
    <section
      aria-label="FEFO Near-Expiry Clearance Alerts"
      className="rounded-lg border border-slate-800 bg-slate-900 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          <h2 className="text-xs font-semibold text-slate-100">FEFO Clearance Alerts</h2>
        </div>
        <span className="tabular-nums rounded border border-amber-500/30 bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
          {batches.length} active
        </span>
      </div>

      {batches.length === 0 ? (
        <p className="mt-2 text-[11px] text-slate-400">
          No near-expiry batches in the clearance window right now.
        </p>
      ) : (
        <ul className="mt-2.5 space-y-2">
          {batches.map((batch) => (
            <li
              key={batch.id}
              className="rounded-md border border-amber-500/30 bg-amber-950/20 px-2.5 py-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div dir="auto" className="truncate text-xs font-semibold text-slate-100">
                    {batch.productNameEn}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                    <span className="font-mono">{batch.batchCode}</span>
                    <span className="tabular-nums">{batch.quantityAvailable} left</span>
                  </div>
                </div>
                <span className="tabular-nums shrink-0 rounded border border-amber-500/40 bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  {batch.daysLeft}d left
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2 border-t border-amber-500/20 pt-1.5">
                <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">{batch.clearanceDiscountPct}% Clearance</span>
                </span>
                <div className="tabular-nums flex items-baseline gap-1.5">
                  <span className="text-[10px] text-slate-400 line-through">
                    {formatEgp(batch.originalPriceEgp)}
                  </span>
                  <span className="text-xs font-semibold text-emerald-300">
                    {formatEgp(batch.discountedPriceEgp)}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
