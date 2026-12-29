import fs from 'node:fs';
import path from 'node:path';
import { addDays, subDays } from 'date-fns';
import type { AppContainer } from '../../config/container.js';
import { prisma } from '../../db/prisma.js';
import { sseHub } from '../../sse/hub.js';
import { NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { getFefoClearanceCandidates } from '../inventory/fefo.service.js';
import { computeRefillSchedule, triggerRefillForCustomer } from '../retention/refill.service.js';
import { processJntWebhook } from '../shipping/jnt.service.js';

const BASELINE_KPI = {
  autoRefillRevenueEgp: 18400,
  jntReturnsRescuedCount: 7,
  googleAdsSyncedCount: 24,
  googleAdsSyncedRevenueEgp: 41200,
} as const;

const SEED_BATCH_QUANTITIES: Record<string, number> = {
  'B-CR-2027': 42,
  'B-WI-2027': 18,
  'B-PW-FEFO': 14,
  'B-SF-2027': 25,
  'B-LC-2027': 30,
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function createMinimalWavBuffer(): Buffer {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const durationSec = 2;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope = Math.sin(Math.PI * (i / numSamples));
    const sample = Math.sin(2 * Math.PI * 440 * t) * 0.25 * envelope;
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buffer;
}

function loadDemoVoiceAsset(): {
  buffer: Buffer;
  filename: string;
  contentType: string;
} {
  const candidates = [
    path.resolve(process.cwd(), 'scripts/assets/tarek-voice-note.ogg'),
    path.resolve(process.cwd(), '../scripts/assets/tarek-voice-note.ogg'),
    path.resolve(process.cwd(), 'scripts/assets/tarek-voice-note.wav'),
    path.resolve(process.cwd(), '../scripts/assets/tarek-voice-note.wav'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const ext = path.extname(candidate).toLowerCase();
      return {
        buffer: fs.readFileSync(candidate),
        filename: path.basename(candidate),
        contentType: ext === '.ogg' ? 'audio/ogg' : 'audio/wav',
      };
    }
  }

  return {
    buffer: createMinimalWavBuffer(),
    filename: 'tarek-voice-note.wav',
    contentType: 'audio/wav',
  };
}

async function requireShowcaseCustomer(showcaseKey: string) {
  const customer = await prisma.customer.findUnique({
    where: { showcaseKey },
  });
  if (!customer) {
    throw new NotFoundError(
      `Showcase customer "${showcaseKey}" not found. Run scripts/seed.ts first.`,
    );
  }
  return customer;
}

export async function runScene1(container: AppContainer): Promise<{
  scene: 1;
  customer: string;
  conversationId: number | null;
  transcript: string;
  easyOrdersId?: string;
  totalEgp?: number;
}> {
  const customer = await requireShowcaseCustomer('scene1_tarek');
  const conversationId = customer.chatwootConversationId;
  const asset = loadDemoVoiceAsset();

  if (conversationId) {
    await container.chatwoot.toggleStatus(conversationId, 'open');
    await container.chatwoot.uploadAudioMessage({
      conversationId,
      content: '',
      fileBuffer: asset.buffer,
      filename: asset.filename,
      contentType: asset.contentType,
      messageType: 'incoming',
    });
  }

  await sleep(300);

  const transcription = await container.voiceTranscriber.transcribe({
    audioBuffer: asset.buffer,
    filename: asset.filename,
    contentType: asset.contentType,
    vocabularyHint:
      'Egyptian Arabic supplement store voice note: كرياتين، واي بروتين، تنشيف، تضخيم، بري ورك اوت، من غير سهر، كافيين',
  });

  if (conversationId) {
    await container.chatwoot.sendPrivateNote(
      conversationId,
      `[Voice Note Transcribed - ${transcription.durationSeconds}s]\n"${transcription.transcript}"\nQuerying PostgreSQL FEFO inventory (containsCaffeine: false)...`,
    );
  }

  await sleep(2000);

  const aiResult = await container.aiEngine.handleTurn({
    conversationId: conversationId ?? 0,
    customerId: customer.id,
    messageText: transcription.transcript,
    isVoiceTranscript: true,
  });

  if (conversationId) {
    await container.chatwoot.sendPrivateNote(conversationId, aiResult.privateNoteSummary);
    await container.chatwoot.sendMessage({
      conversationId,
      content: aiResult.replyAr,
      messageType: 'outgoing',
      privateNote: false,
    });
    if (aiResult.createdEasyOrdersId) {
      await container.chatwoot.updateConversationAttributes(conversationId, {
        easyorders_id: aiResult.createdEasyOrdersId,
        ads_conversion_status: customer.gclid ? 'PENDING_DELIVERY' : 'NOT_APPLICABLE',
      });
    }
    sseHub.emit('customer_updated', {
      chatwootConversationId: conversationId,
      reason: 'scene1_completed',
    });
  }

  const createdOrder = aiResult.createdOrderId
    ? await prisma.order.findUnique({ where: { id: aiResult.createdOrderId } })
    : null;

  return {
    scene: 1,
    customer: customer.fullName,
    conversationId,
    transcript: transcription.transcript,
    easyOrdersId: createdOrder?.easyOrdersId ?? aiResult.createdEasyOrdersId,
    totalEgp: createdOrder ? Number(createdOrder.totalEgp) : undefined,
  };
}

export async function runScene2(container: AppContainer): Promise<{
  scene: 2;
  customer: string;
  conversationId: number | null;
  easyOrdersId: string;
  trackingNo: string;
  jntReturnsRescuedCount: number;
}> {
  const customer = await requireShowcaseCustomer('scene2_mahmoud');
  const conversationId = customer.chatwootConversationId;

  const order = await prisma.order.findUnique({
    where: { easyOrdersId: 'EO-88310' },
    include: { shipment: true },
  });
  if (!order || !order.shipment) {
    throw new NotFoundError(
      'Scene 2 order EO-88310 / J&T shipment not found. Run scripts/seed.ts first.',
    );
  }

  const runSuffix = Date.now();
  await processJntWebhook(
    {
      event_id: `demo_s2_fail_${runSuffix}`,
      tracking_no: order.shipment.trackingNo,
      order_id: order.easyOrdersId,
      status: 'DELIVERY_FAILED_UNREACHABLE',
      reason: 'Customer did not answer phone (2 attempts)',
      cod_collected: false,
      timestamp: new Date().toISOString(),
    },
    {
      chatwoot: container.chatwoot,
      googleAds: container.googleAds,
    },
  );

  await sleep(5000);

  const customerReply = 'آسف كنت في الجيم، ابعته بكرة بعد الساعة 5';
  if (conversationId) {
    await container.chatwoot.injectIncomingMessage(conversationId, customerReply);
  }

  await sleep(2000);

  await processJntWebhook(
    {
      event_id: `demo_s2_rescued_${runSuffix}`,
      tracking_no: order.shipment.trackingNo,
      order_id: order.easyOrdersId,
      status: 'RESCHEDULED',
      rescheduled_window: 'Tomorrow after 5:00 PM',
      cod_collected: false,
      timestamp: new Date().toISOString(),
    },
    {
      chatwoot: container.chatwoot,
      googleAds: container.googleAds,
    },
  );

  if (conversationId) {
    await container.chatwoot.sendMessage({
      conversationId,
      content: [
        'ولا يهمك يا كابتن محمود، عاش على التمرينة!',
        `تم تعديل معاد تسليم أوردر ${order.easyOrdersId} مع J&T لبكرة بعد الساعة 5 مساء.`,
        `رقم الشحنة: ${order.shipment.trackingNo}`,
      ].join('\n'),
      messageType: 'outgoing',
      privateNote: false,
    });
  }

  const kpi = await prisma.businessKpiSnapshot.findUniqueOrThrow({
    where: { id: 'global' },
  });

  return {
    scene: 2,
    customer: customer.fullName,
    conversationId,
    easyOrdersId: order.easyOrdersId,
    trackingNo: order.shipment.trackingNo,
    jntReturnsRescuedCount: kpi.jntReturnsRescuedCount,
  };
}

export async function runScene3(container: AppContainer): Promise<{
  scene: 3;
  customer: string;
  conversationId: number | null;
  easyOrdersId: string;
  totalEgp: number;
  autoRefillRevenueEgp: number;
  googleAdsSyncedCount: number;
  googleAdsSyncedRevenueEgp: number;
}> {
  const customer = await requireShowcaseCustomer('scene3_ahmed');
  const conversationId = customer.chatwootConversationId;

  const schedule = await prisma.refillSchedule.findFirst({
    where: {
      customerId: customer.id,
      status: { in: ['PENDING', 'REMINDER_SENT'] },
    },
    include: { product: true },
    orderBy: { triggerDate: 'asc' },
  });

  if (!schedule) {
    throw new NotFoundError(
      'Scene 3 RefillSchedule not found for scene3_ahmed. Run reset or scripts/seed.ts first.',
    );
  }

  await triggerRefillForCustomer(schedule.id, container.chatwoot);

  await sleep(5000);

  const customerReply = 'أيوة يا ريت ابعت الاتنين على نفس العنوان';
  if (conversationId) {
    await container.chatwoot.injectIncomingMessage(conversationId, customerReply);
  }

  await sleep(2000);

  const clearance = await getFefoClearanceCandidates();
  const upsell = clearance.find((c) => c.sku === 'PREWORKOUT-30') ?? clearance[0];

  const existingOrder = await prisma.order.findUnique({
    where: { easyOrdersId: 'EO-90158' },
  });
  const easyOrdersId = existingOrder ? `EO-90158-${Date.now().toString().slice(-4)}` : 'EO-90158';

  const draft = await container.easyOrders.createOrderDraft({
    customerId: customer.id,
    easyOrdersIdOverride: easyOrdersId,
    source: 'AUTO_REFILL',
    isRefillOrder: true,
    applyFreeShipping: true,
    items: [
      { sku: 'CREATINE-60', quantity: 1, discountPct: 0 },
      ...(upsell
        ? [{ sku: upsell.sku, quantity: 1, discountPct: upsell.clearanceDiscountPct }]
        : []),
    ],
  });

  const trackingNo =
    easyOrdersId === 'EO-90158'
      ? 'JNT-EG-9015800'
      : `JNT-EG-${Date.now().toString().slice(-7)}`;

  const shipment = await container.jntExpress.createShipment({
    orderId: draft.orderId,
    trackingNoOverride: trackingNo,
    codAmountEgp: draft.totalEgp,
    recipientName: customer.fullName,
    recipientPhone: customer.phone,
    city: customer.city ?? 'Sheikh Zayed, Giza',
    address: customer.address ?? 'Sheikh Zayed',
  });

  await prisma.refillSchedule.update({
    where: { id: schedule.id },
    data: { status: 'REORDERED' },
  });

  if (conversationId) {
    await container.chatwoot.updateLabels(conversationId, {
      remove: ['refill-due-48h'],
      add: ['auto-reordered'],
    });
    await container.chatwoot.updateConversationAttributes(conversationId, {
      easyorders_id: draft.easyOrdersId,
      jnt_tracking_no: shipment.trackingNo,
      shipping_status: 'CREATED',
      ads_conversion_status: customer.gclid ? 'PENDING_DELIVERY' : 'NOT_APPLICABLE',
    });
    await container.chatwoot.sendMessage({
      conversationId,
      content: [
        `تمام يا كابتن أحمد! تم تأكيد الأوردر ${draft.easyOrdersId} على نفس العنوان:`,
        ...draft.items.map((item) =>
          item.discountPct > 0
            ? `- ${item.nameAr}: ${item.lineTotalEgp.toLocaleString('en-US')} جنيه (خصم FEFO ${item.discountPct}%)`
            : `- ${item.nameAr}: ${item.lineTotalEgp.toLocaleString('en-US')} جنيه`,
        ),
        `الإجمالي: ${draft.totalEgp.toLocaleString('en-US')} جنيه (شحن J&T مجاني).`,
      ].join('\n'),
      messageType: 'outgoing',
      privateNote: false,
    });
    sseHub.emit('customer_updated', {
      chatwootConversationId: conversationId,
      reason: 'scene3_order_created',
    });
  }

  await sleep(4000);

  await processJntWebhook(
    {
      event_id: `demo_s3_delivered_${Date.now()}`,
      tracking_no: shipment.trackingNo,
      order_id: draft.easyOrdersId,
      status: 'DELIVERED_CASH_COLLECTED',
      reason: 'Delivered and COD collected',
      cod_collected: true,
      timestamp: new Date().toISOString(),
    },
    {
      chatwoot: container.chatwoot,
      googleAds: container.googleAds,
    },
  );

  const kpi = await prisma.businessKpiSnapshot.findUniqueOrThrow({
    where: { id: 'global' },
  });

  return {
    scene: 3,
    customer: customer.fullName,
    conversationId,
    easyOrdersId: draft.easyOrdersId,
    totalEgp: draft.totalEgp,
    autoRefillRevenueEgp: Number(kpi.autoRefillRevenueEgp),
    googleAdsSyncedCount: kpi.googleAdsSyncedCount,
    googleAdsSyncedRevenueEgp: Number(kpi.googleAdsSyncedRevenueEgp),
  };
}

export async function resetDemoState(container: AppContainer): Promise<{
  reset: true;
  kpis: {
    autoRefillRevenueEgp: number;
    jntReturnsRescuedCount: number;
    googleAdsSyncedCount: number;
    googleAdsSyncedRevenueEgp: number;
  };
}> {
  const showcaseCustomers = await prisma.customer.findMany({
    where: { isDemoShowcase: true },
  });
  const showcaseCustomerIds = showcaseCustomers.map((c) => c.id);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    // Find extra demo orders created during takes (keep seeded EO-88310 and EO-81055)
    const extraOrders = await tx.order.findMany({
      where: {
        customerId: { in: showcaseCustomerIds },
        easyOrdersId: { notIn: ['EO-88310', 'EO-81055'] },
      },
      select: { id: true },
    });
    const extraOrderIds = extraOrders.map((o) => o.id);

    if (extraOrderIds.length > 0) {
      await tx.googleAdsConversionLog.deleteMany({
        where: { orderId: { in: extraOrderIds } },
      });
      await tx.inventoryMovement.deleteMany({
        where: { orderId: { in: extraOrderIds } },
      });
      await tx.refillSchedule.deleteMany({
        where: { sourceOrderId: { in: extraOrderIds } },
      });
      await tx.order.deleteMany({
        where: { id: { in: extraOrderIds } },
      });
    }

    await tx.processedWebhook.deleteMany({
      where: { id: { startsWith: 'demo_' } },
    });

    // Reset Scene 2 order EO-88310 & shipment JNT-EG-7741029
    const eo88310 = await tx.order.findUnique({
      where: { easyOrdersId: 'EO-88310' },
      include: { shipment: true },
    });
    if (eo88310) {
      await tx.order.update({
        where: { id: eo88310.id },
        data: {
          status: 'SHIPPED',
          wasCodRescued: false,
          adsConversionStatus: 'NOT_APPLICABLE',
          deliveredAt: null,
          cashCollectedAt: null,
        },
      });
      if (eo88310.shipment) {
        await tx.shipmentEvent.deleteMany({
          where: { shipmentId: eo88310.shipment.id },
        });
        await tx.shipment.update({
          where: { id: eo88310.shipment.id },
          data: {
            status: 'OUT_FOR_DELIVERY',
            failureReason: null,
            rescheduledWindow: null,
            rescueAttempts: 0,
          },
        });
        await tx.shipmentEvent.create({
          data: {
            shipmentId: eo88310.shipment.id,
            eventCode: 'OUT_FOR_DELIVERY',
            description: 'Courier dispatched in Maadi, Cairo',
            occurredAt: subDays(now, 0),
          },
        });
      }
    }

    // Reset Scene 3 customer spend and Day 58/60 RefillSchedule
    const ahmed = showcaseCustomers.find((c) => c.showcaseKey === 'scene3_ahmed');
    const eo81055 = await tx.order.findUnique({
      where: { easyOrdersId: 'EO-81055' },
    });
    const creatine = await tx.product.findUnique({
      where: { sku: 'CREATINE-60' },
    });
    if (ahmed && eo81055 && creatine) {
      const deliveredAt = subDays(now, 58);
      const calc = computeRefillSchedule({
        servingsCount: creatine.servingsCount,
        dailyDosageServings: creatine.dailyDosageServings,
        city: ahmed.city,
        deliveredAt,
      });

      await tx.refillSchedule.deleteMany({
        where: { customerId: ahmed.id },
      });
      await tx.refillSchedule.create({
        data: {
          customerId: ahmed.id,
          productId: creatine.id,
          sourceOrderId: eo81055.id,
          servingsCount: creatine.servingsCount,
          shippingBufferDays: calc.shippingBufferDays,
          deliveredAt,
          expectedEmptyDate: calc.expectedEmptyDate,
          triggerDate: calc.triggerDate,
          status: 'PENDING',
        },
      });
      await tx.customer.update({
        where: { id: ahmed.id },
        data: {
          totalSpentEgp: 950,
          lastProductName: creatine.nameEn,
          nextRefillDueDate: calc.expectedEmptyDate,
        },
      });
    }

    // Reset seeded batch quantities and Pre-Workout expiry (45d clearance)
    for (const [batchCode, quantity] of Object.entries(SEED_BATCH_QUANTITIES)) {
      const extraData =
        batchCode === 'B-PW-FEFO'
          ? {
              expiryDate: addDays(now, 45),
              isFefoClearanceActive: true,
              clearanceDiscountPct: 20,
            }
          : {};
      await tx.inventoryBatch.updateMany({
        where: { batchCode },
        data: {
          quantityAvailable: quantity,
          ...extraData,
        },
      });
    }

    // Reset global KPI baseline
    await tx.businessKpiSnapshot.upsert({
      where: { id: 'global' },
      create: { id: 'global', ...BASELINE_KPI },
      update: { ...BASELINE_KPI },
    });
  });

  // Best-effort Chatwoot conversation state reset
  for (const customer of showcaseCustomers) {
    const convId = customer.chatwootConversationId;
    if (!convId) {
      continue;
    }
    try {
      if (customer.showcaseKey === 'scene1_tarek') {
        await container.chatwoot.toggleStatus(convId, 'open');
        await container.chatwoot.setLabels(convId, ['google-ads-lead']);
        await container.chatwoot.updateConversationAttributes(convId, {
          easyorders_id: null,
          jnt_tracking_no: null,
          shipping_status: null,
          ads_conversion_status: 'PENDING_DELIVERY',
        });
      } else if (customer.showcaseKey === 'scene2_mahmoud') {
        await container.chatwoot.toggleStatus(convId, 'resolved');
        await container.chatwoot.setLabels(convId, ['google-ads-lead']);
        await container.chatwoot.updateConversationAttributes(convId, {
          easyorders_id: 'EO-88310',
          jnt_tracking_no: 'JNT-EG-7741029',
          shipping_status: 'OUT_FOR_DELIVERY',
          ads_conversion_status: 'NOT_APPLICABLE',
        });
      } else if (customer.showcaseKey === 'scene3_ahmed') {
        await container.chatwoot.toggleStatus(convId, 'open');
        await container.chatwoot.setLabels(convId, [
          'refill-due-48h',
          'vip',
          'google-ads-lead',
        ]);
        await container.chatwoot.updateConversationAttributes(convId, {
          easyorders_id: 'EO-81055',
          jnt_tracking_no: 'JNT-EG-8105500',
          shipping_status: 'DELIVERED_CASH_COLLECTED',
          ads_conversion_status: 'SENT_CASH_COLLECTED',
        });
      }
    } catch (err) {
      logger.warn(
        { err, showcaseKey: customer.showcaseKey, convId },
        'Chatwoot state reset skipped (Chatwoot unreachable)',
      );
    }

    sseHub.emit('customer_updated', {
      chatwootConversationId: convId,
      reason: 'demo_reset',
    });
  }

  sseHub.emit('kpi_updated', {
    ...BASELINE_KPI,
    highlightType: 'reset',
  });

  return {
    reset: true,
    kpis: { ...BASELINE_KPI },
  };
}
