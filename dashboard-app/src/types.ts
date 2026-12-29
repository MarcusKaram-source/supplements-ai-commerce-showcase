export type CustomerTier = 'NEW' | 'REPEAT' | 'VIP';

export type OrderStatus =
  | 'DRAFT'
  | 'CONFIRMED'
  | 'SHIPPED'
  | 'DELIVERY_FAILED'
  | 'RESCHEDULED'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'RETURNED';

export type AdsConversionStatus =
  | 'NOT_APPLICABLE'
  | 'PENDING_DELIVERY'
  | 'QUEUED'
  | 'SENT_CASH_COLLECTED'
  | 'FAILED';

export type ShipmentStatus =
  | 'CREATED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERY_FAILED_UNREACHABLE'
  | 'RESCHEDULED'
  | 'DELIVERED_CASH_COLLECTED'
  | 'RETURNED_TO_SENDER';

export type RefillStatus = 'PENDING' | 'REMINDER_SENT' | 'REORDERED' | 'DISMISSED' | 'EXPIRED';

export type SseConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface BusinessKpiSnapshot {
  autoRefillRevenueEgp: number;
  jntReturnsRescuedCount: number;
  googleAdsSyncedCount: number;
  googleAdsSyncedRevenueEgp: number;
  updatedAt?: string;
}

export interface FefoClearanceBatch {
  id: string;
  batchCode: string;
  productId: string;
  sku: string;
  productNameEn: string;
  productNameAr: string;
  quantityAvailable: number;
  expiryDate: string;
  daysLeft: number;
  originalPriceEgp: number;
  clearanceDiscountPct: number;
  discountedPriceEgp: number;
}

export interface DashboardKpisResponse {
  kpis: BusinessKpiSnapshot;
  fefoClearanceBatches: FefoClearanceBatch[];
}

export interface DashboardCustomer {
  id: string;
  chatwootContactId: number | null;
  chatwootConversationId: number | null;
  fullName: string;
  phone: string;
  city: string | null;
  address: string | null;
  adSource: string | null;
  gclid: string | null;
  whatsappMarketingOptIn: boolean;
  tier: CustomerTier;
  totalSpentEgp: number;
  lastProductName: string | null;
  nextRefillDueDate: string | null;
}

export interface RefillRadar {
  scheduleId: string;
  productNameEn: string;
  productNameAr: string;
  status: RefillStatus;
  daysElapsed: number;
  totalDays: number;
  daysRemaining: number;
  shippingBufferDays: number;
  expectedEmptyDate: string;
  triggerDate: string;
  isDueSoon: boolean;
}

export interface DashboardOrderItem {
  id: string;
  sku: string;
  productNameEn: string;
  productNameAr: string;
  quantity: number;
  unitPriceEgp: number;
  discountPct: number;
  lineTotalEgp: number;
}

export interface DashboardShipmentEvent {
  id: string;
  eventCode: string;
  description: string;
  occurredAt: string;
}

export interface DashboardShipment {
  id: string;
  carrier: string;
  trackingNo: string;
  status: ShipmentStatus;
  failureReason: string | null;
  rescheduledWindow: string | null;
  rescueAttempts: number;
  codAmountEgp: number;
  events: DashboardShipmentEvent[];
}

export interface DashboardOrder {
  id: string;
  easyOrdersId: string;
  status: OrderStatus;
  source: string;
  subtotalEgp: number;
  discountEgp: number;
  shippingFeeEgp: number;
  totalEgp: number;
  checkoutUrl: string | null;
  adsConversionStatus: AdsConversionStatus;
  isRefillOrder: boolean;
  wasCodRescued: boolean;
  deliveredAt: string | null;
  cashCollectedAt: string | null;
  createdAt: string;
  items: DashboardOrderItem[];
  shipment: DashboardShipment | null;
}

export interface DashboardContextResponse {
  customer: DashboardCustomer | null;
  refillRadar: RefillRadar | null;
  orders: DashboardOrder[];
  fefoClearanceBatches?: FefoClearanceBatch[];
}

export interface KpiUpdatedEvent {
  autoRefillRevenueEgp: number;
  jntReturnsRescuedCount: number;
  googleAdsSyncedCount: number;
  googleAdsSyncedRevenueEgp: number;
  deltaRevenue?: number;
  highlightType?: 'refill' | 'rescue' | 'ads' | 'reset';
}

export interface CustomerUpdatedEvent {
  chatwootConversationId: number | null;
  reason: string;
}

export interface AdsConversionFlashedEvent {
  orderId: string;
  valueEgp: number;
  gclid: string;
  message: string;
}

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

export interface ChatwootContactSummary {
  id?: number;
  name?: string;
  phoneNumber?: string;
}

export interface ChatwootConversationSummary {
  id?: number;
  status?: string;
  labels?: string[];
}

export interface ChatwootAgentSummary {
  id?: number;
  name?: string;
}

export interface ChatwootAppContext {
  source: 'postMessage' | 'query' | 'none';
  conversationId: number | null;
  contactId: number | null;
  contact: ChatwootContactSummary | null;
  conversation: ChatwootConversationSummary | null;
  currentAgent: ChatwootAgentSummary | null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function toOptionalPositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

export function formatEgp(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} EGP`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  });
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  const base = typeof configured === 'string' && configured.trim().length > 0
    ? configured.trim()
    : 'http://localhost:4000';
  return base.replace(/\/+$/, '');
}
