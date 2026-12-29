import { addDays, differenceInCalendarDays } from 'date-fns';
import { Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { InsufficientStockError, NotFoundError } from '../../utils/errors.js';

export type PrismaTransactionClient = Prisma.TransactionClient;

export interface SearchProductsOptions {
  goal?: string;
  avoidStimulants?: boolean;
  keyword?: string;
  now?: Date;
}

export interface InStockProductSummary {
  id: string;
  sku: string;
  nameEn: string;
  nameAr: string;
  category: string;
  goalTags: string[];
  containsCaffeine: boolean;
  servingsCount: number;
  dailyDosageServings: number;
  priceEgp: number;
  totalAvailableQty: number;
  earliestExpiryDate: string | null;
}

export interface FefoClearanceCandidate {
  id: string;
  batchCode: string;
  productId: string;
  sku: string;
  productNameEn: string;
  productNameAr: string;
  containsCaffeine: boolean;
  quantityAvailable: number;
  expiryDate: string;
  daysLeft: number;
  originalPriceEgp: number;
  clearanceDiscountPct: number;
  discountedPriceEgp: number;
}

export interface PricedItemInput {
  unitPriceEgp: number;
  quantity: number;
  discountPct?: number;
}

export interface PricedItemResult {
  unitPriceEgp: number;
  quantity: number;
  discountPct: number;
  discountAmountPerUnitEgp: number;
  finalUnitPriceEgp: number;
  lineTotalEgp: number;
  grossLineTotalEgp: number;
  lineDiscountEgp: number;
}

export interface DeterministicOrderTotals {
  items: PricedItemResult[];
  subtotalEgp: number;
  discountEgp: number;
  netSubtotalEgp: number;
  shippingFeeEgp: number;
  freeShippingApplied: boolean;
  totalEgp: number;
}

interface LockedBatchRow {
  id: string;
  batchCode: string;
  quantityAvailable: number;
  expiryDate: Date;
}

export interface AllocatedBatchDetail {
  batchId: string;
  batchCode: string;
  quantityAllocated: number;
}

export async function searchInStockProducts(
  options: SearchProductsOptions = {},
): Promise<InStockProductSummary[]> {
  const now = options.now ?? new Date();
  const minSellableDate = addDays(now, env.FEFO_MIN_SELLABLE_DAYS);

  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      ...(options.avoidStimulants ? { containsCaffeine: false } : {}),
      batches: {
        some: {
          quantityAvailable: { gt: 0 },
          expiryDate: { gt: minSellableDate },
        },
      },
    },
    include: {
      batches: {
        where: {
          quantityAvailable: { gt: 0 },
          expiryDate: { gt: minSellableDate },
        },
        orderBy: { expiryDate: 'asc' },
      },
    },
  });

  const normalizedGoal = options.goal?.trim().toLowerCase();
  const normalizedKeyword = options.keyword?.trim().toLowerCase();

  return products
    .filter((product) => {
      if (normalizedGoal && normalizedGoal.length > 0 && normalizedGoal !== 'all') {
        const hasGoalTag = product.goalTags.some((tag) =>
          tag.toLowerCase().includes(normalizedGoal),
        );
        const matchesCategory = product.category.toLowerCase().includes(normalizedGoal);
        if (!hasGoalTag && !matchesCategory) {
          return false;
        }
      }
      if (normalizedKeyword && normalizedKeyword.length > 0) {
        const haystack = [
          product.sku,
          product.nameEn,
          product.nameAr,
          product.category,
          ...product.goalTags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedKeyword)) {
          return false;
        }
      }
      return true;
    })
    .map((product) => {
      const totalAvailableQty = product.batches.reduce(
        (sum, batch) => sum + batch.quantityAvailable,
        0,
      );
      const earliestBatch = product.batches[0];
      return {
        id: product.id,
        sku: product.sku,
        nameEn: product.nameEn,
        nameAr: product.nameAr,
        category: product.category,
        goalTags: product.goalTags,
        containsCaffeine: product.containsCaffeine,
        servingsCount: product.servingsCount,
        dailyDosageServings: product.dailyDosageServings,
        priceEgp: Number(product.priceEgp),
        totalAvailableQty,
        earliestExpiryDate: earliestBatch ? earliestBatch.expiryDate.toISOString() : null,
      };
    });
}

export async function getProductDetails(
  sku: string,
  now: Date = new Date(),
): Promise<InStockProductSummary> {
  const minSellableDate = addDays(now, env.FEFO_MIN_SELLABLE_DAYS);
  const product = await prisma.product.findUnique({
    where: { sku: sku.trim().toUpperCase() },
    include: {
      batches: {
        where: {
          quantityAvailable: { gt: 0 },
          expiryDate: { gt: minSellableDate },
        },
        orderBy: { expiryDate: 'asc' },
      },
    },
  });

  if (!product) {
    throw new NotFoundError(`Product SKU "${sku}" not found`);
  }

  const totalAvailableQty = product.batches.reduce(
    (sum, batch) => sum + batch.quantityAvailable,
    0,
  );
  const earliestBatch = product.batches[0];

  return {
    id: product.id,
    sku: product.sku,
    nameEn: product.nameEn,
    nameAr: product.nameAr,
    category: product.category,
    goalTags: product.goalTags,
    containsCaffeine: product.containsCaffeine,
    servingsCount: product.servingsCount,
    dailyDosageServings: product.dailyDosageServings,
    priceEgp: Number(product.priceEgp),
    totalAvailableQty,
    earliestExpiryDate: earliestBatch ? earliestBatch.expiryDate.toISOString() : null,
  };
}

export async function getFefoClearanceCandidates(
  options: { avoidStimulants?: boolean; now?: Date } = {},
): Promise<FefoClearanceCandidate[]> {
  const now = options.now ?? new Date();
  const minSellableDate = addDays(now, env.FEFO_MIN_SELLABLE_DAYS);
  const maxClearanceDate = addDays(now, env.FEFO_CLEARANCE_WINDOW_DAYS);

  const batches = await prisma.inventoryBatch.findMany({
    where: {
      quantityAvailable: { gt: 0 },
      expiryDate: {
        gt: minSellableDate,
        lte: maxClearanceDate,
      },
      product: {
        isActive: true,
        ...(options.avoidStimulants ? { containsCaffeine: false } : {}),
      },
    },
    include: { product: true },
    orderBy: { expiryDate: 'asc' },
  });

  return batches.map((batch) => {
    const originalPriceEgp = Number(batch.product.priceEgp);
    const discountPct =
      batch.clearanceDiscountPct > 0
        ? batch.clearanceDiscountPct
        : env.FEFO_DEFAULT_DISCOUNT_PCT;
    const discountAmount = Math.round(originalPriceEgp * (discountPct / 100));
    const discountedPriceEgp = Math.max(0, originalPriceEgp - discountAmount);
    const daysLeft = Math.max(0, differenceInCalendarDays(batch.expiryDate, now));

    return {
      id: batch.id,
      batchCode: batch.batchCode,
      productId: batch.productId,
      sku: batch.product.sku,
      productNameEn: batch.product.nameEn,
      productNameAr: batch.product.nameAr,
      containsCaffeine: batch.product.containsCaffeine,
      quantityAvailable: batch.quantityAvailable,
      expiryDate: batch.expiryDate.toISOString(),
      daysLeft,
      originalPriceEgp,
      clearanceDiscountPct: discountPct,
      discountedPriceEgp,
    };
  });
}

export function calculateDeterministicOrderTotals(
  items: PricedItemInput[],
  options: {
    applyFreeShipping?: boolean;
    freeShippingThresholdEgp?: number;
    defaultShippingFeeEgp?: number;
  } = {},
): DeterministicOrderTotals {
  const freeShippingThresholdEgp =
    options.freeShippingThresholdEgp ?? env.FREE_SHIPPING_THRESHOLD_EGP;
  const defaultShippingFeeEgp =
    options.defaultShippingFeeEgp ?? env.DEFAULT_SHIPPING_FEE_EGP;

  const pricedItems: PricedItemResult[] = items.map((item) => {
    const safePct = Math.min(90, Math.max(0, item.discountPct ?? 0));
    const discountAmountPerUnitEgp = Math.round(item.unitPriceEgp * (safePct / 100));
    const finalUnitPriceEgp = Math.max(0, item.unitPriceEgp - discountAmountPerUnitEgp);
    const grossLineTotalEgp = item.unitPriceEgp * item.quantity;
    const lineDiscountEgp = discountAmountPerUnitEgp * item.quantity;
    const lineTotalEgp = finalUnitPriceEgp * item.quantity;

    return {
      unitPriceEgp: item.unitPriceEgp,
      quantity: item.quantity,
      discountPct: safePct,
      discountAmountPerUnitEgp,
      finalUnitPriceEgp,
      lineTotalEgp,
      grossLineTotalEgp,
      lineDiscountEgp,
    };
  });

  const subtotalEgp = pricedItems.reduce((sum, item) => sum + item.grossLineTotalEgp, 0);
  const discountEgp = pricedItems.reduce((sum, item) => sum + item.lineDiscountEgp, 0);
  const netSubtotalEgp = subtotalEgp - discountEgp;

  const freeShippingApplied =
    options.applyFreeShipping === true || netSubtotalEgp >= freeShippingThresholdEgp;
  const shippingFeeEgp = freeShippingApplied ? 0 : defaultShippingFeeEgp;
  const totalEgp = netSubtotalEgp + shippingFeeEgp;

  return {
    items: pricedItems,
    subtotalEgp,
    discountEgp,
    netSubtotalEgp,
    shippingFeeEgp,
    freeShippingApplied,
    totalEgp,
  };
}

export async function allocateFefoStock(
  tx: PrismaTransactionClient,
  params: {
    orderId: string;
    orderItemId: string;
    productId: string;
    sku: string;
    quantity: number;
    now?: Date;
  },
): Promise<AllocatedBatchDetail[]> {
  const now = params.now ?? new Date();
  const minSellableDate = addDays(now, env.FEFO_MIN_SELLABLE_DAYS);

  // Row-level lock inside transaction prevents concurrent overselling across FEFO batches.
  const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>`
    SELECT id, "batchCode", "quantityAvailable", "expiryDate"
    FROM "InventoryBatch"
    WHERE "productId" = ${params.productId}
      AND "quantityAvailable" > 0
      AND "expiryDate" > ${minSellableDate}
    ORDER BY "expiryDate" ASC
    FOR UPDATE
  `;

  const totalAvailable = lockedBatches.reduce((sum, row) => sum + row.quantityAvailable, 0);
  if (totalAvailable < params.quantity) {
    throw new InsufficientStockError(params.sku, params.quantity, totalAvailable);
  }

  let remaining = params.quantity;
  const allocations: AllocatedBatchDetail[] = [];

  for (const batch of lockedBatches) {
    if (remaining <= 0) {
      break;
    }
    const takeQty = Math.min(batch.quantityAvailable, remaining);
    if (takeQty <= 0) {
      continue;
    }

    await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: {
        quantityAvailable: { decrement: takeQty },
      },
    });

    await tx.orderItemBatch.create({
      data: {
        orderItemId: params.orderItemId,
        inventoryBatchId: batch.id,
        quantityAllocated: takeQty,
      },
    });

    await tx.inventoryMovement.create({
      data: {
        batchId: batch.id,
        orderId: params.orderId,
        deltaQty: -takeQty,
        reason: 'ALLOCATION',
      },
    });

    allocations.push({
      batchId: batch.id,
      batchCode: batch.batchCode,
      quantityAllocated: takeQty,
    });
    remaining -= takeQty;
  }

  return allocations;
}

export async function restockOrderInventory(
  orderId: string,
  reason: 'RESTOCK_CANCEL' | 'RESTOCK_RETURN',
  now: Date = new Date(),
): Promise<{ restockedQty: number; writeOffQty: number }> {
  const minSellableDate = addDays(now, env.FEFO_MIN_SELLABLE_DAYS);

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            batchAllocations: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundError(`Order "${orderId}" not found for restock`);
    }

    let restockedQty = 0;
    let writeOffQty = 0;

    for (const item of order.items) {
      for (const allocation of item.batchAllocations) {
        const lockedRows = await tx.$queryRaw<LockedBatchRow[]>`
          SELECT id, "batchCode", "quantityAvailable", "expiryDate"
          FROM "InventoryBatch"
          WHERE id = ${allocation.inventoryBatchId}
          FOR UPDATE
        `;
        const batch = lockedRows[0];
        if (!batch) {
          continue;
        }

        const isSellable = batch.expiryDate.getTime() > minSellableDate.getTime();
        if (reason === 'RESTOCK_RETURN' && !isSellable) {
          await tx.inventoryMovement.create({
            data: {
              batchId: batch.id,
              orderId: order.id,
              deltaQty: -allocation.quantityAllocated,
              reason: 'EXPIRED_WRITEOFF',
            },
          });
          writeOffQty += allocation.quantityAllocated;
          continue;
        }

        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: {
            quantityAvailable: { increment: allocation.quantityAllocated },
          },
        });

        await tx.inventoryMovement.create({
          data: {
            batchId: batch.id,
            orderId: order.id,
            deltaQty: allocation.quantityAllocated,
            reason,
          },
        });
        restockedQty += allocation.quantityAllocated;
      }
    }

    return { restockedQty, writeOffQty };
  });
}
