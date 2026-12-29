import type { FastifyPluginAsync } from 'fastify';
import { differenceInCalendarDays } from 'date-fns';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { ensureGlobalKpiSnapshot } from '../domain/attribution/googleAds.service.js';
import { getFefoClearanceCandidates } from '../domain/inventory/fefo.service.js';
import { sseHub } from '../sse/hub.js';
import { ValidationError } from '../utils/errors.js';

const ContextQuerySchema = z.object({
  chatwootConversationId: z.coerce.number().int().positive().optional(),
  chatwootContactId: z.coerce.number().int().positive().optional(),
  conversationId: z.coerce.number().int().positive().optional(),
  contactId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const dashboardRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/dashboard/kpis', async () => {
    const [kpi, clearance] = await Promise.all([
      ensureGlobalKpiSnapshot(),
      getFefoClearanceCandidates(),
    ]);

    return {
      kpis: {
        autoRefillRevenueEgp: Number(kpi.autoRefillRevenueEgp),
        jntReturnsRescuedCount: kpi.jntReturnsRescuedCount,
        googleAdsSyncedCount: kpi.googleAdsSyncedCount,
        googleAdsSyncedRevenueEgp: Number(kpi.googleAdsSyncedRevenueEgp),
        updatedAt: kpi.updatedAt.toISOString(),
      },
      fefoClearanceBatches: clearance.map((batch) => ({
        id: batch.id,
        batchCode: batch.batchCode,
        productId: batch.productId,
        sku: batch.sku,
        productNameEn: batch.productNameEn,
        productNameAr: batch.productNameAr,
        quantityAvailable: batch.quantityAvailable,
        expiryDate: batch.expiryDate,
        daysLeft: batch.daysLeft,
        originalPriceEgp: batch.originalPriceEgp,
        clearanceDiscountPct: batch.clearanceDiscountPct,
        discountedPriceEgp: batch.discountedPriceEgp,
      })),
    };
  });

  app.get('/api/dashboard/context', async (request) => {
    const parsed = ContextQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new ValidationError('Invalid dashboard context query parameters', {
        issues: parsed.error.issues,
      });
    }

    const conversationId =
      parsed.data.chatwootConversationId ?? parsed.data.conversationId;
    const contactId = parsed.data.chatwootContactId ?? parsed.data.contactId;

    const fefoClearanceBatches = await getFefoClearanceCandidates();

    if (!conversationId && !contactId) {
      return {
        customer: null,
        refillRadar: null,
        orders: [],
        fefoClearanceBatches,
      };
    }

    const customer = await prisma.customer.findFirst({
      where: {
        ...(conversationId ? { chatwootConversationId: conversationId } : {}),
        ...(!conversationId && contactId ? { chatwootContactId: contactId } : {}),
      },
      include: {
        orders: {
          orderBy: { createdAt: 'desc' },
          take: parsed.data.limit,
          include: {
            items: {
              include: { product: true },
            },
            shipment: {
              include: {
                events: {
                  orderBy: { occurredAt: 'desc' },
                  take: 10,
                },
              },
            },
          },
        },
        refillSchedules: {
          where: {
            status: { in: ['PENDING', 'REMINDER_SENT'] },
          },
          include: { product: true },
          orderBy: { triggerDate: 'asc' },
          take: 1,
        },
      },
    });

    if (!customer) {
      return {
        customer: null,
        refillRadar: null,
        orders: [],
        fefoClearanceBatches,
      };
    }

    const now = new Date();
    const activeSchedule = customer.refillSchedules[0];
    const refillRadar = activeSchedule
      ? (() => {
          const totalDays = Math.max(
            1,
            Math.floor(
              activeSchedule.servingsCount /
                Math.max(1, activeSchedule.product.dailyDosageServings),
            ),
          );
          const rawElapsed = differenceInCalendarDays(now, activeSchedule.deliveredAt);
          const daysElapsed = Math.min(totalDays, Math.max(0, rawElapsed));
          const daysRemaining = Math.max(0, totalDays - daysElapsed);
          const isDueSoon = daysRemaining <= activeSchedule.shippingBufferDays;

          return {
            scheduleId: activeSchedule.id,
            productNameEn: activeSchedule.product.nameEn,
            productNameAr: activeSchedule.product.nameAr,
            status: activeSchedule.status,
            daysElapsed,
            totalDays,
            daysRemaining,
            shippingBufferDays: activeSchedule.shippingBufferDays,
            expectedEmptyDate: activeSchedule.expectedEmptyDate.toISOString(),
            triggerDate: activeSchedule.triggerDate.toISOString(),
            isDueSoon,
          };
        })()
      : null;

    return {
      customer: {
        id: customer.id,
        chatwootContactId: customer.chatwootContactId,
        chatwootConversationId: customer.chatwootConversationId,
        fullName: customer.fullName,
        phone: customer.phone,
        city: customer.city,
        address: customer.address,
        adSource: customer.adSource,
        gclid: customer.gclid,
        whatsappMarketingOptIn: customer.whatsappMarketingOptIn,
        tier: customer.tier,
        totalSpentEgp: Number(customer.totalSpentEgp),
        lastProductName: customer.lastProductName,
        nextRefillDueDate: customer.nextRefillDueDate
          ? customer.nextRefillDueDate.toISOString()
          : null,
      },
      refillRadar,
      orders: customer.orders.map((order) => ({
        id: order.id,
        easyOrdersId: order.easyOrdersId,
        status: order.status,
        source: order.source,
        subtotalEgp: Number(order.subtotalEgp),
        discountEgp: Number(order.discountEgp),
        shippingFeeEgp: Number(order.shippingFeeEgp),
        totalEgp: Number(order.totalEgp),
        checkoutUrl: order.checkoutUrl,
        adsConversionStatus: order.adsConversionStatus,
        isRefillOrder: order.isRefillOrder,
        wasCodRescued: order.wasCodRescued,
        deliveredAt: order.deliveredAt ? order.deliveredAt.toISOString() : null,
        cashCollectedAt: order.cashCollectedAt
          ? order.cashCollectedAt.toISOString()
          : null,
        createdAt: order.createdAt.toISOString(),
        items: order.items.map((item) => ({
          id: item.id,
          sku: item.product.sku,
          productNameEn: item.product.nameEn,
          productNameAr: item.product.nameAr,
          quantity: item.quantity,
          unitPriceEgp: Number(item.unitPriceEgp),
          discountPct: item.discountPct,
          lineTotalEgp: Number(item.lineTotalEgp),
        })),
        shipment: order.shipment
          ? {
              id: order.shipment.id,
              carrier: order.shipment.carrier,
              trackingNo: order.shipment.trackingNo,
              status: order.shipment.status,
              failureReason: order.shipment.failureReason,
              rescheduledWindow: order.shipment.rescheduledWindow,
              rescueAttempts: order.shipment.rescueAttempts,
              codAmountEgp: Number(order.shipment.codAmountEgp),
              events: order.shipment.events.map((evt) => ({
                id: evt.id,
                eventCode: evt.eventCode,
                description: evt.description,
                occurredAt: evt.occurredAt.toISOString(),
              })),
            }
          : null,
      })),
      fefoClearanceBatches,
    };
  });

  app.get('/api/dashboard/stream', async (request, reply) => {
    const requestOrigin = request.headers.origin;
    const allowedOrigin =
      typeof requestOrigin === 'string' && env.corsAllowedOrigins.includes(requestOrigin)
        ? requestOrigin
        : env.DASHBOARD_ORIGIN;

    reply.hijack();
    sseHub.addClient(reply, allowedOrigin);
  });
};
