import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  AdsConversionStatus,
  CustomerTier,
  GoogleAdsLogStatus,
  InventoryMovementReason,
  OrderStatus,
  Prisma,
  PrismaClient,
  RefillStatus,
  ShipmentStatus,
} from '@prisma/client';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDir, '..', '.env') });
dotenv.config();

const DAY_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

interface SeedOptions {
  dbOnly: boolean;
  showHelp: boolean;
}

interface LabelSpec {
  title: string;
  description: string;
  color: string;
  showOnSidebar: boolean;
}

interface CustomAttributeSpec {
  attributeDisplayName: string;
  attributeKey: string;
  attributeModel: 'contact_attribute' | 'conversation_attribute';
  attributeDisplayType: 'text' | 'number' | 'date';
}

interface ProductSeed {
  sku: string;
  easyOrdersProductId: string;
  nameEn: string;
  nameAr: string;
  category: string;
  goalTags: string[];
  containsCaffeine: boolean;
  servingsCount: number;
  dailyDosageServings: number;
  priceEgp: number;
  batchCode: string;
  quantityInitial: number;
  quantityAvailable: number;
  expiresInDays: number;
  clearanceDiscountPct: number;
  isFefoClearanceActive: boolean;
}

interface BackgroundMessageSeed {
  messageType: 'incoming' | 'outgoing';
  content: string;
}

interface OrderSeed {
  easyOrdersId: string;
  productSku: string;
  quantity: number;
  subtotalEgp: number;
  discountEgp: number;
  shippingFeeEgp: number;
  totalEgp: number;
  source: string;
  status: OrderStatus;
  adsConversionStatus: AdsConversionStatus;
  isRefillOrder: boolean;
  wasCodRescued: boolean;
  deliveredDaysAgo: number | null;
  trackingNo: string;
  shipmentStatus: ShipmentStatus;
  shipmentEventCode: string;
  shipmentEventDescription: string;
  googleAdsLog?: {
    conversionName: string;
    valueEgp: number;
    status: GoogleAdsLogStatus;
  };
}

interface CustomerSeed {
  seedKey: string;
  showcaseKey: string | null;
  isDemoShowcase: boolean;
  fullName: string;
  phone: string;
  city: string;
  address: string;
  adSource: string | null;
  gclid: string | null;
  tier: CustomerTier;
  totalSpentEgp: number;
  lastProductName: string | null;
  refillDueDate: Date | null;
  whatsappMarketingOptIn: boolean;
  chatwootStatus: 'open' | 'resolved';
  labels: string[];
  order: OrderSeed | null;
  starterMessages: BackgroundMessageSeed[];
}

interface ChatwootConfig {
  baseUrl: string;
  accountId: number;
  inboxId: number;
  apiToken: string;
}

interface ChatwootAttributeResponse {
  id: number;
  attribute_key: string;
  attribute_model: string;
}

interface ChatwootLabelResponse {
  id: number;
  title: string;
}

interface ChatwootContactResponse {
  id: number;
  name?: string;
  phone_number?: string;
}

interface ChatwootConversationResponse {
  id: number;
  inbox_id: number;
  status: string;
}

interface ChatwootMessageResponse {
  id: number;
  content: string | null;
}

interface ChatwootPayloadWrapper<T> {
  payload?: T;
}

const CANONICAL_LABELS: readonly LabelSpec[] = [
  {
    title: 'google-ads-lead',
    description: 'Customer attributed from Google Ads',
    color: '#2563EB',
    showOnSidebar: true,
  },
  {
    title: 'rescue-needed',
    description: 'J&T reported DELIVERY_FAILED_UNREACHABLE; awaiting reschedule',
    color: '#DC2626',
    showOnSidebar: true,
  },
  {
    title: 'saved-return',
    description: 'Delivery rescheduled after rescue; jntReturnsRescuedCount incremented',
    color: '#0D9488',
    showOnSidebar: true,
  },
  {
    title: 'refill-due-48h',
    description: 'Customer approaching refill trigger window',
    color: '#D97706',
    showOnSidebar: true,
  },
  {
    title: 'auto-reordered',
    description: 'Refill order confirmed via automated reminder',
    color: '#16A34A',
    showOnSidebar: true,
  },
  {
    title: 'jnt-delivered',
    description: 'Shipment delivered and COD collected',
    color: '#15803D',
    showOnSidebar: true,
  },
  {
    title: 'vip',
    description: 'High-LTV repeat buyer',
    color: '#7C3AED',
    showOnSidebar: true,
  },
  {
    title: 'human-handoff',
    description: 'Escalated to human agent; pauses AI bot until resolved or label removed',
    color: '#EA580C',
    showOnSidebar: true,
  },
  {
    title: 'voice-review',
    description: 'Audio transcription failed after retries; needs manual review',
    color: '#CA8A04',
    showOnSidebar: true,
  },
  {
    title: 'template-failed',
    description: 'Meta rejected WhatsApp Template Message',
    color: '#B91C1C',
    showOnSidebar: true,
  },
];

const CANONICAL_ATTRIBUTES: readonly CustomAttributeSpec[] = [
  {
    attributeDisplayName: 'Ad Source',
    attributeKey: 'ad_source',
    attributeModel: 'contact_attribute',
    attributeDisplayType: 'text',
  },
  {
    attributeDisplayName: 'Total Spent (EGP)',
    attributeKey: 'total_spent',
    attributeModel: 'contact_attribute',
    attributeDisplayType: 'number',
  },
  {
    attributeDisplayName: 'Last Product',
    attributeKey: 'last_product',
    attributeModel: 'contact_attribute',
    attributeDisplayType: 'text',
  },
  {
    attributeDisplayName: 'Refill Due Date',
    attributeKey: 'refill_due_date',
    attributeModel: 'contact_attribute',
    attributeDisplayType: 'date',
  },
  {
    attributeDisplayName: 'EasyOrders ID',
    attributeKey: 'easyorders_id',
    attributeModel: 'conversation_attribute',
    attributeDisplayType: 'text',
  },
  {
    attributeDisplayName: 'J&T Tracking No',
    attributeKey: 'jnt_tracking_no',
    attributeModel: 'conversation_attribute',
    attributeDisplayType: 'text',
  },
  {
    attributeDisplayName: 'Shipping Status',
    attributeKey: 'shipping_status',
    attributeModel: 'conversation_attribute',
    attributeDisplayType: 'text',
  },
  {
    attributeDisplayName: 'Ads Conversion Status',
    attributeKey: 'ads_conversion_status',
    attributeModel: 'conversation_attribute',
    attributeDisplayType: 'text',
  },
];

const PRODUCT_SEEDS: readonly ProductSeed[] = [
  {
    sku: 'CREATINE-60',
    easyOrdersProductId: 'eo-prod-creatine-60',
    nameEn: 'Creatine Monohydrate 300g',
    nameAr: 'كرياتين مونوهيدرات 300 جم (60 جرعة)',
    category: 'creatine',
    goalTags: ['bulking', 'strength'],
    containsCaffeine: false,
    servingsCount: 60,
    dailyDosageServings: 1,
    priceEgp: 950,
    batchCode: 'B-CR-2027',
    quantityInitial: 42,
    quantityAvailable: 42,
    expiresInDays: 425,
    clearanceDiscountPct: 0,
    isFefoClearanceActive: false,
  },
  {
    sku: 'WHEY-ISO-2KG',
    easyOrdersProductId: 'eo-prod-whey-iso-2kg',
    nameEn: 'Whey Protein Isolate 2kg',
    nameAr: 'واي بروتين أيزوليت 2 كجم',
    category: 'protein',
    goalTags: ['bulking', 'cutting', 'recovery'],
    containsCaffeine: false,
    servingsCount: 66,
    dailyDosageServings: 1,
    priceEgp: 3400,
    batchCode: 'B-WI-2027',
    quantityInitial: 18,
    quantityAvailable: 18,
    expiresInDays: 305,
    clearanceDiscountPct: 0,
    isFefoClearanceActive: false,
  },
  {
    sku: 'PREWORKOUT-30',
    easyOrdersProductId: 'eo-prod-preworkout-30',
    nameEn: 'Pre-Workout Explosive',
    nameAr: 'بري وورك أوت إكسبلوسيف (30 جرعة)',
    category: 'preworkout',
    goalTags: ['energy', 'strength'],
    containsCaffeine: true,
    servingsCount: 30,
    dailyDosageServings: 1,
    priceEgp: 1100,
    batchCode: 'B-PW-FEFO',
    quantityInitial: 14,
    quantityAvailable: 14,
    expiresInDays: 45,
    clearanceDiscountPct: 20,
    isFefoClearanceActive: true,
  },
  {
    sku: 'STIMFREE-PUMP',
    easyOrdersProductId: 'eo-prod-stimfree-pump',
    nameEn: 'Stim-Free Pump & Electrolytes',
    nameAr: 'بامب وإلكترولايتس بدون كافيين',
    category: 'recovery',
    goalTags: ['cutting', 'stim_free', 'strength'],
    containsCaffeine: false,
    servingsCount: 30,
    dailyDosageServings: 1,
    priceEgp: 750,
    batchCode: 'B-SF-2027',
    quantityInitial: 25,
    quantityAvailable: 25,
    expiresInDays: 335,
    clearanceDiscountPct: 0,
    isFefoClearanceActive: false,
  },
  {
    sku: 'LCARNITINE-LIQ',
    easyOrdersProductId: 'eo-prod-lcarnitine-liq',
    nameEn: 'L-Carnitine Liquid 3000mg',
    nameAr: 'إل-كارنيتين ليكويد 3000 مجم',
    category: 'fatburner',
    goalTags: ['cutting', 'stim_free', 'energy'],
    containsCaffeine: false,
    servingsCount: 31,
    dailyDosageServings: 1,
    priceEgp: 680,
    batchCode: 'B-LC-2027',
    quantityInitial: 30,
    quantityAvailable: 30,
    expiresInDays: 275,
    clearanceDiscountPct: 0,
    isFefoClearanceActive: false,
  },
];

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * DAY_MS);
}

function subDays(base: Date, days: number): Date {
  return new Date(base.getTime() - days * DAY_MS);
}

function parseArgs(argv: readonly string[]): SeedOptions {
  let dbOnly = false;
  let showHelp = false;

  for (const arg of argv) {
    if (arg === '--db-only') {
      dbOnly = true;
    } else if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else {
      throw new Error(`Unknown flag "${arg}". Use --help for supported options.`);
    }
  }

  return { dbOnly, showHelp };
}

function buildCustomerSeeds(now: Date): CustomerSeed[] {
  const daysAhead2 = addDays(now, 2);

  return [
    {
      seedKey: 'scene1_tarek',
      showcaseKey: 'scene1_tarek',
      isDemoShowcase: true,
      fullName: 'كابتن طارق عادل',
      phone: '+201001110001',
      city: 'Cairo',
      address: 'مدينة نصر - شارع عباس العقاد',
      adSource: 'Google Ads - Cutting Stack',
      gclid: 'GCLID_TAREK_001',
      tier: CustomerTier.NEW,
      totalSpentEgp: 0,
      lastProductName: null,
      refillDueDate: null,
      whatsappMarketingOptIn: true,
      chatwootStatus: 'open',
      labels: ['google-ads-lead'],
      order: null,
      starterMessages: [],
    },
    {
      seedKey: 'scene2_mahmoud',
      showcaseKey: 'scene2_mahmoud',
      isDemoShowcase: true,
      fullName: 'كابتن محمود سامي',
      phone: '+201001110002',
      city: 'Cairo',
      address: 'المعادي - شارع 9',
      adSource: 'Google Ads - Whey Isolate',
      gclid: null,
      tier: CustomerTier.REPEAT,
      totalSpentEgp: 3400,
      lastProductName: 'Whey Protein Isolate 2kg',
      refillDueDate: addDays(now, 64),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['google-ads-lead'],
      order: {
        easyOrdersId: 'EO-88310',
        productSku: 'WHEY-ISO-2KG',
        quantity: 1,
        subtotalEgp: 3400,
        discountEgp: 0,
        shippingFeeEgp: 0,
        totalEgp: 3400,
        source: 'WHATSAPP_AI',
        status: OrderStatus.SHIPPED,
        adsConversionStatus: AdsConversionStatus.NOT_APPLICABLE,
        isRefillOrder: false,
        wasCodRescued: false,
        deliveredDaysAgo: null,
        trackingNo: 'JNT-EG-7741029',
        shipmentStatus: ShipmentStatus.OUT_FOR_DELIVERY,
        shipmentEventCode: 'OUT_FOR_DELIVERY',
        shipmentEventDescription: 'Shipment out for delivery with J&T courier in Maadi',
      },
      starterMessages: [
        {
          messageType: 'incoming',
          content: 'تمام يا كابتن تم تأكيد طلب الواي بروتين، مستني المندوب النهاردة.',
        },
        {
          messageType: 'outgoing',
          content: 'أهلا بيك يا كابتن محمود! طلبك EO-88310 خرج للتوصيل مع J&T Express والشحن مجاني.',
        },
      ],
    },
    {
      seedKey: 'scene3_ahmed',
      showcaseKey: 'scene3_ahmed',
      isDemoShowcase: true,
      fullName: 'كابتن أحمد حسن',
      phone: '+201001110003',
      city: 'Giza',
      address: 'الشيخ زايد - الحي الرابع',
      adSource: 'Google Ads - Creatine Search',
      gclid: 'GCLID_AHMED_003',
      tier: CustomerTier.VIP,
      totalSpentEgp: 1010,
      lastProductName: 'Creatine Monohydrate 300g',
      refillDueDate: daysAhead2,
      whatsappMarketingOptIn: true,
      chatwootStatus: 'open',
      labels: ['refill-due-48h', 'vip', 'google-ads-lead'],
      order: {
        easyOrdersId: 'EO-81055',
        productSku: 'CREATINE-60',
        quantity: 1,
        subtotalEgp: 950,
        discountEgp: 0,
        shippingFeeEgp: 60,
        totalEgp: 1010,
        source: 'WHATSAPP_AI',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.SENT_CASH_COLLECTED,
        isRefillOrder: false,
        wasCodRescued: false,
        deliveredDaysAgo: 58,
        trackingNo: 'JNT-EG-7710055',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in Sheikh Zayed, Giza',
        googleAdsLog: {
          conversionName: 'COD_Cash_Collected',
          valueEgp: 1010,
          status: GoogleAdsLogStatus.MOCK_SENT,
        },
      },
      starterMessages: [
        {
          messageType: 'incoming',
          content: 'الاوردر وصل والتغليف ممتاز تسلم يا كابتن.',
        },
        {
          messageType: 'outgoing',
          content: 'ألف هنا يا كابتن أحمد! بالتوفيق في التمرين، وهنفكرك قبل ما الكرياتين يخلص بيومين.',
        },
      ],
    },
    {
      seedKey: 'bg_youssef',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'يوسف عبد الرحمن',
      phone: '+201001110004',
      city: 'Cairo',
      address: 'التجمع الخامس - النرجس',
      adSource: 'Instagram Reels',
      gclid: null,
      tier: CustomerTier.VIP,
      totalSpentEgp: 3400,
      lastProductName: 'Whey Protein Isolate 2kg',
      refillDueDate: addDays(now, 14),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['jnt-delivered', 'vip'],
      order: {
        easyOrdersId: 'EO-84201',
        productSku: 'WHEY-ISO-2KG',
        quantity: 1,
        subtotalEgp: 3400,
        discountEgp: 0,
        shippingFeeEgp: 0,
        totalEgp: 3400,
        source: 'EASYORDERS_WEB',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.NOT_APPLICABLE,
        isRefillOrder: false,
        wasCodRescued: false,
        deliveredDaysAgo: 50,
        trackingNo: 'JNT-EG-7714201',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in New Cairo',
      },
      starterMessages: [
        { messageType: 'incoming', content: 'الشحنة وصلت تسلم يا كابتن، الطعم تحفة.' },
        { messageType: 'outgoing', content: 'نورتنا يا يوسف! تحت أمرك في أي وقت.' },
      ],
    },
    {
      seedKey: 'bg_karim',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'كريم ناصر',
      phone: '+201001110005',
      city: 'Alexandria',
      address: 'سموحة - شارع فوزي معاذ',
      adSource: 'Google Ads - Whey Search',
      gclid: 'GCLID_KARIM_005',
      tier: CustomerTier.REPEAT,
      totalSpentEgp: 1010,
      lastProductName: 'Creatine Monohydrate 300g',
      refillDueDate: addDays(now, 3),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['jnt-delivered', 'refill-due-48h', 'google-ads-lead'],
      order: {
        easyOrdersId: 'EO-84312',
        productSku: 'CREATINE-60',
        quantity: 1,
        subtotalEgp: 950,
        discountEgp: 0,
        shippingFeeEgp: 60,
        totalEgp: 1010,
        source: 'AUTO_REFILL',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.SENT_CASH_COLLECTED,
        isRefillOrder: true,
        wasCodRescued: false,
        deliveredDaysAgo: 57,
        trackingNo: 'JNT-EG-7714312',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in Smouha, Alexandria',
        googleAdsLog: {
          conversionName: 'COD_Cash_Collected',
          valueEgp: 1010,
          status: GoogleAdsLogStatus.MOCK_SENT,
        },
      },
      starterMessages: [
        { messageType: 'incoming', content: 'الواي طعم الشيكولاتة موجود حاليا؟' },
        { messageType: 'outgoing', content: 'أيوة يا كابتن كريم متوفر حاليا في المخزن بسعر 3,400 جنيه وشحن مجاني.' },
      ],
    },
    {
      seedKey: 'bg_omar',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'عمر فتحي',
      phone: '+201001110006',
      city: 'Giza',
      address: 'الدقي - ميدان المساحة',
      adSource: 'Organic WhatsApp',
      gclid: null,
      tier: CustomerTier.VIP,
      totalSpentEgp: 1010,
      lastProductName: 'Creatine Monohydrate 300g',
      refillDueDate: addDays(now, 30),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['auto-reordered', 'jnt-delivered', 'vip'],
      order: {
        easyOrdersId: 'EO-84509',
        productSku: 'CREATINE-60',
        quantity: 1,
        subtotalEgp: 950,
        discountEgp: 0,
        shippingFeeEgp: 60,
        totalEgp: 1010,
        source: 'AUTO_REFILL',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.NOT_APPLICABLE,
        isRefillOrder: true,
        wasCodRescued: false,
        deliveredDaysAgo: 30,
        trackingNo: 'JNT-EG-7714509',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in Dokki, Giza',
      },
      starterMessages: [
        { messageType: 'incoming', content: 'ممكن تكررلي نفس أوردر الكرياتين على نفس العنوان؟' },
        { messageType: 'outgoing', content: 'تم تأكيد إعادة الطلب يا كابتن عمر وهيوصلك خلال 48 ساعة.' },
      ],
    },
    {
      seedKey: 'bg_hassan',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'حسن الشناوي',
      phone: '+201001110007',
      city: 'Mansoura',
      address: 'حي الجامعة - شارع قناة السويس',
      adSource: 'Facebook Ads - Cutting',
      gclid: null,
      tier: CustomerTier.NEW,
      totalSpentEgp: 740,
      lastProductName: 'L-Carnitine Liquid 3000mg',
      refillDueDate: addDays(now, 12),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['jnt-delivered'],
      order: {
        easyOrdersId: 'EO-84618',
        productSku: 'LCARNITINE-LIQ',
        quantity: 1,
        subtotalEgp: 680,
        discountEgp: 0,
        shippingFeeEgp: 60,
        totalEgp: 740,
        source: 'EASYORDERS_WEB',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.NOT_APPLICABLE,
        isRefillOrder: false,
        wasCodRescued: false,
        deliveredDaysAgo: 19,
        trackingNo: 'JNT-EG-7714618',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in Mansoura',
      },
      starterMessages: [
        { messageType: 'incoming', content: 'إل-كارنيتين بيتاخد قبل التمرين بنص ساعة؟' },
        { messageType: 'outgoing', content: 'تمام يا حسن، جرعة واحدة قبل الكارديو أو التمرين بـ 30 دقيقة.' },
      ],
    },
    {
      seedKey: 'bg_mohamed_ali',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'محمد علي إبراهيم',
      phone: '+201001110008',
      city: 'Cairo',
      address: 'مصر الجديدة - الكوربة',
      adSource: 'Google Ads - Preworkout',
      gclid: 'GCLID_MALI_008',
      tier: CustomerTier.REPEAT,
      totalSpentEgp: 940,
      lastProductName: 'Pre-Workout Explosive',
      refillDueDate: addDays(now, 9),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['auto-reordered', 'jnt-delivered', 'google-ads-lead'],
      order: {
        easyOrdersId: 'EO-84777',
        productSku: 'PREWORKOUT-30',
        quantity: 1,
        subtotalEgp: 1100,
        discountEgp: 220,
        shippingFeeEgp: 60,
        totalEgp: 940,
        source: 'AUTO_REFILL',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.SENT_CASH_COLLECTED,
        isRefillOrder: true,
        wasCodRescued: false,
        deliveredDaysAgo: 21,
        trackingNo: 'JNT-EG-7714777',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in Heliopolis, Cairo',
        googleAdsLog: {
          conversionName: 'COD_Cash_Collected',
          valueEgp: 940,
          status: GoogleAdsLogStatus.MOCK_SENT,
        },
      },
      starterMessages: [
        { messageType: 'incoming', content: 'عرض البري وورك أوت وصلني وفرق جدا في التمرين.' },
        { messageType: 'outgoing', content: 'سعيد جدا إن التجربة عجبتك يا كابتن محمد!' },
      ],
    },
    {
      seedKey: 'bg_salma',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'سلمى خالد',
      phone: '+201001110009',
      city: 'Cairo',
      address: 'الزمالك - شارع 26 يوليو',
      adSource: 'Instagram Story',
      gclid: null,
      tier: CustomerTier.REPEAT,
      totalSpentEgp: 810,
      lastProductName: 'Stim-Free Pump & Electrolytes',
      refillDueDate: addDays(now, 15),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['jnt-delivered'],
      order: {
        easyOrdersId: 'EO-84888',
        productSku: 'STIMFREE-PUMP',
        quantity: 1,
        subtotalEgp: 750,
        discountEgp: 0,
        shippingFeeEgp: 60,
        totalEgp: 810,
        source: 'WHATSAPP_AI',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.NOT_APPLICABLE,
        isRefillOrder: false,
        wasCodRescued: false,
        deliveredDaysAgo: 15,
        trackingNo: 'JNT-EG-7714888',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in Zamalek, Cairo',
      },
      starterMessages: [
        { messageType: 'incoming', content: 'ممتاز إن البامب بدون كافيين عشان بتمرن بالليل.' },
        { messageType: 'outgoing', content: 'بالظبط يا سلمى، مناسب جدا للتمرين المسائي بدون أرق.' },
      ],
    },
    {
      seedKey: 'bg_khaled',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'خالد مصطفى',
      phone: '+201001110010',
      city: 'Tanta',
      address: 'شارع البحر - أمام الاستاد',
      adSource: 'Google Ads - Creatine Search',
      gclid: 'GCLID_KHALED_010',
      tier: CustomerTier.VIP,
      totalSpentEgp: 3400,
      lastProductName: 'Whey Protein Isolate 2kg',
      refillDueDate: addDays(now, 22),
      whatsappMarketingOptIn: true,
      chatwootStatus: 'resolved',
      labels: ['vip', 'jnt-delivered', 'saved-return', 'google-ads-lead'],
      order: {
        easyOrdersId: 'EO-84910',
        productSku: 'WHEY-ISO-2KG',
        quantity: 1,
        subtotalEgp: 3400,
        discountEgp: 0,
        shippingFeeEgp: 0,
        totalEgp: 3400,
        source: 'WHATSAPP_AI',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.SENT_CASH_COLLECTED,
        isRefillOrder: false,
        wasCodRescued: true,
        deliveredDaysAgo: 44,
        trackingNo: 'JNT-EG-7714910',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Rescheduled and delivered COD in Tanta',
        googleAdsLog: {
          conversionName: 'COD_Cash_Collected',
          valueEgp: 3400,
          status: GoogleAdsLogStatus.MOCK_SENT,
        },
      },
      starterMessages: [
        { messageType: 'incoming', content: 'شكرا إنكم عدلتوا ميعاد المندوب، الأوردر وصل.' },
        { messageType: 'outgoing', content: 'العفو يا كابتن خالد، دايما تحت أمرك.' },
      ],
    },
    {
      seedKey: 'bg_mostafa',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'مصطفى جمال',
      phone: '+201001110011',
      city: 'Giza',
      address: 'المهندسين - شارع شهاب',
      adSource: 'TikTok Video',
      gclid: null,
      tier: CustomerTier.NEW,
      totalSpentEgp: 0,
      lastProductName: null,
      refillDueDate: null,
      whatsappMarketingOptIn: true,
      chatwootStatus: 'open',
      labels: [],
      order: null,
      starterMessages: [
        { messageType: 'incoming', content: 'الشحن للمهندسين بكام وبياخد كام يوم؟' },
        { messageType: 'outgoing', content: 'الشحن للجيزة 60 جنيه وبيوصل خلال يومين، ومجاني فوق 2,500 جنيه.' },
      ],
    },
    {
      seedKey: 'bg_ramy',
      showcaseKey: null,
      isDemoShowcase: false,
      fullName: 'رامي سعيد',
      phone: '+201001110012',
      city: 'Alexandria',
      address: 'سيدي جابر - طريق الحرية',
      adSource: 'Google Ads - Cutting Stack',
      gclid: 'GCLID_RAMY_012',
      tier: CustomerTier.REPEAT,
      totalSpentEgp: 1010,
      lastProductName: 'Creatine Monohydrate 300g',
      refillDueDate: daysAhead2,
      whatsappMarketingOptIn: false,
      chatwootStatus: 'resolved',
      labels: ['refill-due-48h', 'jnt-delivered', 'google-ads-lead'],
      order: {
        easyOrdersId: 'EO-85020',
        productSku: 'CREATINE-60',
        quantity: 1,
        subtotalEgp: 950,
        discountEgp: 0,
        shippingFeeEgp: 60,
        totalEgp: 1010,
        source: 'WHATSAPP_AI',
        status: OrderStatus.DELIVERED,
        adsConversionStatus: AdsConversionStatus.SENT_CASH_COLLECTED,
        isRefillOrder: false,
        wasCodRescued: false,
        deliveredDaysAgo: 58,
        trackingNo: 'JNT-EG-7715020',
        shipmentStatus: ShipmentStatus.DELIVERED_CASH_COLLECTED,
        shipmentEventCode: 'DELIVERED_CASH_COLLECTED',
        shipmentEventDescription: 'Delivered and COD collected in Sidi Gaber, Alexandria',
        googleAdsLog: {
          conversionName: 'COD_Cash_Collected',
          valueEgp: 1010,
          status: GoogleAdsLogStatus.MOCK_SENT,
        },
      },
      starterMessages: [
        { messageType: 'incoming', content: 'بصراحة الكرياتين فرق معايا جدا في التمرين.' },
        { messageType: 'outgoing', content: 'مبسوطين بالنتيجة يا رامي! استمر يا بطل.' },
      ],
    },
  ];
}

function getChatwootConfigFromEnv(): ChatwootConfig | null {
  const baseUrl = (process.env.CHATWOOT_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const accountIdRaw = (process.env.CHATWOOT_ACCOUNT_ID ?? '1').trim();
  const inboxIdRaw = (process.env.CHATWOOT_INBOX_ID ?? '1').trim();
  const apiToken = (process.env.CHATWOOT_API_TOKEN ?? '').trim();

  if (!baseUrl || !apiToken || apiToken.startsWith('replace_with_')) {
    return null;
  }

  const accountId = Number(accountIdRaw);
  const inboxId = Number(inboxIdRaw);
  if (!Number.isInteger(accountId) || accountId <= 0) {
    throw new Error(`Invalid CHATWOOT_ACCOUNT_ID: "${accountIdRaw}"`);
  }
  if (!Number.isInteger(inboxId) || inboxId <= 0) {
    throw new Error(`Invalid CHATWOOT_INBOX_ID: "${inboxIdRaw}"`);
  }

  return { baseUrl, accountId, inboxId, apiToken };
}

class ChatwootSeedClient {
  private readonly apiBase: string;

  constructor(private readonly config: ChatwootConfig) {
    this.apiBase = `${config.baseUrl}/api/v1/accounts/${config.accountId}`;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT',
    endpoint: string,
    body?: Record<string, unknown>
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${this.apiBase}${endpoint}`, {
        method,
        headers: {
          api_access_token: this.config.apiToken,
          'Content-Type': 'application/json',
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Chatwoot API ${method} ${endpoint} failed (${response.status}): ${text}`);
      }

      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async ensureCustomAttributes(): Promise<void> {
    const existing = await this.request<ChatwootAttributeResponse[]>(
      'GET',
      '/custom_attribute_definitions'
    );
    const existingKeys = new Set(
      existing.map((attr) => `${attr.attribute_model}:${attr.attribute_key}`)
    );

    let createdCount = 0;
    for (const spec of CANONICAL_ATTRIBUTES) {
      const key = `${spec.attributeModel}:${spec.attributeKey}`;
      if (existingKeys.has(key)) {
        continue;
      }
      await this.request<ChatwootAttributeResponse>('POST', '/custom_attribute_definitions', {
        attribute_display_name: spec.attributeDisplayName,
        attribute_key: spec.attributeKey,
        attribute_model: spec.attributeModel,
        attribute_display_type: spec.attributeDisplayType,
      });
      createdCount += 1;
    }

    console.log(
      `Chatwoot custom attributes ready (${createdCount} created, ${CANONICAL_ATTRIBUTES.length - createdCount} existing).`
    );
  }

  async ensureLabels(): Promise<void> {
    const response = await this.request<ChatwootPayloadWrapper<ChatwootLabelResponse[]> | ChatwootLabelResponse[]>(
      'GET',
      '/labels'
    );
    const list = Array.isArray(response) ? response : (response.payload ?? []);
    const existingTitles = new Set(list.map((label) => label.title));

    let createdCount = 0;
    for (const label of CANONICAL_LABELS) {
      if (existingTitles.has(label.title)) {
        continue;
      }
      await this.request<ChatwootLabelResponse>('POST', '/labels', {
        title: label.title,
        description: label.description,
        color: label.color,
        show_on_sidebar: label.showOnSidebar,
      });
      createdCount += 1;
    }

    console.log(
      `Chatwoot labels ready (${createdCount} created, ${CANONICAL_LABELS.length - createdCount} existing).`
    );
  }

  async ensureContact(seed: CustomerSeed): Promise<number> {
    const searchQuery = encodeURIComponent(seed.phone);
    const searchResp = await this.request<ChatwootPayloadWrapper<ChatwootContactResponse[]>>(
      'GET',
      `/contacts/search?q=${searchQuery}`
    );
    const matches = searchResp.payload ?? [];
    const existing = matches.find((c) => c.phone_number === seed.phone);

    const customAttributes: Record<string, string | number | null> = {
      ad_source: seed.adSource ?? '',
      total_spent: seed.totalSpentEgp,
      last_product: seed.lastProductName ?? '',
      refill_due_date: seed.refillDueDate ? seed.refillDueDate.toISOString().slice(0, 10) : null,
    };

    if (existing) {
      await this.request<unknown>('PUT', `/contacts/${existing.id}`, {
        name: seed.fullName,
        custom_attributes: customAttributes,
      });
      return existing.id;
    }

    const created = await this.request<{ payload?: { contact?: ChatwootContactResponse } } & ChatwootContactResponse>(
      'POST',
      '/contacts',
      {
        inbox_id: this.config.inboxId,
        name: seed.fullName,
        phone_number: seed.phone,
        custom_attributes: customAttributes,
      }
    );

    const contactId = created.payload?.contact?.id ?? created.id;
    if (typeof contactId !== 'number') {
      throw new Error(`Chatwoot did not return a contact ID for ${seed.fullName} (${seed.phone}).`);
    }
    return contactId;
  }

  async ensureConversation(contactId: number, seed: CustomerSeed): Promise<number> {
    const existingResp = await this.request<ChatwootPayloadWrapper<ChatwootConversationResponse[]>>(
      'GET',
      `/contacts/${contactId}/conversations`
    );
    const conversations = existingResp.payload ?? [];
    const existing = conversations.find((conv) => conv.inbox_id === this.config.inboxId);

    const convCustomAttrs: Record<string, string> = {
      easyorders_id: seed.order?.easyOrdersId ?? '',
      jnt_tracking_no: seed.order?.trackingNo ?? '',
      shipping_status: seed.order?.shipmentStatus ?? '',
      ads_conversion_status: seed.order?.adsConversionStatus ?? '',
    };

    let conversationId: number;
    if (existing) {
      conversationId = existing.id;
      await this.request<unknown>('POST', `/conversations/${conversationId}/custom_attributes`, {
        custom_attributes: convCustomAttrs,
      });
    } else {
      const created = await this.request<ChatwootConversationResponse>('POST', '/conversations', {
        source_id: seed.phone,
        inbox_id: this.config.inboxId,
        contact_id: contactId,
        status: seed.chatwootStatus,
        custom_attributes: convCustomAttrs,
      });
      conversationId = created.id;
    }

    await this.request<unknown>('POST', `/conversations/${conversationId}/labels`, {
      labels: seed.labels,
    });

    await this.request<unknown>('POST', `/conversations/${conversationId}/toggle_status`, {
      status: seed.chatwootStatus,
    });

    if (seed.starterMessages.length > 0) {
      const msgResp = await this.request<ChatwootPayloadWrapper<ChatwootMessageResponse[]>>(
        'GET',
        `/conversations/${conversationId}/messages`
      );
      const existingMessages = msgResp.payload ?? [];
      if (existingMessages.length === 0) {
        for (const msg of seed.starterMessages) {
          await this.request<ChatwootMessageResponse>('POST', `/conversations/${conversationId}/messages`, {
            content: msg.content,
            message_type: msg.messageType,
            private: false,
          });
        }
      }
    }

    return conversationId;
  }
}

async function seedDatabase(
  prisma: PrismaClient,
  customerSeeds: readonly CustomerSeed[],
  now: Date
): Promise<Map<string, string>> {
  const productIdsBySku = new Map<string, string>();
  const batchIdsByCode = new Map<string, string>();

  for (const product of PRODUCT_SEEDS) {
    const dbProduct = await prisma.product.upsert({
      where: { sku: product.sku },
      create: {
        sku: product.sku,
        easyOrdersProductId: product.easyOrdersProductId,
        nameEn: product.nameEn,
        nameAr: product.nameAr,
        category: product.category,
        goalTags: product.goalTags,
        containsCaffeine: product.containsCaffeine,
        servingsCount: product.servingsCount,
        dailyDosageServings: product.dailyDosageServings,
        priceEgp: new Prisma.Decimal(product.priceEgp),
        isActive: true,
      },
      update: {
        easyOrdersProductId: product.easyOrdersProductId,
        nameEn: product.nameEn,
        nameAr: product.nameAr,
        category: product.category,
        goalTags: product.goalTags,
        containsCaffeine: product.containsCaffeine,
        servingsCount: product.servingsCount,
        dailyDosageServings: product.dailyDosageServings,
        priceEgp: new Prisma.Decimal(product.priceEgp),
        isActive: true,
      },
    });
    productIdsBySku.set(product.sku, dbProduct.id);

    const expiryDate = addDays(now, product.expiresInDays);
    const dbBatch = await prisma.inventoryBatch.upsert({
      where: { batchCode: product.batchCode },
      create: {
        productId: dbProduct.id,
        batchCode: product.batchCode,
        quantityInitial: product.quantityInitial,
        quantityAvailable: product.quantityAvailable,
        expiryDate,
        clearanceDiscountPct: product.clearanceDiscountPct,
        isFefoClearanceActive: product.isFefoClearanceActive,
      },
      update: {
        productId: dbProduct.id,
        quantityInitial: product.quantityInitial,
        quantityAvailable: product.quantityAvailable,
        expiryDate,
        clearanceDiscountPct: product.clearanceDiscountPct,
        isFefoClearanceActive: product.isFefoClearanceActive,
      },
    });
    batchIdsByCode.set(product.batchCode, dbBatch.id);
  }

  await prisma.businessKpiSnapshot.upsert({
    where: { id: 'global' },
    create: {
      id: 'global',
      autoRefillRevenueEgp: new Prisma.Decimal(18400),
      jntReturnsRescuedCount: 7,
      googleAdsSyncedCount: 24,
      googleAdsSyncedRevenueEgp: new Prisma.Decimal(41200),
    },
    update: {
      autoRefillRevenueEgp: new Prisma.Decimal(18400),
      jntReturnsRescuedCount: 7,
      googleAdsSyncedCount: 24,
      googleAdsSyncedRevenueEgp: new Prisma.Decimal(41200),
    },
  });

  const fefoPreworkoutBatchId = batchIdsByCode.get('B-PW-FEFO') ?? null;
  const customerIdsBySeedKey = new Map<string, string>();

  for (const seed of customerSeeds) {
    const customer = await prisma.customer.upsert({
      where: { phone: seed.phone },
      create: {
        fullName: seed.fullName,
        phone: seed.phone,
        city: seed.city,
        address: seed.address,
        adSource: seed.adSource,
        gclid: seed.gclid,
        whatsappMarketingOptIn: seed.whatsappMarketingOptIn,
        tier: seed.tier,
        totalSpentEgp: new Prisma.Decimal(seed.totalSpentEgp),
        lastProductName: seed.lastProductName,
        nextRefillDueDate: seed.refillDueDate,
        isDemoShowcase: seed.isDemoShowcase,
        showcaseKey: seed.showcaseKey,
      },
      update: {
        fullName: seed.fullName,
        city: seed.city,
        address: seed.address,
        adSource: seed.adSource,
        gclid: seed.gclid,
        whatsappMarketingOptIn: seed.whatsappMarketingOptIn,
        tier: seed.tier,
        totalSpentEgp: new Prisma.Decimal(seed.totalSpentEgp),
        lastProductName: seed.lastProductName,
        nextRefillDueDate: seed.refillDueDate,
        isDemoShowcase: seed.isDemoShowcase,
        showcaseKey: seed.showcaseKey,
      },
    });
    customerIdsBySeedKey.set(seed.seedKey, customer.id);

    if (!seed.order) {
      continue;
    }

    const productId = productIdsBySku.get(seed.order.productSku);
    const productDef = PRODUCT_SEEDS.find((p) => p.sku === seed.order?.productSku);
    if (!productId || !productDef) {
      throw new Error(`Product SKU "${seed.order.productSku}" missing for customer "${seed.seedKey}".`);
    }

    const batchId = batchIdsByCode.get(productDef.batchCode);
    if (!batchId) {
      throw new Error(`Batch "${productDef.batchCode}" missing for product "${productDef.sku}".`);
    }

    const deliveredAt =
      seed.order.deliveredDaysAgo !== null ? subDays(now, seed.order.deliveredDaysAgo) : null;

    const order = await prisma.order.upsert({
      where: { easyOrdersId: seed.order.easyOrdersId },
      create: {
        easyOrdersId: seed.order.easyOrdersId,
        customerId: customer.id,
        status: seed.order.status,
        source: seed.order.source,
        subtotalEgp: new Prisma.Decimal(seed.order.subtotalEgp),
        discountEgp: new Prisma.Decimal(seed.order.discountEgp),
        shippingFeeEgp: new Prisma.Decimal(seed.order.shippingFeeEgp),
        totalEgp: new Prisma.Decimal(seed.order.totalEgp),
        checkoutUrl: `https://demo.easy-orders.net/orders/${seed.order.easyOrdersId}`,
        adsConversionStatus: seed.order.adsConversionStatus,
        isRefillOrder: seed.order.isRefillOrder,
        wasCodRescued: seed.order.wasCodRescued,
        deliveredAt,
        cashCollectedAt: deliveredAt,
      },
      update: {
        customerId: customer.id,
        status: seed.order.status,
        source: seed.order.source,
        subtotalEgp: new Prisma.Decimal(seed.order.subtotalEgp),
        discountEgp: new Prisma.Decimal(seed.order.discountEgp),
        shippingFeeEgp: new Prisma.Decimal(seed.order.shippingFeeEgp),
        totalEgp: new Prisma.Decimal(seed.order.totalEgp),
        checkoutUrl: `https://demo.easy-orders.net/orders/${seed.order.easyOrdersId}`,
        adsConversionStatus: seed.order.adsConversionStatus,
        isRefillOrder: seed.order.isRefillOrder,
        wasCodRescued: seed.order.wasCodRescued,
        deliveredAt,
        cashCollectedAt: deliveredAt,
      },
    });

    const discountPct =
      seed.order.subtotalEgp > 0
        ? Math.round((seed.order.discountEgp / seed.order.subtotalEgp) * 100)
        : 0;
    const lineTotalEgp = seed.order.subtotalEgp - seed.order.discountEgp;
    const itemId = `seed-item-${seed.order.easyOrdersId.toLowerCase()}`;

    await prisma.orderItem.upsert({
      where: { id: itemId },
      create: {
        id: itemId,
        orderId: order.id,
        productId,
        quantity: seed.order.quantity,
        unitPriceEgp: new Prisma.Decimal(productDef.priceEgp),
        discountPct,
        lineTotalEgp: new Prisma.Decimal(lineTotalEgp),
      },
      update: {
        orderId: order.id,
        productId,
        quantity: seed.order.quantity,
        unitPriceEgp: new Prisma.Decimal(productDef.priceEgp),
        discountPct,
        lineTotalEgp: new Prisma.Decimal(lineTotalEgp),
      },
    });

    await prisma.orderItemBatch.upsert({
      where: {
        orderItemId_inventoryBatchId: {
          orderItemId: itemId,
          inventoryBatchId: batchId,
        },
      },
      create: {
        orderItemId: itemId,
        inventoryBatchId: batchId,
        quantityAllocated: seed.order.quantity,
      },
      update: {
        quantityAllocated: seed.order.quantity,
      },
    });

    const movementId = `seed-mov-${seed.order.easyOrdersId.toLowerCase()}`;
    await prisma.inventoryMovement.upsert({
      where: { id: movementId },
      create: {
        id: movementId,
        batchId,
        orderId: order.id,
        deltaQty: -seed.order.quantity,
        reason: InventoryMovementReason.ALLOCATION,
      },
      update: {
        batchId,
        orderId: order.id,
        deltaQty: -seed.order.quantity,
        reason: InventoryMovementReason.ALLOCATION,
      },
    });

    const shipment = await prisma.shipment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        carrier: 'J&T Express',
        trackingNo: seed.order.trackingNo,
        status: seed.order.shipmentStatus,
        failureReason: null,
        rescheduledWindow: null,
        rescueAttempts: 0,
        codAmountEgp: new Prisma.Decimal(seed.order.totalEgp),
      },
      update: {
        trackingNo: seed.order.trackingNo,
        status: seed.order.shipmentStatus,
        failureReason: null,
        rescheduledWindow: null,
        rescueAttempts: 0,
        codAmountEgp: new Prisma.Decimal(seed.order.totalEgp),
      },
    });

    const eventId = `seed-evt-${seed.order.easyOrdersId.toLowerCase()}`;
    await prisma.shipmentEvent.upsert({
      where: { id: eventId },
      create: {
        id: eventId,
        shipmentId: shipment.id,
        eventCode: seed.order.shipmentEventCode,
        description: seed.order.shipmentEventDescription,
        occurredAt: deliveredAt ?? now,
      },
      update: {
        shipmentId: shipment.id,
        eventCode: seed.order.shipmentEventCode,
        description: seed.order.shipmentEventDescription,
        occurredAt: deliveredAt ?? now,
      },
    });

    if (seed.order.googleAdsLog && seed.gclid) {
      await prisma.googleAdsConversionLog.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          customerId: customer.id,
          gclid: seed.gclid,
          conversionName: seed.order.googleAdsLog.conversionName,
          valueEgp: new Prisma.Decimal(seed.order.googleAdsLog.valueEgp),
          currency: 'EGP',
          status: seed.order.googleAdsLog.status,
          sentAt: deliveredAt ?? now,
        },
        update: {
          customerId: customer.id,
          gclid: seed.gclid,
          conversionName: seed.order.googleAdsLog.conversionName,
          valueEgp: new Prisma.Decimal(seed.order.googleAdsLog.valueEgp),
          currency: 'EGP',
          status: seed.order.googleAdsLog.status,
          sentAt: deliveredAt ?? now,
        },
      });
    }

    if (seed.showcaseKey === 'scene3_ahmed' && deliveredAt) {
      const shippingBufferDays = seed.city === 'Cairo' || seed.city === 'Giza' ? 2 : 3;
      const cycleDays = Math.floor(productDef.servingsCount / productDef.dailyDosageServings);
      const expectedEmptyDate = addDays(deliveredAt, cycleDays);
      const triggerDate = subDays(expectedEmptyDate, shippingBufferDays);

      await prisma.refillSchedule.upsert({
        where: { id: 'seed-refill-scene3-ahmed' },
        create: {
          id: 'seed-refill-scene3-ahmed',
          customerId: customer.id,
          productId,
          sourceOrderId: order.id,
          servingsCount: productDef.servingsCount,
          shippingBufferDays,
          deliveredAt,
          expectedEmptyDate,
          triggerDate,
          status: RefillStatus.PENDING,
          reminderSentAt: null,
          upsellBatchId: fefoPreworkoutBatchId,
        },
        update: {
          customerId: customer.id,
          productId,
          sourceOrderId: order.id,
          servingsCount: productDef.servingsCount,
          shippingBufferDays,
          deliveredAt,
          expectedEmptyDate,
          triggerDate,
          status: RefillStatus.PENDING,
          reminderSentAt: null,
          upsellBatchId: fefoPreworkoutBatchId,
        },
      });
    }
  }

  console.log(
    `PostgreSQL seeded: ${PRODUCT_SEEDS.length} products/batches, ${customerSeeds.length} customers (3 showcase + 9 background), baseline KPI snapshot.`
  );
  return customerIdsBySeedKey;
}

async function seedChatwoot(
  prisma: PrismaClient,
  customerSeeds: readonly CustomerSeed[],
  customerIdsBySeedKey: Map<string, string>
): Promise<void> {
  const config = getChatwootConfigFromEnv();
  if (!config) {
    console.warn(
      'Chatwoot sync skipped: CHATWOOT_BASE_URL or CHATWOOT_API_TOKEN is missing or still set to a placeholder.'
    );
    console.warn(
      'Start Docker, create your API token in Chatwoot Profile Settings, update .env, and re-run: npm run seed'
    );
    return;
  }

  const client = new ChatwootSeedClient(config);

  try {
    await client.ensureCustomAttributes();
    await client.ensureLabels();

    let syncedContacts = 0;
    for (const seed of customerSeeds) {
      const customerId = customerIdsBySeedKey.get(seed.seedKey);
      if (!customerId) {
        continue;
      }

      const contactId = await client.ensureContact(seed);
      const conversationId = await client.ensureConversation(contactId, seed);

      await prisma.customer.update({
        where: { id: customerId },
        data: {
          chatwootContactId: contactId,
          chatwootConversationId: conversationId,
        },
      });
      syncedContacts += 1;
    }

    console.log(
      `Chatwoot synced: ${syncedContacts} contacts/conversations linked to PostgreSQL.`
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`Chatwoot is unreachable or rejected the request: ${message}`);
    console.warn('PostgreSQL seed completed successfully.');
    console.warn('Next steps:');
    console.warn('  1. Ensure Chatwoot is running: docker compose up -d');
    console.warn('  2. Verify CHATWOOT_BASE_URL, CHATWOOT_ACCOUNT_ID, CHATWOOT_INBOX_ID, and CHATWOOT_API_TOKEN in .env');
    console.warn('  3. Re-run: npm run seed (or use npm run seed -- --db-only for PostgreSQL only)');
  }
}

function printHelp(): void {
  console.log('Usage: npm run seed -- [options]');
  console.log('');
  console.log('Options:');
  console.log('  --db-only   Seed PostgreSQL only (skip Chatwoot API calls)');
  console.log('  --help, -h  Show this help message');
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.showHelp) {
    printHelp();
    return;
  }

  const prisma = new PrismaClient();
  const now = new Date();
  const customerSeeds = buildCustomerSeeds(now);

  try {
    const customerIdsBySeedKey = await seedDatabase(prisma, customerSeeds, now);
    if (options.dbOnly) {
      console.log('Flag --db-only enabled: skipped Chatwoot API sync.');
      return;
    }
    await seedChatwoot(prisma, customerSeeds, customerIdsBySeedKey);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed failed: ${message}`);
  process.exitCode = 1;
});
