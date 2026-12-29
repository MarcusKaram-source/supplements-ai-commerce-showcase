import { addDays, subDays } from 'date-fns';
import type { IChatwootAdapter } from '../../adapters/interfaces/chatwoot.interface.js';
import { prisma } from '../../db/prisma.js';
import { sseHub } from '../../sse/hub.js';
import { NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { getFefoClearanceCandidates } from '../inventory/fefo.service.js';

export interface RefillScheduleCalculationInput {
  servingsCount: number;
  dailyDosageServings: number;
  city: string | null | undefined;
  deliveredAt: Date;
}

export interface RefillScheduleCalculationResult {
  cycleDays: number;
  shippingBufferDays: number;
  expectedEmptyDate: Date;
  triggerDate: Date;
}

export function resolveShippingBufferDays(city: string | null | undefined): number {
  if (!city) {
    return 3;
  }
  const normalized = city.trim().toLowerCase();
  if (
    normalized === 'cairo' ||
    normalized === 'giza' ||
    normalized.includes('cairo') ||
    normalized.includes('giza') ||
    normalized.includes('قاهرة') ||
    normalized.includes('القاهرة') ||
    normalized.includes('جيزة') ||
    normalized.includes('الجيزة')
  ) {
    return 2;
  }
  return 3;
}

export function computeRefillSchedule(
  input: RefillScheduleCalculationInput,
): RefillScheduleCalculationResult {
  const safeDailyDosage = Math.max(1, input.dailyDosageServings);
  const cycleDays = Math.floor(input.servingsCount / safeDailyDosage);
  const shippingBufferDays = resolveShippingBufferDays(input.city);
  const expectedEmptyDate = addDays(input.deliveredAt, cycleDays);
  const triggerDate = subDays(expectedEmptyDate, shippingBufferDays);

  return {
    cycleDays,
    shippingBufferDays,
    expectedEmptyDate,
    triggerDate,
  };
}

export async function getDueRefills(now: Date = new Date()) {
  return prisma.refillSchedule.findMany({
    where: {
      status: 'PENDING',
      triggerDate: { lte: now },
    },
    include: {
      customer: true,
      product: true,
      sourceOrder: true,
      upsellBatch: true,
    },
    orderBy: { triggerDate: 'asc' },
  });
}

export async function triggerRefillForCustomer(
  scheduleId: string,
  chatwoot: IChatwootAdapter,
  now: Date = new Date(),
): Promise<{
  sent: boolean;
  reason?: string;
  upsellBatchCode?: string;
  discountPct?: number;
}> {
  const schedule = await prisma.refillSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      customer: true,
      product: true,
      sourceOrder: true,
    },
  });

  if (!schedule) {
    throw new NotFoundError(`RefillSchedule "${scheduleId}" not found`);
  }

  if (!schedule.customer.whatsappMarketingOptIn) {
    logger.info(
      { scheduleId, customerId: schedule.customerId },
      'Skipping promotional refill reminder: whatsappMarketingOptIn is false',
    );
    return { sent: false, reason: 'MARKETING_OPT_OUT' };
  }

  const clearanceCandidates = await getFefoClearanceCandidates({ now });
  const upsell = clearanceCandidates[0];
  const cycleDays = Math.floor(
    schedule.servingsCount / Math.max(1, schedule.product.dailyDosageServings),
  );
  const daysElapsed = Math.max(
    0,
    cycleDays - Math.max(0, Math.round((schedule.expectedEmptyDate.getTime() - now.getTime()) / 86_400_000)),
  );
  const hoursWindow = schedule.shippingBufferDays * 24;

  await prisma.refillSchedule.update({
    where: { id: schedule.id },
    data: {
      status: 'REMINDER_SENT',
      reminderSentAt: now,
      ...(upsell ? { upsellBatchId: upsell.id } : {}),
    },
  });

  const conversationId = schedule.customer.chatwootConversationId;
  if (conversationId) {
    const privateNote = upsell
      ? [
          `[Cron Trigger: Day ${daysElapsed}/${cycleDays} Refill + FEFO Batch Matched]`,
          `Product: ${schedule.product.nameEn} (${schedule.product.sku})`,
          `Shipping Lead Time: ${schedule.shippingBufferDays} days (${schedule.customer.city ?? 'Egypt'})`,
          `FEFO Upsell: ${upsell.productNameEn} (Batch ${upsell.batchCode}, exp. ${upsell.daysLeft}d) -> ${upsell.clearanceDiscountPct}% OFF (${upsell.discountedPriceEgp} EGP instead of ${upsell.originalPriceEgp} EGP)`,
        ].join('\n')
      : [
          `[Cron Trigger: Day ${daysElapsed}/${cycleDays} Refill Reminder]`,
          `Product: ${schedule.product.nameEn} (${schedule.product.sku})`,
          `Shipping Lead Time: ${schedule.shippingBufferDays} days (${schedule.customer.city ?? 'Egypt'})`,
        ].join('\n');

    await chatwoot.sendPrivateNote(conversationId, privateNote);

    const customerMessage = upsell
      ? [
          `أهلا يا كابتن ${schedule.customer.fullName.replace(/^كابتن\s*/, '')}!`,
          `فكرك إن ${schedule.product.nameAr} بتاعك قرب يخلص خلال ${hoursWindow} ساعة تقريبا.`,
          `بما إن شحن J&T لـ ${schedule.customer.city ?? 'عندك'} بياخد ${schedule.shippingBufferDays} أيام، لو أكدنا النهاردة يوصلك قبل ما يخلص.`,
          `وكمان عندنا عرض تصفية FEFO على ${upsell.productNameAr}: خصم ${upsell.clearanceDiscountPct}% (${upsell.discountedPriceEgp} جنيه بدل ${upsell.originalPriceEgp} جنيه) + شحن مجاني مع الكرياتين!`,
          `ابعتلك الاتنين على نفس العنوان؟`,
        ].join('\n')
      : [
          `أهلا يا كابتن ${schedule.customer.fullName.replace(/^كابتن\s*/, '')}!`,
          `${schedule.product.nameAr} قرب يخلص خلال ${hoursWindow} ساعة.`,
          `توصيل J&T بياخد ${schedule.shippingBufferDays} أيام، تحب نجهزلك عبوة جديدة دلوقتي عشان التمرين ما يقفش؟`,
        ].join('\n');

    await chatwoot.sendMessage({
      conversationId,
      content: customerMessage,
      messageType: 'outgoing',
      privateNote: false,
    });

    await chatwoot.updateLabels(conversationId, { add: ['refill-due-48h'] });

    sseHub.emit('customer_updated', {
      chatwootConversationId: conversationId,
      reason: 'refill_reminder_sent',
    });
  }

  return {
    sent: true,
    upsellBatchCode: upsell?.batchCode,
    discountPct: upsell?.clearanceDiscountPct,
  };
}
