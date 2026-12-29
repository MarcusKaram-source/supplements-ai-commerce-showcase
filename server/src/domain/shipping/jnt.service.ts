import { Prisma, type ShipmentStatus } from '@prisma/client';
import { z } from 'zod';
import type { IChatwootAdapter } from '../../adapters/interfaces/chatwoot.interface.js';
import type { IGoogleAdsAdapter } from '../../adapters/interfaces/googleAds.interface.js';
import { prisma } from '../../db/prisma.js';
import { sseHub } from '../../sse/hub.js';
import { NotFoundError } from '../../utils/errors.js';
import { recordCashCollectedConversion } from '../attribution/googleAds.service.js';
import { restockOrderInventory } from '../inventory/fefo.service.js';
import { computeRefillSchedule } from '../retention/refill.service.js';

export const JntWebhookPayloadSchema = z.object({
  event_id: z.string().min(1),
  tracking_no: z.string().min(1),
  order_id: z.string().min(1).optional(),
  status: z.enum([
    'CREATED',
    'OUT_FOR_DELIVERY',
    'DELIVERY_FAILED_UNREACHABLE',
    'RESCHEDULED',
    'DELIVERED_CASH_COLLECTED',
    'RETURNED_TO_SENDER',
  ]),
  reason: z.string().optional(),
  rescheduled_window: z.string().optional(),
  cod_collected: z.boolean().optional().default(false),
  timestamp: z.string().optional(),
});

export type JntWebhookPayload = z.infer<typeof JntWebhookPayloadSchema>;

export interface ProcessJntWebhookDeps {
  chatwoot: IChatwootAdapter;
  googleAds: IGoogleAdsAdapter;
}

export interface ProcessJntWebhookResult {
  deduplicated: boolean;
  trackingNo: string;
  orderId: string;
  easyOrdersId: string;
  status: ShipmentStatus;
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

export async function processJntWebhook(
  payload: JntWebhookPayload,
  deps: ProcessJntWebhookDeps,
): Promise<ProcessJntWebhookResult> {
  const existingDedupe = await prisma.processedWebhook.findUnique({
    where: { id: payload.event_id },
  });

  const shipment = await prisma.shipment.findUnique({
    where: { trackingNo: payload.tracking_no },
    include: {
      order: {
        include: {
          customer: true,
          items: {
            include: { product: true },
          },
        },
      },
    },
  });

  if (!shipment) {
    throw new NotFoundError(`Shipment with tracking "${payload.tracking_no}" not found`);
  }

  if (existingDedupe) {
    return {
      deduplicated: true,
      trackingNo: shipment.trackingNo,
      orderId: shipment.orderId,
      easyOrdersId: shipment.order.easyOrdersId,
      status: shipment.status,
    };
  }

  try {
    await prisma.processedWebhook.create({
      data: {
        id: payload.event_id,
        source: 'jnt',
      },
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        deduplicated: true,
        trackingNo: shipment.trackingNo,
        orderId: shipment.orderId,
        easyOrdersId: shipment.order.easyOrdersId,
        status: shipment.status,
      };
    }
    throw err;
  }

  const eventTime = payload.timestamp ? new Date(payload.timestamp) : new Date();
  const safeEventTime = Number.isNaN(eventTime.getTime()) ? new Date() : eventTime;
  const previousStatus = shipment.status;
  const conversationId = shipment.order.customer.chatwootConversationId;

  await prisma.shipmentEvent.create({
    data: {
      shipmentId: shipment.id,
      eventCode: payload.status,
      description:
        payload.reason ??
        payload.rescheduled_window ??
        `J&T status updated to ${payload.status}`,
      rawPayload: payload as Prisma.InputJsonValue,
      occurredAt: safeEventTime,
    },
  });

  if (payload.status === 'DELIVERY_FAILED_UNREACHABLE') {
    await prisma.$transaction([
      prisma.shipment.update({
        where: { id: shipment.id },
        data: {
          status: 'DELIVERY_FAILED_UNREACHABLE',
          failureReason:
            payload.reason ?? 'Customer did not answer phone (2 attempts)',
        },
      }),
      prisma.order.update({
        where: { id: shipment.orderId },
        data: { status: 'DELIVERY_FAILED' },
      }),
    ]);

    if (conversationId) {
      await deps.chatwoot.toggleStatus(conversationId, 'open');
      await deps.chatwoot.updateLabels(conversationId, {
        add: ['rescue-needed'],
        remove: ['saved-return'],
      });
      await deps.chatwoot.updateConversationAttributes(conversationId, {
        easyorders_id: shipment.order.easyOrdersId,
        jnt_tracking_no: shipment.trackingNo,
        shipping_status: 'DELIVERY_FAILED_UNREACHABLE',
      });
      await deps.chatwoot.sendPrivateNote(
        conversationId,
        `[J&T Webhook] DELIVERY_FAILED_UNREACHABLE\nOrder: ${shipment.order.easyOrdersId}\nTracking: ${shipment.trackingNo}\nReason: ${payload.reason ?? 'Customer did not answer phone (2 attempts)'}`,
      );
      await deps.chatwoot.sendMessage({
        conversationId,
        content: [
          `يا كابتن ${shipment.order.customer.fullName.replace(/^كابتن\s*/, '')}، مندوب J&T حاول يتواصل معاك لتسليم أوردر ${shipment.order.easyOrdersId} وماعرفش يوصلك.`,
          `تحب نعيد جدولة التسليم لبكرة ولا تعدل العنوان أو معاد الاستلام؟`,
        ].join('\n'),
        messageType: 'outgoing',
        privateNote: false,
      });
      sseHub.emit('customer_updated', {
        chatwootConversationId: conversationId,
        reason: 'jnt_delivery_failed',
      });
    }
  } else if (payload.status === 'RESCHEDULED') {
    const windowText = payload.rescheduled_window ?? 'Tomorrow after 5:00 PM';
    const shouldIncrementRescue =
      !shipment.order.wasCodRescued &&
      (previousStatus === 'DELIVERY_FAILED_UNREACHABLE' ||
        shipment.order.status === 'DELIVERY_FAILED');

    const updatedKpi = await prisma.$transaction(async (tx) => {
      await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: 'RESCHEDULED',
          rescheduledWindow: windowText,
          rescueAttempts: { increment: 1 },
        },
      });
      await tx.order.update({
        where: { id: shipment.orderId },
        data: {
          status: 'RESCHEDULED',
          wasCodRescued: true,
        },
      });

      if (shouldIncrementRescue) {
        return tx.businessKpiSnapshot.upsert({
          where: { id: 'global' },
          create: {
            id: 'global',
            autoRefillRevenueEgp: 18400,
            jntReturnsRescuedCount: 8,
            googleAdsSyncedCount: 24,
            googleAdsSyncedRevenueEgp: 41200,
          },
          update: {
            jntReturnsRescuedCount: { increment: 1 },
          },
        });
      }
      return null;
    });

    if (conversationId) {
      await deps.chatwoot.updateLabels(conversationId, {
        remove: ['rescue-needed'],
        add: ['saved-return'],
      });
      await deps.chatwoot.updateConversationAttributes(conversationId, {
        shipping_status: 'RESCHEDULED',
      });
      await deps.chatwoot.sendPrivateNote(
        conversationId,
        `[J&T COD Rescue Confirmed]\nOrder: ${shipment.order.easyOrdersId}\nTracking: ${shipment.trackingNo}\nNew Window: ${windowText}`,
      );
      sseHub.emit('customer_updated', {
        chatwootConversationId: conversationId,
        reason: 'jnt_rescheduled',
      });
    }

    if (updatedKpi) {
      sseHub.emit('kpi_updated', {
        autoRefillRevenueEgp: Number(updatedKpi.autoRefillRevenueEgp),
        jntReturnsRescuedCount: updatedKpi.jntReturnsRescuedCount,
        googleAdsSyncedCount: updatedKpi.googleAdsSyncedCount,
        googleAdsSyncedRevenueEgp: Number(updatedKpi.googleAdsSyncedRevenueEgp),
        highlightType: 'rescue',
      });
    }
  } else if (payload.status === 'DELIVERED_CASH_COLLECTED') {
    const orderTotalEgp = Number(shipment.order.totalEgp);
    const primaryItem = shipment.order.items[0];
    const shouldIncrementRefillRevenue =
      shipment.order.isRefillOrder && previousStatus !== 'DELIVERED_CASH_COLLECTED';

    const refillUpdatedKpi = await prisma.$transaction(async (tx) => {
      await tx.shipment.update({
        where: { id: shipment.id },
        data: { status: 'DELIVERED_CASH_COLLECTED' },
      });
      await tx.order.update({
        where: { id: shipment.orderId },
        data: {
          status: 'DELIVERED',
          deliveredAt: safeEventTime,
          cashCollectedAt: safeEventTime,
        },
      });
      await tx.customer.update({
        where: { id: shipment.order.customerId },
        data: {
          totalSpentEgp: { increment: orderTotalEgp },
          ...(primaryItem ? { lastProductName: primaryItem.product.nameEn } : {}),
        },
      });

      if (shouldIncrementRefillRevenue) {
        return tx.businessKpiSnapshot.upsert({
          where: { id: 'global' },
          create: {
            id: 'global',
            autoRefillRevenueEgp: 18400 + orderTotalEgp,
            jntReturnsRescuedCount: 7,
            googleAdsSyncedCount: 24,
            googleAdsSyncedRevenueEgp: 41200,
          },
          update: {
            autoRefillRevenueEgp: { increment: orderTotalEgp },
          },
        });
      }
      return null;
    });

    if (refillUpdatedKpi) {
      sseHub.emit('kpi_updated', {
        autoRefillRevenueEgp: Number(refillUpdatedKpi.autoRefillRevenueEgp),
        jntReturnsRescuedCount: refillUpdatedKpi.jntReturnsRescuedCount,
        googleAdsSyncedCount: refillUpdatedKpi.googleAdsSyncedCount,
        googleAdsSyncedRevenueEgp: Number(refillUpdatedKpi.googleAdsSyncedRevenueEgp),
        deltaRevenue: orderTotalEgp,
        highlightType: 'refill',
      });
    }

    if (primaryItem) {
      const scheduleCalc = computeRefillSchedule({
        servingsCount: primaryItem.product.servingsCount,
        dailyDosageServings: primaryItem.product.dailyDosageServings,
        city: shipment.order.customer.city,
        deliveredAt: safeEventTime,
      });

      const existingSchedule = await prisma.refillSchedule.findFirst({
        where: {
          sourceOrderId: shipment.orderId,
          productId: primaryItem.productId,
        },
      });

      if (!existingSchedule) {
        await prisma.refillSchedule.create({
          data: {
            customerId: shipment.order.customerId,
            productId: primaryItem.productId,
            sourceOrderId: shipment.orderId,
            servingsCount: primaryItem.product.servingsCount,
            shippingBufferDays: scheduleCalc.shippingBufferDays,
            deliveredAt: safeEventTime,
            expectedEmptyDate: scheduleCalc.expectedEmptyDate,
            triggerDate: scheduleCalc.triggerDate,
            status: 'PENDING',
          },
        });
      }

      await prisma.customer.update({
        where: { id: shipment.order.customerId },
        data: { nextRefillDueDate: scheduleCalc.expectedEmptyDate },
      });
    }

    if (conversationId) {
      await deps.chatwoot.updateLabels(conversationId, {
        add: ['jnt-delivered'],
        remove: ['rescue-needed'],
      });
      await deps.chatwoot.updateConversationAttributes(conversationId, {
        shipping_status: 'DELIVERED_CASH_COLLECTED',
      });
      await deps.chatwoot.sendPrivateNote(
        conversationId,
        `[J&T Delivered - COD Collected]\nOrder: ${shipment.order.easyOrdersId}\nTracking: ${shipment.trackingNo}\nAmount Collected: ${orderTotalEgp.toLocaleString('en-US')} EGP`,
      );
    }

    await recordCashCollectedConversion(
      shipment.orderId,
      deps.googleAds,
      deps.chatwoot,
      safeEventTime,
    );

    if (conversationId) {
      sseHub.emit('customer_updated', {
        chatwootConversationId: conversationId,
        reason: 'jnt_delivered_cash_collected',
      });
    }
  } else if (payload.status === 'RETURNED_TO_SENDER') {
    await prisma.$transaction([
      prisma.shipment.update({
        where: { id: shipment.id },
        data: {
          status: 'RETURNED_TO_SENDER',
          failureReason: payload.reason ?? 'Returned to sender',
        },
      }),
      prisma.order.update({
        where: { id: shipment.orderId },
        data: { status: 'RETURNED' },
      }),
    ]);

    const restockResult = await restockOrderInventory(
      shipment.orderId,
      'RESTOCK_RETURN',
      safeEventTime,
    );

    if (conversationId) {
      await deps.chatwoot.updateConversationAttributes(conversationId, {
        shipping_status: 'RETURNED_TO_SENDER',
      });
      await deps.chatwoot.sendPrivateNote(
        conversationId,
        `[J&T Returned to Sender]\nOrder: ${shipment.order.easyOrdersId}\nRestocked Qty: ${restockResult.restockedQty} | Expired Write-off: ${restockResult.writeOffQty}`,
      );
      sseHub.emit('customer_updated', {
        chatwootConversationId: conversationId,
        reason: 'jnt_returned_to_sender',
      });
    }
  } else {
    await prisma.shipment.update({
      where: { id: shipment.id },
      data: { status: payload.status },
    });
    if (conversationId) {
      await deps.chatwoot.updateConversationAttributes(conversationId, {
        shipping_status: payload.status,
      });
    }
  }

  return {
    deduplicated: false,
    trackingNo: shipment.trackingNo,
    orderId: shipment.orderId,
    easyOrdersId: shipment.order.easyOrdersId,
    status: payload.status,
  };
}
