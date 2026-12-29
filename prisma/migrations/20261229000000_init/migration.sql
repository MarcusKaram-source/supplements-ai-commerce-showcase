-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "public"."CustomerTier" AS ENUM ('NEW', 'REPEAT', 'VIP');

-- CreateEnum
CREATE TYPE "public"."OrderStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'SHIPPED', 'DELIVERY_FAILED', 'RESCHEDULED', 'DELIVERED', 'CANCELLED', 'RETURNED');

-- CreateEnum
CREATE TYPE "public"."AdsConversionStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING_DELIVERY', 'QUEUED', 'SENT_CASH_COLLECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "public"."RefillStatus" AS ENUM ('PENDING', 'REMINDER_SENT', 'REORDERED', 'DISMISSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "public"."ShipmentStatus" AS ENUM ('CREATED', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED_UNREACHABLE', 'RESCHEDULED', 'DELIVERED_CASH_COLLECTED', 'RETURNED_TO_SENDER');

-- CreateEnum
CREATE TYPE "public"."GoogleAdsLogStatus" AS ENUM ('SENT', 'MOCK_SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "public"."InventoryMovementReason" AS ENUM ('ALLOCATION', 'RESTOCK_CANCEL', 'RESTOCK_RETURN', 'ADJUSTMENT', 'EXPIRED_WRITEOFF');

-- CreateTable
CREATE TABLE "public"."Customer" (
    "id" TEXT NOT NULL,
    "chatwootContactId" INTEGER,
    "chatwootConversationId" INTEGER,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "city" TEXT,
    "address" TEXT,
    "adSource" TEXT,
    "gclid" TEXT,
    "whatsappMarketingOptIn" BOOLEAN NOT NULL DEFAULT true,
    "tier" "public"."CustomerTier" NOT NULL DEFAULT 'NEW',
    "totalSpentEgp" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "lastProductName" TEXT,
    "nextRefillDueDate" TIMESTAMP(3),
    "isDemoShowcase" BOOLEAN NOT NULL DEFAULT false,
    "showcaseKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Product" (
    "id" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "easyOrdersProductId" TEXT,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "goalTags" TEXT[],
    "containsCaffeine" BOOLEAN NOT NULL DEFAULT false,
    "servingsCount" INTEGER NOT NULL,
    "dailyDosageServings" INTEGER NOT NULL DEFAULT 1,
    "priceEgp" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."InventoryBatch" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "batchCode" TEXT NOT NULL,
    "quantityInitial" INTEGER NOT NULL,
    "quantityAvailable" INTEGER NOT NULL,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "clearanceDiscountPct" INTEGER NOT NULL DEFAULT 0,
    "isFefoClearanceActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Order" (
    "id" TEXT NOT NULL,
    "easyOrdersId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" "public"."OrderStatus" NOT NULL DEFAULT 'CONFIRMED',
    "source" TEXT NOT NULL DEFAULT 'WHATSAPP_AI',
    "subtotalEgp" DECIMAL(10,2) NOT NULL,
    "discountEgp" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "shippingFeeEgp" DECIMAL(10,2) NOT NULL DEFAULT 60,
    "totalEgp" DECIMAL(10,2) NOT NULL,
    "checkoutUrl" TEXT,
    "adsConversionStatus" "public"."AdsConversionStatus" NOT NULL DEFAULT 'PENDING_DELIVERY',
    "isRefillOrder" BOOLEAN NOT NULL DEFAULT false,
    "wasCodRescued" BOOLEAN NOT NULL DEFAULT false,
    "deliveredAt" TIMESTAMP(3),
    "cashCollectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceEgp" DECIMAL(10,2) NOT NULL,
    "discountPct" INTEGER NOT NULL DEFAULT 0,
    "lineTotalEgp" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."OrderItemBatch" (
    "id" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "inventoryBatchId" TEXT NOT NULL,
    "quantityAllocated" INTEGER NOT NULL,

    CONSTRAINT "OrderItemBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."InventoryMovement" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "orderId" TEXT,
    "deltaQty" INTEGER NOT NULL,
    "reason" "public"."InventoryMovementReason" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Shipment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "carrier" TEXT NOT NULL DEFAULT 'J&T Express',
    "trackingNo" TEXT NOT NULL,
    "status" "public"."ShipmentStatus" NOT NULL DEFAULT 'CREATED',
    "failureReason" TEXT,
    "rescheduledWindow" TEXT,
    "rescueAttempts" INTEGER NOT NULL DEFAULT 0,
    "codAmountEgp" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ShipmentEvent" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "eventCode" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "rawPayload" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."RefillSchedule" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sourceOrderId" TEXT NOT NULL,
    "servingsCount" INTEGER NOT NULL,
    "shippingBufferDays" INTEGER NOT NULL DEFAULT 2,
    "deliveredAt" TIMESTAMP(3) NOT NULL,
    "expectedEmptyDate" TIMESTAMP(3) NOT NULL,
    "triggerDate" TIMESTAMP(3) NOT NULL,
    "status" "public"."RefillStatus" NOT NULL DEFAULT 'PENDING',
    "reminderSentAt" TIMESTAMP(3),
    "upsellBatchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RefillSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."GoogleAdsConversionLog" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "gclid" TEXT NOT NULL,
    "conversionName" TEXT NOT NULL DEFAULT 'COD_Cash_Collected',
    "valueEgp" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "status" "public"."GoogleAdsLogStatus" NOT NULL,
    "responsePayload" JSONB,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoogleAdsConversionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."BusinessKpiSnapshot" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "autoRefillRevenueEgp" DECIMAL(12,2) NOT NULL DEFAULT 18400,
    "jntReturnsRescuedCount" INTEGER NOT NULL DEFAULT 7,
    "googleAdsSyncedCount" INTEGER NOT NULL DEFAULT 24,
    "googleAdsSyncedRevenueEgp" DECIMAL(12,2) NOT NULL DEFAULT 41200,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessKpiSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProcessedWebhook" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessedWebhook_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_chatwootContactId_key" ON "public"."Customer"("chatwootContactId");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_chatwootConversationId_key" ON "public"."Customer"("chatwootConversationId");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_phone_key" ON "public"."Customer"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_showcaseKey_key" ON "public"."Customer"("showcaseKey");

-- CreateIndex
CREATE UNIQUE INDEX "Product_sku_key" ON "public"."Product"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "Product_easyOrdersProductId_key" ON "public"."Product"("easyOrdersProductId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryBatch_batchCode_key" ON "public"."InventoryBatch"("batchCode");

-- CreateIndex
CREATE INDEX "InventoryBatch_productId_expiryDate_idx" ON "public"."InventoryBatch"("productId", "expiryDate");

-- CreateIndex
CREATE UNIQUE INDEX "Order_easyOrdersId_key" ON "public"."Order"("easyOrdersId");

-- CreateIndex
CREATE INDEX "OrderItemBatch_inventoryBatchId_idx" ON "public"."OrderItemBatch"("inventoryBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItemBatch_orderItemId_inventoryBatchId_key" ON "public"."OrderItemBatch"("orderItemId", "inventoryBatchId");

-- CreateIndex
CREATE INDEX "InventoryMovement_batchId_createdAt_idx" ON "public"."InventoryMovement"("batchId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryMovement_orderId_idx" ON "public"."InventoryMovement"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_orderId_key" ON "public"."Shipment"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_trackingNo_key" ON "public"."Shipment"("trackingNo");

-- CreateIndex
CREATE INDEX "RefillSchedule_status_triggerDate_idx" ON "public"."RefillSchedule"("status", "triggerDate");

-- CreateIndex
CREATE UNIQUE INDEX "GoogleAdsConversionLog_orderId_key" ON "public"."GoogleAdsConversionLog"("orderId");

-- AddForeignKey
ALTER TABLE "public"."InventoryBatch" ADD CONSTRAINT "InventoryBatch_productId_fkey" FOREIGN KEY ("productId") REFERENCES "public"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Order" ADD CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "public"."Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "public"."Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrderItemBatch" ADD CONSTRAINT "OrderItemBatch_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "public"."OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrderItemBatch" ADD CONSTRAINT "OrderItemBatch_inventoryBatchId_fkey" FOREIGN KEY ("inventoryBatchId") REFERENCES "public"."InventoryBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."InventoryMovement" ADD CONSTRAINT "InventoryMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "public"."InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."InventoryMovement" ADD CONSTRAINT "InventoryMovement_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Shipment" ADD CONSTRAINT "Shipment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ShipmentEvent" ADD CONSTRAINT "ShipmentEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "public"."Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."RefillSchedule" ADD CONSTRAINT "RefillSchedule_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "public"."Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."RefillSchedule" ADD CONSTRAINT "RefillSchedule_productId_fkey" FOREIGN KEY ("productId") REFERENCES "public"."Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."RefillSchedule" ADD CONSTRAINT "RefillSchedule_sourceOrderId_fkey" FOREIGN KEY ("sourceOrderId") REFERENCES "public"."Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."RefillSchedule" ADD CONSTRAINT "RefillSchedule_upsellBatchId_fkey" FOREIGN KEY ("upsellBatchId") REFERENCES "public"."InventoryBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."GoogleAdsConversionLog" ADD CONSTRAINT "GoogleAdsConversionLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."GoogleAdsConversionLog" ADD CONSTRAINT "GoogleAdsConversionLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "public"."Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ensure stock can never go negative even under concurrent writes
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "inventory_batch_qty_non_negative" CHECK ("quantityAvailable" >= 0);
