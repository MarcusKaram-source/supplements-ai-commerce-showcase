export interface EasyOrdersLineItemInput {
  sku: string;
  quantity: number;
  discountPct?: number;
}

export interface CreateEasyOrdersDraftInput {
  customerId: string;
  easyOrdersIdOverride?: string;
  source: 'WHATSAPP_AI' | 'AUTO_REFILL' | 'EASYORDERS_WEB';
  items: EasyOrdersLineItemInput[];
  applyFreeShipping?: boolean;
  isRefillOrder?: boolean;
  customerCity?: string;
  customerAddress?: string;
}

export interface EasyOrdersDraftItemResult {
  orderItemId: string;
  productId: string;
  sku: string;
  nameEn: string;
  nameAr: string;
  quantity: number;
  unitPriceEgp: number;
  discountPct: number;
  lineTotalEgp: number;
  allocatedBatches: Array<{
    batchId: string;
    batchCode: string;
    quantityAllocated: number;
  }>;
}

export interface EasyOrdersDraftResult {
  orderId: string;
  easyOrdersId: string;
  checkoutUrl: string;
  subtotalEgp: number;
  discountEgp: number;
  shippingFeeEgp: number;
  totalEgp: number;
  adsConversionStatus: 'NOT_APPLICABLE' | 'PENDING_DELIVERY';
  items: EasyOrdersDraftItemResult[];
}

export interface IEasyOrdersAdapter {
  createOrderDraft(input: CreateEasyOrdersDraftInput): Promise<EasyOrdersDraftResult>;
}
