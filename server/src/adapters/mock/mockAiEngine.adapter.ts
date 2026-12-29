import { prisma } from '../../db/prisma.js';
import {
  getFefoClearanceCandidates,
  getProductDetails,
  searchInStockProducts,
} from '../../domain/inventory/fefo.service.js';
import type {
  AiToolCallTrace,
  AiTurnInput,
  AiTurnOutput,
  IAiEngineAdapter,
} from '../interfaces/aiEngine.interface.js';
import type { IEasyOrdersAdapter } from '../interfaces/easyOrders.interface.js';
import type { IJntExpressAdapter } from '../interfaces/jntExpress.interface.js';

const MEDICAL_KEYWORDS = [
  'كلى',
  'كلية',
  'قلب',
  'ضغط',
  'حمل',
  'حامل',
  'سكر',
  'مرض',
  'دكتور',
  'kidney',
  'heart',
  'blood pressure',
  'pregnant',
  'medical',
  'complaint',
  'refund',
  'مشكلة كبيرة',
  'استرجاع',
];

const STIM_FREE_KEYWORDS = [
  'من غير سهر',
  'بدون كافيين',
  'بليل',
  'بالليل',
  'سهر',
  'كافيين',
  'stim-free',
  'stim free',
  'no caffeine',
  'caffeine free',
];

const RESCHEDULE_KEYWORDS = [
  'بكرة',
  'بكره',
  'الساعة',
  'ابعته',
  'تأجيل',
  'معاد',
  'كنت في الجيم',
  'reschedule',
  'tomorrow',
];

const REFILL_CONFIRM_KEYWORDS = [
  'أيوة',
  'ايوه',
  'تمام ابعت',
  'ابعت الاتنين',
  'نفس العنوان',
  'أكد الأوردر',
  'confirm',
];

const CUTTING_KEYWORDS = [
  'بنشف',
  'تنشيف',
  'باور',
  'وزني',
  'cutting',
  'fat',
  'stack',
];

function includesAny(text: string, patterns: string[]): boolean {
  const lower = text.toLowerCase();
  return patterns.some((pattern) => lower.includes(pattern.toLowerCase()));
}

export class MockAiEngineAdapter implements IAiEngineAdapter {
  constructor(
    private readonly easyOrders: IEasyOrdersAdapter,
    private readonly jntExpress: IJntExpressAdapter,
  ) {}

  async handleTurn(input: AiTurnInput): Promise<AiTurnOutput> {
    const text = input.messageText.trim();
    const toolTraces: AiToolCallTrace[] = [];

    // 1. Medical / complaint escalation always takes priority (Rule: human-handoff).
    if (includesAny(text, MEDICAL_KEYWORDS)) {
      const reason = 'medical_or_complaint_escalation';
      const summaryAr = `تم تحويل المحادثة لمسؤول خدمة العملاء بسبب استفسار طبي/شكوى: "${text.slice(0, 120)}"`;
      toolTraces.push({
        tool: 'escalate_to_human',
        args: { reason, summary_ar: summaryAr },
        resultSummary: 'Conversation escalated to human-handoff',
      });

      return {
        replyAr: [
          'سلامتك يا كابتن، السؤال ده محتاج مراجعة متخصص من فريقنا عشان نطمن عليك صح.',
          'حولت محادثتك لأحد الكباتن المسؤولين وهيرد عليك حالا إن شاء الله.',
        ].join('\n'),
        privateNoteSummary: `[AI Escalation -> human-handoff]\n${summaryAr}`,
        toolTraces,
        labelsToAdd: ['human-handoff'],
        escalatedToHuman: true,
      };
    }

    // 2. Reschedule J&T failed delivery intent.
    if (includesAny(text, RESCHEDULE_KEYWORDS)) {
      const failedShipment = await prisma.shipment.findFirst({
        where: {
          order: { customerId: input.customerId },
          status: 'DELIVERY_FAILED_UNREACHABLE',
        },
        include: { order: true },
        orderBy: { updatedAt: 'desc' },
      });

      if (failedShipment) {
        const preferredWindow = 'Tomorrow after 5:00 PM';
        const rescheduled = await this.jntExpress.rescheduleDelivery({
          trackingNo: failedShipment.trackingNo,
          preferredWindow,
        });

        toolTraces.push({
          tool: 'reschedule_jnt_delivery',
          args: {
            tracking_no: failedShipment.trackingNo,
            preferred_window: preferredWindow,
          },
          resultSummary: `Shipment ${rescheduled.trackingNo} rescheduled`,
        });

        return {
          replyAr: [
            'ولا يهمك يا كابتن، عاش على التمرينة!',
            `تم تعديل معاد تسليم أوردر ${failedShipment.order.easyOrdersId} مع J&T لبكرة بعد الساعة 5 مساء.`,
            `رقم الشحنة: ${rescheduled.trackingNo}. لو احتجت أي تعديل تاني ابعتلي هنا.`,
          ].join('\n'),
          privateNoteSummary: `[AI Tool] reschedule_jnt_delivery(${failedShipment.trackingNo}, "${preferredWindow}") -> saved-return`,
          toolTraces,
          labelsToRemove: ['rescue-needed'],
          labelsToAdd: ['saved-return'],
          rescheduledTrackingNo: rescheduled.trackingNo,
        };
      }
    }

    // 3. Refill confirmation + FEFO upsell bundle intent.
    if (includesAny(text, REFILL_CONFIRM_KEYWORDS)) {
      const pendingRefill = await prisma.refillSchedule.findFirst({
        where: {
          customerId: input.customerId,
          status: { in: ['PENDING', 'REMINDER_SENT'] },
        },
        include: { product: true, upsellBatch: { include: { product: true } } },
        orderBy: { triggerDate: 'asc' },
      });

      if (pendingRefill) {
        const clearanceList = await getFefoClearanceCandidates();
        const upsell = pendingRefill.upsellBatch
          ? clearanceList.find((c) => c.id === pendingRefill.upsellBatchId) ?? clearanceList[0]
          : clearanceList[0];

        const draftItems = [
          { sku: pendingRefill.product.sku, quantity: 1, discountPct: 0 },
          ...(upsell
            ? [{ sku: upsell.sku, quantity: 1, discountPct: upsell.clearanceDiscountPct }]
            : []),
        ];

        const draft = await this.easyOrders.createOrderDraft({
          customerId: input.customerId,
          source: 'AUTO_REFILL',
          isRefillOrder: true,
          applyFreeShipping: true,
          items: draftItems,
        });

        await prisma.refillSchedule.update({
          where: { id: pendingRefill.id },
          data: { status: 'REORDERED' },
        });

        toolTraces.push({
          tool: 'create_easyorders_draft',
          args: { items: draftItems, apply_free_shipping: true },
          resultSummary: `Created ${draft.easyOrdersId} totaling ${draft.totalEgp} EGP`,
        });

        return {
          replyAr: [
            `تمام يا كابتن! تم تأكيد الأوردر ${draft.easyOrdersId} على نفس العنوان:`,
            ...draft.items.map((item) =>
              item.discountPct > 0
                ? `- ${item.nameAr}: ${item.lineTotalEgp.toLocaleString('en-US')} جنيه (خصم FEFO ${item.discountPct}%)`
                : `- ${item.nameAr}: ${item.lineTotalEgp.toLocaleString('en-US')} جنيه`,
            ),
            `الإجمالي: ${draft.totalEgp.toLocaleString('en-US')} جنيه (شحن J&T مجاني).`,
            'الدفع عند الاستلام والتوصيل خلال 48 ساعة!',
          ].join('\n'),
          privateNoteSummary: `[AI Tool] create_easyorders_draft -> ${draft.easyOrdersId} (${draft.totalEgp} EGP, apply_free_shipping=true)`,
          toolTraces,
          labelsToAdd: ['auto-reordered'],
          createdOrderId: draft.orderId,
          createdEasyOrdersId: draft.easyOrdersId,
        };
      }
    }

    // 4. Cutting / stim-free stack recommendation (Scene 1 core deterministic path).
    const avoidStimulants = includesAny(text, STIM_FREE_KEYWORDS);
    if (avoidStimulants || includesAny(text, CUTTING_KEYWORDS)) {
      const products = await searchInStockProducts({
        avoidStimulants,
      });

      toolTraces.push({
        tool: 'search_inventory',
        args: { goal: 'cutting', avoid_stimulants: avoidStimulants },
        resultSummary: `Found ${products.length} in-stock products (avoidStimulants=${avoidStimulants})`,
      });

      const preferredSkus = avoidStimulants
        ? ['LCARNITINE-LIQ', 'STIMFREE-PUMP', 'WHEY-ISO-2KG']
        : ['WHEY-ISO-2KG', 'CREATINE-60'];

      const selected = preferredSkus
        .map((sku) => products.find((p) => p.sku === sku))
        .filter((p): p is NonNullable<typeof p> => p !== undefined);

      if (selected.length > 0) {
        const draft = await this.easyOrders.createOrderDraft({
          customerId: input.customerId,
          source: 'WHATSAPP_AI',
          items: selected.map((product) => ({
            sku: product.sku,
            quantity: 1,
            discountPct: 0,
          })),
        });

        toolTraces.push({
          tool: 'create_easyorders_draft',
          args: {
            items: selected.map((p) => ({ sku: p.sku, quantity: 1 })),
            apply_free_shipping: false,
          },
          resultSummary: `Draft ${draft.easyOrdersId} total ${draft.totalEgp} EGP (shipping ${draft.shippingFeeEgp} EGP)`,
        });

        const shippingLabel =
          draft.shippingFeeEgp === 0
            ? 'شحن مجاني!'
            : `شحن ${draft.shippingFeeEgp} جنيه`;

        return {
          replyAr: [
            avoidStimulants
              ? 'عاش يا كابتن! بما إنك بتنشف ومن غير سهر، دي أنسب باقة متوفرة في المخزن حاليا بدون أي كافيين:'
              : 'عاش يا كابتن! دي أنسب باقة متوفرة في المخزن حاليا:',
            ...draft.items.map(
              (item) => `- ${item.nameAr}: ${item.lineTotalEgp.toLocaleString('en-US')} جنيه`,
            ),
            `الإجمالي: ${draft.totalEgp.toLocaleString('en-US')} جنيه (${shippingLabel})`,
            `رابط تأكيد الأوردر: ${draft.checkoutUrl}`,
            'تحب نثبّت الأوردر ونبعته مع J&T الدفع عند الاستلام؟',
          ].join('\n'),
          privateNoteSummary: [
            `[AI Tool] search_inventory(goal="cutting", avoid_stimulants=${avoidStimulants})`,
            `Matches: ${selected.map((p) => `${p.sku} (${p.priceEgp} EGP, qty ${p.totalAvailableQty})`).join(', ')}`,
            `[AI Tool] create_easyorders_draft -> ${draft.easyOrdersId} | Total: ${draft.totalEgp} EGP | Shipping: ${draft.shippingFeeEgp} EGP`,
          ].join('\n'),
          toolTraces,
          createdOrderId: draft.orderId,
          createdEasyOrdersId: draft.easyOrdersId,
        };
      }
    }

    // 5. General product inquiry / catalog fallback backed by real PostgreSQL rows.
    const creatineMatch = text.includes('كرياتين') || text.toLowerCase().includes('creatine');
    if (creatineMatch) {
      const product = await getProductDetails('CREATINE-60');
      toolTraces.push({
        tool: 'get_product_details',
        args: { sku: 'CREATINE-60' },
        resultSummary: `${product.nameEn}: ${product.priceEgp} EGP, ${product.totalAvailableQty} in stock`,
      });
      return {
        replyAr: [
          `${product.nameAr} متوفر حاليا (${product.totalAvailableQty} عبوة في المخزن).`,
          `السعر: ${product.priceEgp.toLocaleString('en-US')} جنيه (${product.servingsCount} جرعة).`,
          'تحب أحجزلك عبوة والدفع عند الاستلام؟',
        ].join('\n'),
        privateNoteSummary: `[AI Tool] get_product_details(CREATINE-60) -> ${product.priceEgp} EGP`,
        toolTraces,
      };
    }

    const inStock = await searchInStockProducts({ avoidStimulants: false });
    const clearance = await getFefoClearanceCandidates();

    toolTraces.push({
      tool: 'search_inventory',
      args: { goal: 'all', avoid_stimulants: false },
      resultSummary: `${inStock.length} active SKUs in stock`,
    });
    if (clearance.length > 0) {
      toolTraces.push({
        tool: 'get_fefo_upsell_offer',
        args: { avoid_stimulants: false },
        resultSummary: `${clearance.length} FEFO clearance batch(es)`,
      });
    }

    const topLines = inStock
      .slice(0, 4)
      .map((p) => `- ${p.nameAr}: ${p.priceEgp.toLocaleString('en-US')} جنيه`);
    const promo = clearance[0];

    return {
      replyAr: [
        'أهلا يا كابتن! دي أبرز المكملات المتوفرة عندنا دلوقتي:',
        ...topLines,
        ...(promo
          ? [`عرض تصفية FEFO: ${promo.productNameAr} بـ ${promo.discountedPriceEgp} جنيه بدل ${promo.originalPriceEgp} جنيه (${promo.clearanceDiscountPct}% خصم).`]
          : []),
        'قولي هدفك (تنشيف/تضخيم/باور) وهظبطلك أنسب باقة!',
      ].join('\n'),
      privateNoteSummary: `[AI Tool] search_inventory(all) -> ${inStock.length} SKUs returned`,
      toolTraces,
    };
  }
}
