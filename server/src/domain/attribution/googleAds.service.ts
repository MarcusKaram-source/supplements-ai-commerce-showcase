import type { IChatwootAdapter } from '../../adapters/interfaces/chatwoot.interface.js';
import type { IGoogleAdsAdapter } from '../../adapters/interfaces/googleAds.interface.js';
import { prisma } from '../../db/prisma.js';
import { sseHub } from '../../sse/hub.js';
import { NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export interface RealRoasEvaluationResult {
  uploaded: boolean;
  adsConversionStatus: 'NOT_APPLICABLE' | 'PENDING_DELIVERY' | 'SENT_CASH_COLLECTED' | 'FAILED';
  logId?: string;
}

export async function ensureGlobalKpiSnapshot() {
  return prisma.businessKpiSnapshot.upsert({
    where: { id: 'global' },
    create: {
      id: 'global',
      autoRefillRevenueEgp: 18400,
      jntReturnsRescuedCount: 7,
      googleAdsSyncedCount: 24,
      googleAdsSyncedRevenueEgp: 41200,
    },
    update: {},
  });
}

export async function recordCashCollectedConversion(
  orderId: string,
  googleAdsAdapter: IGoogleAdsAdapter,
  chatwoot?: IChatwootAdapter,
  conversionTime: Date = new Date(),
): Promise<RealRoasEvaluationResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: true,
      adsConversionLog: true,
    },
  });

  if (!order) {
    throw new NotFoundError(`Order "${orderId}" not found for Google Ads attribution`);
  }

  // Real ROAS guard: NEVER fire conversion unless COD cash was actually collected on delivery.
  if (order.status !== 'DELIVERED' || !order.cashCollectedAt) {
    logger.info(
      { orderId, status: order.status },
      'Blocked Google Ads conversion: order is not DELIVERED with cash collected',
    );
    return {
      uploaded: false,
      adsConversionStatus: order.customer.gclid ? 'PENDING_DELIVERY' : 'NOT_APPLICABLE',
    };
  }

  // Idempotency guard: do not double-upload or double-increment KPIs.
  if (order.adsConversionLog) {
    return {
      uploaded: true,
      adsConversionStatus: 'SENT_CASH_COLLECTED',
      logId: order.adsConversionLog.id,
    };
  }

  const gclid = order.customer.gclid?.trim();
  if (!gclid) {
    await prisma.order.update({
      where: { id: order.id },
      data: { adsConversionStatus: 'NOT_APPLICABLE' },
    });

    if (chatwoot && order.customer.chatwootConversationId) {
      await chatwoot.updateConversationAttributes(order.customer.chatwootConversationId, {
        ads_conversion_status: 'NOT_APPLICABLE',
      });
      await chatwoot.sendPrivateNote(
        order.customer.chatwootConversationId,
        `[Real ROAS Guard] Order ${order.easyOrdersId} delivered (COD collected), no gclid attached. Marked adsConversionStatus = NOT_APPLICABLE (ad_source retained in CRM: ${order.customer.adSource ?? 'none'}).`,
      );
    }

    return {
      uploaded: false,
      adsConversionStatus: 'NOT_APPLICABLE',
    };
  }

  const orderValueEgp = Number(order.totalEgp);
  let uploadResult;
  try {
    uploadResult = await googleAdsAdapter.uploadOfflineConversion({
      orderId: order.id,
      customerId: order.customerId,
      gclid,
      orderValueEgp,
      currency: 'EGP',
      conversionName: 'COD_Cash_Collected',
      conversionTime,
    });
  } catch (err) {
    logger.error({ err, orderId: order.id }, 'Google Ads offline conversion upload failed');
    await prisma.order.update({
      where: { id: order.id },
      data: { adsConversionStatus: 'FAILED' },
    });
    return {
      uploaded: false,
      adsConversionStatus: 'FAILED',
    };
  }

  const updatedKpi = await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: order.id },
      data: { adsConversionStatus: 'SENT_CASH_COLLECTED' },
    });

    await tx.businessKpiSnapshot.upsert({
      where: { id: 'global' },
      create: {
        id: 'global',
        autoRefillRevenueEgp: 18400,
        jntReturnsRescuedCount: 7,
        googleAdsSyncedCount: 25,
        googleAdsSyncedRevenueEgp: 41200 + orderValueEgp,
      },
      update: {
        googleAdsSyncedCount: { increment: 1 },
        googleAdsSyncedRevenueEgp: { increment: orderValueEgp },
      },
    });

    return tx.businessKpiSnapshot.findUniqueOrThrow({ where: { id: 'global' } });
  });

  if (chatwoot && order.customer.chatwootConversationId) {
    await chatwoot.updateConversationAttributes(order.customer.chatwootConversationId, {
      ads_conversion_status: 'SENT_CASH_COLLECTED',
    });
    await chatwoot.sendPrivateNote(
      order.customer.chatwootConversationId,
      `[Google Ads Real ROAS] Offline conversion sent (${uploadResult.status})\nOrder: ${order.easyOrdersId}\nValue: ${orderValueEgp.toLocaleString('en-US')} EGP (COD Cash Collected)\ngclid: ${gclid}`,
    );
  }

  sseHub.emit('ads_conversion_flashed', {
    orderId: order.easyOrdersId,
    valueEgp: orderValueEgp,
    gclid,
    message: 'Offline Conversion Sent (Cash Collected)',
  });

  sseHub.emit('kpi_updated', {
    autoRefillRevenueEgp: Number(updatedKpi.autoRefillRevenueEgp),
    jntReturnsRescuedCount: updatedKpi.jntReturnsRescuedCount,
    googleAdsSyncedCount: updatedKpi.googleAdsSyncedCount,
    googleAdsSyncedRevenueEgp: Number(updatedKpi.googleAdsSyncedRevenueEgp),
    deltaRevenue: orderValueEgp,
    highlightType: 'ads',
  });

  return {
    uploaded: true,
    adsConversionStatus: 'SENT_CASH_COLLECTED',
    logId: uploadResult.logId,
  };
}
