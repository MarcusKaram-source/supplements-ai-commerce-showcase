import { CalendarClock, MapPin, Megaphone, Package, Wallet } from 'lucide-react';
import {
  type CustomerTier,
  type DashboardCustomer,
  type RefillRadar,
  formatEgp,
  formatShortDate,
} from '../types';

export interface RefillRadarCardProps {
  customer: DashboardCustomer;
  refillRadar: RefillRadar | null;
}

const TIER_STYLES: Record<CustomerTier, string> = {
  VIP: 'border-amber-500/40 bg-amber-950/50 text-amber-300',
  REPEAT: 'border-teal-500/40 bg-teal-950/50 text-teal-300',
  NEW: 'border-slate-700 bg-slate-800 text-slate-300',
};

function getRefillStatusCopy(radar: RefillRadar): {
  label: string;
  barClass: string;
  pillClass: string;
} {
  if (radar.status === 'REORDERED') {
    return {
      label: 'Reordered',
      barClass: 'bg-emerald-500',
      pillClass: 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300',
    };
  }
  if (radar.daysRemaining <= 0) {
    return {
      label: 'Refill Overdue',
      barClass: 'bg-rose-500',
      pillClass: 'border-rose-500/40 bg-rose-950/50 text-rose-300',
    };
  }
  if (radar.isDueSoon || radar.daysRemaining <= radar.shippingBufferDays) {
    const hours = radar.daysRemaining * 24;
    return {
      label: hours <= 48 ? `Refill Due in ${hours}h` : `Refill Due in ${radar.daysRemaining}d`,
      barClass: 'bg-amber-400',
      pillClass: 'border-amber-500/40 bg-amber-950/50 text-amber-300',
    };
  }
  return {
    label: `${radar.daysRemaining}d remaining`,
    barClass: 'bg-sky-500',
    pillClass: 'border-slate-700 bg-slate-800 text-slate-300',
  };
}

export function RefillRadarCard({ customer, refillRadar }: RefillRadarCardProps) {
  const safeTotalDays = refillRadar ? Math.max(1, refillRadar.totalDays) : 1;
  const clampedElapsed = refillRadar
    ? Math.min(safeTotalDays, Math.max(0, refillRadar.daysElapsed))
    : 0;
  const progressPct = Math.round((clampedElapsed / safeTotalDays) * 100);
  const statusMeta = refillRadar ? getRefillStatusCopy(refillRadar) : null;

  return (
    <section
      aria-label="Customer Profile and Refill Radar"
      className="rounded-lg border border-slate-800 bg-slate-900 p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 dir="auto" className="truncate text-sm font-semibold text-slate-100">
            {customer.fullName}
          </h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
            <span className="tabular-nums">{customer.phone}</span>
            {customer.city && (
              <span className="inline-flex min-w-0 items-center gap-0.5">
                <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span dir="auto" className="truncate">
                  {customer.city}
                </span>
              </span>
            )}
          </div>
        </div>
        <span
          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${TIER_STYLES[customer.tier]}`}
        >
          {customer.tier}
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {customer.adSource ? (
          <span className="inline-flex max-w-full items-center gap-1 rounded border border-sky-500/30 bg-sky-950/40 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
            <Megaphone className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span dir="auto" className="truncate">
              {customer.adSource}
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-400">
            Organic / Direct
          </span>
        )}

        {customer.gclid ? (
          <span
            title={customer.gclid}
            className="inline-flex max-w-full items-center rounded border border-emerald-500/30 bg-emerald-950/40 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300"
          >
            <span className="truncate">gclid: {customer.gclid}</span>
          </span>
        ) : (
          <span className="inline-flex items-center rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-400">
            No gclid
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-2">
          <div className="flex items-center gap-1 text-[10px] text-slate-400">
            <Wallet className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Total Spent</span>
          </div>
          <div className="tabular-nums mt-0.5 truncate text-xs font-semibold text-slate-100">
            {formatEgp(customer.totalSpentEgp)}
          </div>
        </div>

        <div className="min-w-0 rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-2">
          <div className="flex items-center gap-1 text-[10px] text-slate-400">
            <Package className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Last Product</span>
          </div>
          <div dir="auto" className="mt-0.5 truncate text-xs font-medium text-slate-200">
            {customer.lastProductName ?? 'No delivered item'}
          </div>
        </div>
      </div>

      <div className="mt-3 border-t border-slate-800 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            <span>Refill Radar</span>
          </div>
          {statusMeta && (
            <span
              className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusMeta.pillClass}`}
            >
              {statusMeta.label}
            </span>
          )}
        </div>

        {refillRadar && statusMeta ? (
          <div className="mt-2">
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span dir="auto" className="truncate font-medium text-slate-300">
                {refillRadar.productNameEn}
              </span>
              <span className="tabular-nums shrink-0 font-semibold text-slate-100">
                Day {clampedElapsed} / {safeTotalDays}
              </span>
            </div>

            <div
              className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800"
              role="progressbar"
              aria-valuenow={clampedElapsed}
              aria-valuemin={0}
              aria-valuemax={safeTotalDays}
              aria-label={`Refill progress Day ${clampedElapsed} of ${safeTotalDays}`}
            >
              <div
                className={`h-full rounded-full transition-all duration-500 ${statusMeta.barClass}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
              <span className="tabular-nums">
                Buffer: {refillRadar.shippingBufferDays}d J&amp;T SLA
              </span>
              <span className="tabular-nums">
                Empty: {formatShortDate(refillRadar.expectedEmptyDate)}
              </span>
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] text-slate-400">
            No active refill schedule yet. Schedules start once J&amp;T marks an order delivered.
          </p>
        )}
      </div>
    </section>
  );
}
