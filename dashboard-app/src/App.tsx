import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, MessageSquare } from 'lucide-react';
import { FefoAlertCard } from './components/FefoAlertCard';
import { LiveKpiBar } from './components/LiveKpiBar';
import { OrderTrackingCard } from './components/OrderTrackingCard';
import { RefillRadarCard } from './components/RefillRadarCard';
import { useChatwootContext } from './hooks/useChatwootContext';
import { useLiveSse } from './hooks/useLiveSse';
import {
  type AdsConversionStatus,
  type BusinessKpiSnapshot,
  type CustomerTier,
  type DashboardContextResponse,
  type DashboardCustomer,
  type DashboardKpisResponse,
  type DashboardOrder,
  type DashboardOrderItem,
  type DashboardShipment,
  type DashboardShipmentEvent,
  type FefoClearanceBatch,
  type OrderStatus,
  type RefillRadar,
  type RefillStatus,
  type ShipmentStatus,
  getApiBaseUrl,
  isRecord,
  toNumber,
} from './types';

function parseTier(value: unknown): CustomerTier {
  if (value === 'VIP' || value === 'REPEAT' || value === 'NEW') return value;
  return 'NEW';
}

function parseOrderStatus(value: unknown): OrderStatus {
  switch (value) {
    case 'DRAFT':
    case 'CONFIRMED':
    case 'SHIPPED':
    case 'DELIVERY_FAILED':
    case 'RESCHEDULED':
    case 'DELIVERED':
    case 'CANCELLED':
    case 'RETURNED':
      return value;
    default:
      return 'CONFIRMED';
  }
}

function parseAdsStatus(value: unknown): AdsConversionStatus {
  switch (value) {
    case 'NOT_APPLICABLE':
    case 'PENDING_DELIVERY':
    case 'QUEUED':
    case 'SENT_CASH_COLLECTED':
    case 'FAILED':
      return value;
    default:
      return 'PENDING_DELIVERY';
  }
}

function parseShipmentStatus(value: unknown): ShipmentStatus {
  switch (value) {
    case 'CREATED':
    case 'OUT_FOR_DELIVERY':
    case 'DELIVERY_FAILED_UNREACHABLE':
    case 'RESCHEDULED':
    case 'DELIVERED_CASH_COLLECTED':
    case 'RETURNED_TO_SENDER':
      return value;
    default:
      return 'CREATED';
  }
}

function parseRefillStatus(value: unknown): RefillStatus {
  switch (value) {
    case 'PENDING':
    case 'REMINDER_SENT':
    case 'REORDERED':
    case 'DISMISSED':
    case 'EXPIRED':
      return value;
    default:
      return 'PENDING';
  }
}

function parseFefoBatches(raw: unknown): FefoClearanceBatch[] {
  if (!Array.isArray(raw)) return [];
  const batches: FefoClearanceBatch[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const expiryDate = typeof entry.expiryDate === 'string' ? entry.expiryDate : '';
    const computedDaysLeft = (() => {
      if (typeof entry.daysLeft === 'number') return Math.max(0, Math.floor(entry.daysLeft));
      if (typeof entry.daysUntilExpiry === 'number') {
        return Math.max(0, Math.floor(entry.daysUntilExpiry));
      }
      if (!expiryDate) return 0;
      const ms = new Date(expiryDate).getTime() - Date.now();
      return Math.max(0, Math.ceil(ms / 86_400_000));
    })();

    const originalPriceEgp = toNumber(entry.originalPriceEgp ?? entry.priceEgp);
    const clearanceDiscountPct = Math.trunc(toNumber(entry.clearanceDiscountPct));
    const discountedPriceEgp =
      entry.discountedPriceEgp !== undefined
        ? toNumber(entry.discountedPriceEgp)
        : Math.max(0, originalPriceEgp - Math.round(originalPriceEgp * (clearanceDiscountPct / 100)));

    batches.push({
      id: typeof entry.id === 'string' ? entry.id : String(entry.batchCode ?? ''),
      batchCode: typeof entry.batchCode === 'string' ? entry.batchCode : '',
      productId: typeof entry.productId === 'string' ? entry.productId : '',
      sku: typeof entry.sku === 'string' ? entry.sku : '',
      productNameEn: typeof entry.productNameEn === 'string' ? entry.productNameEn : 'Supplement',
      productNameAr: typeof entry.productNameAr === 'string' ? entry.productNameAr : '',
      quantityAvailable: Math.trunc(toNumber(entry.quantityAvailable)),
      expiryDate,
      daysLeft: computedDaysLeft,
      originalPriceEgp,
      clearanceDiscountPct,
      discountedPriceEgp,
    });
  }
  return batches;
}

function parseKpisResponse(raw: unknown): DashboardKpisResponse {
  const root = isRecord(raw) ? raw : {};
  const kpiSource = isRecord(root.kpis) ? root.kpis : root;
  const kpis: BusinessKpiSnapshot = {
    autoRefillRevenueEgp: toNumber(kpiSource.autoRefillRevenueEgp),
    jntReturnsRescuedCount: Math.trunc(toNumber(kpiSource.jntReturnsRescuedCount)),
    googleAdsSyncedCount: Math.trunc(toNumber(kpiSource.googleAdsSyncedCount)),
    googleAdsSyncedRevenueEgp: toNumber(kpiSource.googleAdsSyncedRevenueEgp),
    ...(typeof kpiSource.updatedAt === 'string' ? { updatedAt: kpiSource.updatedAt } : {}),
  };

  const fefoClearanceBatches = parseFefoBatches(
    root.fefoClearanceBatches ?? root.clearanceBatches
  );

  return { kpis, fefoClearanceBatches };
}

function parseCustomer(raw: unknown): DashboardCustomer | null {
  if (!isRecord(raw)) return null;
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    chatwootContactId:
      typeof raw.chatwootContactId === 'number' ? raw.chatwootContactId : null,
    chatwootConversationId:
      typeof raw.chatwootConversationId === 'number' ? raw.chatwootConversationId : null,
    fullName: typeof raw.fullName === 'string' ? raw.fullName : 'Unknown Customer',
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    city: typeof raw.city === 'string' ? raw.city : null,
    address: typeof raw.address === 'string' ? raw.address : null,
    adSource: typeof raw.adSource === 'string' ? raw.adSource : null,
    gclid: typeof raw.gclid === 'string' && raw.gclid.length > 0 ? raw.gclid : null,
    whatsappMarketingOptIn:
      typeof raw.whatsappMarketingOptIn === 'boolean' ? raw.whatsappMarketingOptIn : true,
    tier: parseTier(raw.tier),
    totalSpentEgp: toNumber(raw.totalSpentEgp),
    lastProductName: typeof raw.lastProductName === 'string' ? raw.lastProductName : null,
    nextRefillDueDate: typeof raw.nextRefillDueDate === 'string' ? raw.nextRefillDueDate : null,
  };
}

function parseRefillRadar(raw: unknown): RefillRadar | null {
  if (!isRecord(raw)) return null;
  const totalDays = Math.max(1, Math.trunc(toNumber(raw.totalDays, 60)));
  const daysElapsed = Math.max(0, Math.trunc(toNumber(raw.daysElapsed)));
  const daysRemaining =
    raw.daysRemaining !== undefined
      ? Math.trunc(toNumber(raw.daysRemaining))
      : Math.max(0, totalDays - daysElapsed);
  const shippingBufferDays = Math.max(1, Math.trunc(toNumber(raw.shippingBufferDays, 2)));

  return {
    scheduleId: typeof raw.scheduleId === 'string' ? raw.scheduleId : String(raw.id ?? ''),
    productNameEn:
      typeof raw.productNameEn === 'string' ? raw.productNameEn : 'Supplement Refill',
    productNameAr: typeof raw.productNameAr === 'string' ? raw.productNameAr : '',
    status: parseRefillStatus(raw.status),
    daysElapsed,
    totalDays,
    daysRemaining,
    shippingBufferDays,
    expectedEmptyDate: typeof raw.expectedEmptyDate === 'string' ? raw.expectedEmptyDate : '',
    triggerDate: typeof raw.triggerDate === 'string' ? raw.triggerDate : '',
    isDueSoon:
      typeof raw.isDueSoon === 'boolean' ? raw.isDueSoon : daysRemaining <= shippingBufferDays,
  };
}

function parseOrders(raw: unknown): DashboardOrder[] {
  if (!Array.isArray(raw)) return [];
  const orders: DashboardOrder[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;

    const items: DashboardOrderItem[] = Array.isArray(entry.items)
      ? entry.items.filter(isRecord).map((item, idx) => ({
          id: typeof item.id === 'string' ? item.id : `item-${idx}`,
          sku: typeof item.sku === 'string' ? item.sku : '',
          productNameEn:
            typeof item.productNameEn === 'string' ? item.productNameEn : 'Product',
          productNameAr: typeof item.productNameAr === 'string' ? item.productNameAr : '',
          quantity: Math.max(1, Math.trunc(toNumber(item.quantity, 1))),
          unitPriceEgp: toNumber(item.unitPriceEgp),
          discountPct: Math.trunc(toNumber(item.discountPct)),
          lineTotalEgp: toNumber(item.lineTotalEgp),
        }))
      : [];

    let shipment: DashboardShipment | null = null;
    if (isRecord(entry.shipment)) {
      const s = entry.shipment;
      const events: DashboardShipmentEvent[] = Array.isArray(s.events)
        ? s.events.filter(isRecord).map((evt, idx) => ({
            id: typeof evt.id === 'string' ? evt.id : `evt-${idx}`,
            eventCode: typeof evt.eventCode === 'string' ? evt.eventCode : '',
            description: typeof evt.description === 'string' ? evt.description : '',
            occurredAt: typeof evt.occurredAt === 'string' ? evt.occurredAt : '',
          }))
        : [];
      shipment = {
        id: typeof s.id === 'string' ? s.id : '',
        carrier: typeof s.carrier === 'string' ? s.carrier : 'J&T Express',
        trackingNo: typeof s.trackingNo === 'string' ? s.trackingNo : '',
        status: parseShipmentStatus(s.status),
        failureReason: typeof s.failureReason === 'string' ? s.failureReason : null,
        rescheduledWindow: typeof s.rescheduledWindow === 'string' ? s.rescheduledWindow : null,
        rescueAttempts: Math.trunc(toNumber(s.rescueAttempts)),
        codAmountEgp: toNumber(s.codAmountEgp),
        events,
      };
    }

    orders.push({
      id: typeof entry.id === 'string' ? entry.id : '',
      easyOrdersId: typeof entry.easyOrdersId === 'string' ? entry.easyOrdersId : '',
      status: parseOrderStatus(entry.status),
      source: typeof entry.source === 'string' ? entry.source : 'WHATSAPP_AI',
      subtotalEgp: toNumber(entry.subtotalEgp),
      discountEgp: toNumber(entry.discountEgp),
      shippingFeeEgp: toNumber(entry.shippingFeeEgp),
      totalEgp: toNumber(entry.totalEgp),
      checkoutUrl: typeof entry.checkoutUrl === 'string' ? entry.checkoutUrl : null,
      adsConversionStatus: parseAdsStatus(entry.adsConversionStatus),
      isRefillOrder: Boolean(entry.isRefillOrder),
      wasCodRescued: Boolean(entry.wasCodRescued),
      deliveredAt: typeof entry.deliveredAt === 'string' ? entry.deliveredAt : null,
      cashCollectedAt: typeof entry.cashCollectedAt === 'string' ? entry.cashCollectedAt : null,
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
      items,
      shipment,
    });
  }
  return orders;
}

function parseContextResponse(raw: unknown): DashboardContextResponse {
  const root = isRecord(raw) ? raw : {};
  return {
    customer: parseCustomer(root.customer),
    refillRadar: parseRefillRadar(root.refillRadar),
    orders: parseOrders(root.orders),
    ...(root.fefoClearanceBatches !== undefined
      ? { fefoClearanceBatches: parseFefoBatches(root.fefoClearanceBatches) }
      : {}),
  };
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && isRecord(body.error) && typeof body.error.message === 'string') {
      return body.error.message;
    }
  } catch {
    // Fallback to HTTP status text when response body is not JSON.
  }
  return `Request failed (${response.status}${response.statusText ? ` ${response.statusText}` : ''})`;
}

function SidebarSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading customer intelligence">
      <div className="animate-pulse rounded-lg border border-slate-800 bg-slate-900 p-3">
        <div className="h-4 w-36 rounded bg-slate-800" />
        <div className="mt-2 h-3 w-24 rounded bg-slate-800" />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="h-12 rounded bg-slate-800/80" />
          <div className="h-12 rounded bg-slate-800/80" />
        </div>
        <div className="mt-3 h-2 w-full rounded-full bg-slate-800" />
      </div>
      <div className="animate-pulse rounded-lg border border-slate-800 bg-slate-900 p-3">
        <div className="h-4 w-32 rounded bg-slate-800" />
        <div className="mt-2 h-6 w-48 rounded bg-slate-800/80" />
        <div className="mt-2 h-16 rounded bg-slate-800/70" />
      </div>
    </div>
  );
}

export default function App() {
  const apiBaseUrl = useMemo(() => getApiBaseUrl(), []);
  const chatwootContext = useChatwootContext();

  const [kpis, setKpis] = useState<BusinessKpiSnapshot | null>(null);
  const [fefoBatches, setFefoBatches] = useState<FefoClearanceBatch[]>([]);
  const [kpiError, setKpiError] = useState<string | null>(null);

  const [contextData, setContextData] = useState<DashboardContextResponse | null>(null);
  const [isLoadingContext, setIsLoadingContext] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const kpiAbortRef = useRef<AbortController | null>(null);
  const contextAbortRef = useRef<AbortController | null>(null);

  const fetchKpis = useCallback(async (): Promise<void> => {
    kpiAbortRef.current?.abort();
    const controller = new AbortController();
    kpiAbortRef.current = controller;

    try {
      const response = await fetch(`${apiBaseUrl}/api/dashboard/kpis`, {
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(await extractErrorMessage(response));
      }
      const data = parseKpisResponse(await response.json());
      setKpis(data.kpis);
      setFefoBatches(data.fefoClearanceBatches);
      setKpiError(null);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setKpiError(error instanceof Error ? error.message : 'Unable to reach automation server');
    }
  }, [apiBaseUrl]);

  const fetchContext = useCallback(async (): Promise<void> => {
    const { conversationId, contactId } = chatwootContext;
    if (conversationId === null && contactId === null) {
      setContextData(null);
      setContextError(null);
      setIsLoadingContext(false);
      return;
    }

    contextAbortRef.current?.abort();
    const controller = new AbortController();
    contextAbortRef.current = controller;

    const params = new URLSearchParams();
    if (conversationId !== null) params.set('chatwootConversationId', String(conversationId));
    if (contactId !== null) params.set('chatwootContactId', String(contactId));

    setIsLoadingContext(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/dashboard/context?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(await extractErrorMessage(response));
      }
      const parsed = parseContextResponse(await response.json());
      setContextData(parsed);
      if (parsed.fefoClearanceBatches && parsed.fefoClearanceBatches.length > 0) {
        setFefoBatches(parsed.fefoClearanceBatches);
      }
      setContextError(null);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setContextError(error instanceof Error ? error.message : 'Failed to load customer context');
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingContext(false);
      }
    }
  }, [apiBaseUrl, chatwootContext]);

  const handleRefreshAll = useCallback((): void => {
    setIsRefreshing(true);
    void Promise.all([fetchKpis(), fetchContext()]).finally(() => {
      setIsRefreshing(false);
    });
  }, [fetchKpis, fetchContext]);

  useEffect(() => {
    void fetchKpis();
    return () => {
      kpiAbortRef.current?.abort();
    };
  }, [fetchKpis]);

  useEffect(() => {
    void fetchContext();
    return () => {
      contextAbortRef.current?.abort();
    };
  }, [fetchContext]);

  const sseState = useLiveSse(apiBaseUrl, {
    onKpiUpdated: (event) => {
      setKpis({
        autoRefillRevenueEgp: event.autoRefillRevenueEgp,
        jntReturnsRescuedCount: event.jntReturnsRescuedCount,
        googleAdsSyncedCount: event.googleAdsSyncedCount,
        googleAdsSyncedRevenueEgp: event.googleAdsSyncedRevenueEgp,
        updatedAt: new Date().toISOString(),
      });
      setKpiError(null);
      if (event.highlightType === 'reset') {
        void fetchKpis();
        void fetchContext();
      }
    },
    onCustomerUpdated: (event) => {
      if (
        event.chatwootConversationId === null ||
        chatwootContext.conversationId === null ||
        event.chatwootConversationId === chatwootContext.conversationId
      ) {
        void fetchContext();
      }
    },
    onAdsConversionFlashed: () => {
      void fetchKpis();
      void fetchContext();
    },
  });

  const hasSelectedContext =
    chatwootContext.conversationId !== null || chatwootContext.contactId !== null;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[420px] flex-col bg-slate-950 text-slate-100">
      <LiveKpiBar
        kpis={kpis}
        connectionState={sseState.connectionState}
        flashBanner={sseState.flashBanner}
        roasPulseActive={sseState.roasPulseActive}
        kpiHighlight={sseState.kpiHighlight}
        isRefreshing={isRefreshing}
        onRefresh={handleRefreshAll}
        onDismissFlash={sseState.dismissFlash}
      />

      <main className="flex-1 space-y-3 px-3 py-3">
        {kpiError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-200"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
              <span className="min-w-0 break-words">KPI API offline: {kpiError}</span>
            </div>
            <button
              type="button"
              onClick={handleRefreshAll}
              className="shrink-0 rounded border border-rose-500/40 bg-rose-950 px-2 py-0.5 text-[10px] font-medium text-rose-200 hover:bg-rose-900/60"
            >
              Retry
            </button>
          </div>
        )}

        {!hasSelectedContext && (
          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4 text-center">
            <div className="mx-auto mb-2 inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-800 bg-slate-950 text-slate-400">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-xs font-semibold text-slate-200">
              Waiting for Chatwoot conversation
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Open a conversation inside Chatwoot to load Refill Radar, J&amp;T status, and Real
              ROAS attribution. For standalone testing, add{' '}
              <code className="rounded bg-slate-950 px-1 py-0.5 font-mono text-[10px] text-slate-300">
                ?conversationId=1
              </code>{' '}
              to the URL.
            </p>
          </section>
        )}

        {hasSelectedContext && isLoadingContext && !contextData && <SidebarSkeleton />}

        {hasSelectedContext && contextError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-200"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
              <span className="min-w-0 break-words">{contextError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                void fetchContext();
              }}
              className="shrink-0 rounded border border-rose-500/40 bg-rose-950 px-2 py-0.5 text-[10px] font-medium text-rose-200 hover:bg-rose-900/60"
            >
              Retry
            </button>
          </div>
        )}

        {hasSelectedContext && !isLoadingContext && !contextError && contextData && !contextData.customer && (
          <section className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-center">
            <h2 className="text-xs font-semibold text-slate-200">No CRM profile linked</h2>
            <p className="mt-1 text-[11px] text-slate-400">
              Conversation #{chatwootContext.conversationId ?? chatwootContext.contactId} is not yet
              mapped to an EasyOrders customer record.
            </p>
          </section>
        )}

        {contextData?.customer && (
          <>
            <RefillRadarCard
              customer={contextData.customer}
              refillRadar={contextData.refillRadar}
            />
            <OrderTrackingCard orders={contextData.orders} />
          </>
        )}

        <FefoAlertCard batches={fefoBatches} />
      </main>

      <footer className="flex items-center justify-between gap-2 border-t border-slate-900 px-3 py-2 text-[10px] text-slate-400">
        <span>
          Source:{' '}
          {chatwootContext.source === 'postMessage'
            ? 'Chatwoot Frame'
            : chatwootContext.source === 'query'
              ? 'URL Fallback'
              : 'Standalone'}
        </span>
        {chatwootContext.conversationId !== null && (
          <span className="tabular-nums font-mono">Conv #{chatwootContext.conversationId}</span>
        )}
      </footer>
    </div>
  );
}
