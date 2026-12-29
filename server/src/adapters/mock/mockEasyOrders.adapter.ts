import crypto from 'node:crypto';
import { prisma } from '../../db/prisma.js';
import { NotFoundError } from '../../utils/errors.js';
import {
  allocateFefoStock,
  calculateDeterministicOrderTotals,
} from '../../domain/inventory/fefo.service.js';
import type {
  CreateEasyOrdersDraftInput,
  EasyOrdersDraftItemResult,
  EasyOrdersDraftResult,
  IEasyOrdersAdapter,
} from '../interfaces/easyOrders.interface.js';

export class MockEasyOrdersAdapter implements IEasyOrdersAdapter {
  async createOrderDraft(
    input: CreateEasyOrdersDraftInput,
  ): Promise<EasyOrdersDraftResult> {
    const customer = await prisma.customer.findUnique({
      where: { id: input.customerId },
    });
    if (!customer) {
      throw new NotFoundError(`Customer "${input.customerId}" not found`);
    }

    const skus = input.items.map((item) => item.sku.trim().toUpperCase());
    const products = await prisma.product.findMany({
      where: { sku: { in: skus }, isActive: true },
    });
    const productBySku = new Map(products.map((p) => [p.sku.toUpperCase(), p]));

    const missingSkus = skus.filter((sku) => !productBySku.has(sku));
    if (missingSkus.length > 0) {
      throw new NotFoundError(`Product SKU(s) not found: ${missingSkus.join(', ')}`);
    }

    const totals = calculateDeterministicOrderTotals(
      input.items.map((item) => {
        const product = productBySku.get(item.sku.trim().toUpperCase())!;
        return {
          unitPriceEgp: Number(product.priceEgp),
          quantity: item.quantity,
          discountPct: item.discountPct ?? 0,
        };
      }),
      { applyFreeShipping: input.applyFreeShipping },
    );

    const easyOrdersId =
      input.easyOrdersIdOverride ??
      `EO-${Math.floor(90000 + crypto.randomInt(1000, 9999))}`;
    const checkoutUrl = `https://demo.easy-orders.net/checkout/${easyOrdersId.toLowerCase()}`;
    const adsConversionStatus: 'NOT_APPLICABLE' | 'PENDING_DELIVERY' = customer.gclid
      ? 'PENDING_DELIVERY'
      : 'NOT_APPLICABLE';

    const result = await prisma.$transaction(async (tx) => {
      if (input.customerCity || input.customerAddress) {
        await tx.customer.update({
          where: { id: customer.id },
          data: {
            ...(input.customerCity ? { city: input.customerCity } : {}),
            ...(input.customerAddress ? { address: input.customerAddress } : {}),
          },
        });
      }

      const order = await tx.order.create({
        data: {
          easyOrdersId,
          customerId: customer.id,
          status: input.source === 'AUTO_REFILL' ? 'CONFIRMED' : 'DRAFT',
          source: input.source,
          subtotalEgp: totals.subtotalEgp,
          discountEgp: totals.discountEgp,
          shippingFeeEgp: totals.shippingFeeEgp,
          totalEgp: totals.totalEgp,
          checkoutUrl,
          adsConversionStatus,
          isRefillOrder: input.isRefillOrder ?? input.source === 'AUTO_REFILL',
        },
      });

      const itemResults: EasyOrdersDraftItemResult[] = [];

      for (let i = 0; i < input.items.length; i++) {
        const reqItem = input.items[i]!;
        const priced = totals.items[i]!;
        const product = productBySku.get(reqItem.sku.trim().toUpperCase())!;

        const orderItem = await tx.orderItem.create({
          data: {
            orderId: order.id,
            productId: product.id,
            quantity: reqItem.quantity,
            unitPriceEgp: priced.unitPriceEgp,
            discountPct: priced.discountPct,
            lineTotalEgp: priced.lineTotalEgp,
          },
        });

        const allocatedBatches = await allocateFefoStock(tx, {
          orderId: order.id,
          orderItemId: orderItem.id,
          productId: product.id,
          sku: product.sku,
          quantity: reqItem.quantity,
        });

        itemResults.push({
          orderItemId: orderItem.id,
          productId: product.id,
          sku: product.sku,
          nameEn: product.nameEn,
          nameAr: product.nameAr,
          quantity: reqItem.quantity,
          unitPriceEgp: priced.unitPriceEgp,
          discountPct: priced.discountPct,
          lineTotalEgp: priced.lineTotalEgp,
          allocatedBatches,
        });
      }

      return { order, itemResults };
    });

    return {
      orderId: result.order.id,
      easyOrdersId: result.order.easyOrdersId,
      checkoutUrl,
      subtotalEgp: totals.subtotalEgp,
      discountEgp: totals.discountEgp,
      shippingFeeEgp: totals.shippingFeeEgp,
      totalEgp: totals.totalEgp,
      adsConversionStatus,
      items: result.itemResults,
    };
  }
}
