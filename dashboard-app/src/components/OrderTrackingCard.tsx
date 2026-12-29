import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  PackageCheck,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import {
  type AdsConversionStatus,
  type DashboardOrder,
  type ShipmentStatus,
  formatEgp,
  formatShortDate,
} from '../types';

export interface OrderTrackingCardProps {
  orders: DashboardOrder[];
}

const SHIPMENT_BADGES: Record<ShipmentStatus, { label: string; className: string }> = {
  CREATED: {
    label: 'Shipment Created',
    className: 'border-slate-700 bg-slate-800 text-slate-300',
  },
  OUT_FOR_DELIVERY: {
    label: 'Out for Delivery',
    className: 'border-sky-500/40 bg-sky-950/50 text-sky-300',
  },
  DELIVERY_FAILED_UNREACHABLE: {
    label: 'Delivery Failed',
    className: 'border-rose-500/50 bg-rose-950/60 text-rose-300',
  },
  RESCHEDULED: {
    label: 'Rescheduled · Saved Return',
    className: 'border-teal-500/50 bg-teal-950/60 text-teal-300',
  },
  DELIVERED_CASH_COLLECTED: {
    label: 'Delivered · Cash Collected',
    className: 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300',
  },
  RETURNED_TO_SENDER: {
    label: 'Returned to Sender',
    className: 'border-rose-500/40 bg-rose-950/40 text-rose-300',
  },
};

const ADS_BADGES: Record<AdsConversionStatus, { label: string; className: string }> = {
  NOT_APPLICABLE: {
    label: 'Not Applicable',
    className: 'border-slate-700 bg-slate-800/80 text-slate-300',
  },
  PENDING_DELIVERY: {
    label: 'Pending Delivery',
    className: 'border-amber-500/40 bg-amber-950/50 text-amber-300',
  },
  QUEUED: {
    label: 'Queued for Upload',
    className: 'border-sky-500/40 bg-sky-950/50 text-sky-300',
  },
  SENT_CASH_COLLECTED: {
    label: 'Sent - Cash Collected',
    className: 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300',
  },
  FAILED: {
    label: 'Conversion Failed',
    className: 'border-rose-500/40 bg-rose-950/50 text-rose-300',
  },
};

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function OrderTrackingCard({ orders }: OrderTrackingCardProps) {
  const [copiedTracking, setCopiedTracking] = useState(false);

  const latestOrder = orders[0];

  const handleCopyTracking = async (trackingNo: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(trackingNo);
      setCopiedTracking(true);
      window.setTimeout(() => setCopiedTracking(false), 1800);
    } catch {
      setCopiedTracking(false);
    }
  };

  if (!latestOrder) {
    return (
      <section
        aria-label="Order and Shipment Tracking"
        className="rounded-lg border border-slate-800 bg-slate-900 p-3"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Truck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <span>Latest Order &amp; J&amp;T Tracking</span>
        </div>
        <p className="mt-2 text-[11px] text-slate-400">
          No EasyOrders records found for this customer yet.
        </p>
      </section>
    );
  }

  const shipmentBadge = latestOrder.shipment
    ? SHIPMENT_BADGES[latestOrder.shipment.status]
    : null;
  const adsBadge = ADS_BADGES[latestOrder.adsConversionStatus];
  const recentEvents = latestOrder.shipment ? latestOrder.shipment.events.slice(0, 3) : [];

  return (
    <section
      aria-label="Order and Shipment Tracking"
      className="rounded-lg border border-slate-800 bg-slate-900 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <PackageCheck className="h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden="true" />
          <h2 className="truncate text-xs font-semibold text-slate-100">
            Order {latestOrder.easyOrdersId}
          </h2>
        </div>
        <span className="tabular-nums shrink-0 text-[10px] text-slate-400">
          {formatShortDate(latestOrder.createdAt)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {shipmentBadge ? (
          <span
            className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${shipmentBadge.className}`}
          >
            {shipmentBadge.label}
          </span>
        ) : (
          <span className="inline-flex items-center rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300">
            {latestOrder.status}
          </span>
        )}

        <span
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${adsBadge.className}`}
        >
          <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Ads: {adsBadge.label}</span>
        </span>
      </div>

      {latestOrder.shipment && (
        <div className="mt-2.5 rounded-md border border-slate-800 bg-slate-950/70 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] text-slate-400">{latestOrder.shipment.carrier}</div>
              <div className="tabular-nums truncate font-mono text-[11px] font-medium text-slate-200">
                {latestOrder.shipment.trackingNo}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void handleCopyTracking(latestOrder.shipment?.trackingNo ?? '');
              }}
              aria-label="Copy J&T tracking number"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-800 bg-slate-900 text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/60"
            >
              {copiedTracking ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {latestOrder.shipment.failureReason &&
            latestOrder.shipment.status === 'DELIVERY_FAILED_UNREACHABLE' && (
              <p className="mt-1.5 rounded border border-rose-500/30 bg-rose-950/40 px-2 py-1 text-[10px] text-rose-200">
                {latestOrder.shipment.failureReason}
              </p>
            )}

          {latestOrder.shipment.rescheduledWindow && (
            <p className="mt-1.5 rounded border border-teal-500/30 bg-teal-950/40 px-2 py-1 text-[10px] text-teal-200">
              Window: {latestOrder.shipment.rescheduledWindow}
            </p>
          )}
        </div>
      )}

      <ul className="mt-2.5 divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-slate-950/40">
        {latestOrder.items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-2 px-2.5 py-2">
            <div className="min-w-0">
              <div dir="auto" className="truncate text-[11px] font-medium text-slate-200">
                {item.productNameEn}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                <span className="tabular-nums">Qty {item.quantity}</span>
                {item.discountPct > 0 && (
                  <span className="rounded bg-amber-950/70 px-1 py-0.5 text-[9px] font-semibold text-amber-300">
                    -{item.discountPct}% FEFO
                  </span>
                )}
              </div>
            </div>
            <span className="tabular-nums shrink-0 text-[11px] font-semibold text-slate-100">
              {formatEgp(item.lineTotalEgp)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-2.5 space-y-1 border-t border-slate-800 pt-2 text-[11px]">
        <div className="flex justify-between text-slate-400">
          <span>Shipping</span>
          <span className="tabular-nums">
            {latestOrder.shippingFeeEgp === 0 ? 'Free' : formatEgp(latestOrder.shippingFeeEgp)}
          </span>
        </div>
        {latestOrder.discountEgp > 0 && (
          <div className="flex justify-between text-amber-300">
            <span>Discount</span>
            <span className="tabular-nums">-{formatEgp(latestOrder.discountEgp)}</span>
          </div>
        )}
        <div className="flex justify-between text-xs font-semibold text-slate-100">
          <span>COD Total</span>
          <span className="tabular-nums">{formatEgp(latestOrder.totalEgp)}</span>
        </div>
      </div>

      {latestOrder.checkoutUrl && isSafeHttpUrl(latestOrder.checkoutUrl) && (
        <a
          href={latestOrder.checkoutUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
        >
          <span>Open EasyOrders Draft</span>
          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
        </a>
      )}

      {recentEvents.length > 0 && (
        <div className="mt-2.5 border-t border-slate-800 pt-2">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Shipment Timeline
          </div>
          <ol className="space-y-1.5">
            {recentEvents.map((evt) => (
              <li key={evt.id} className="flex items-start justify-between gap-2 text-[10px]">
                <span dir="auto" className="min-w-0 text-slate-300">
                  {evt.description}
                </span>
                <span className="tabular-nums shrink-0 text-slate-400">
                  {formatShortDate(evt.occurredAt)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {orders.length > 1 && (
        <div className="mt-2.5 border-t border-slate-800 pt-2 text-[10px] text-slate-400">
          {orders.length - 1} earlier {orders.length - 1 === 1 ? 'order' : 'orders'} on file
        </div>
      )}
    </section>
  );
}
