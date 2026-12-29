import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

function loadRootEnvFile(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../.env'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, override: false });
      return;
    }
  }
}

loadRootEnvFile();

const booleanFromEnv = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value === undefined ? '' : value.trim()));

const PLACEHOLDER_EXACT_VALUES = new Set([
  'change_me_in_production',
  'local_dev_webhook_secret',
]);

function isPlaceholderSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) {
    return false;
  }
  return (
    PLACEHOLDER_EXACT_VALUES.has(normalized) ||
    normalized.startsWith('replace_with_')
  );
}

const rawEnvSchema = z.object({
  // Section A: Runtime mode and hybrid switches
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_MODE: z.enum(['demo', 'production']).default('demo'),
  DEMO_FALLBACK_MODE: booleanFromEnv.default(true),
  EASYORDERS_MODE: z.enum(['mock', 'live']).default('mock'),
  JNT_MODE: z.enum(['mock', 'live']).default('mock'),
  GOOGLE_ADS_MODE: z.enum(['mock', 'live']).default('mock'),

  // Section B: Core infra and Chatwoot
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DASHBOARD_APP_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
  DASHBOARD_ORIGIN: z.string().url().default('http://localhost:4001'),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:4001,http://localhost:3000'),
  VITE_CHATWOOT_BASE_URL: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z
    .string()
    .min(1)
    .default(
      'postgresql://app_user:app_secret@localhost:5433/supplements_automation?schema=public',
    ),
  REDIS_URL: z.string().min(1).default('redis://localhost:6380'),

  CHATWOOT_BASE_URL: z.string().url().default('http://localhost:3000'),
  CHATWOOT_ACCOUNT_ID: z.coerce.number().int().positive().default(1),
  CHATWOOT_INBOX_ID: z.coerce.number().int().positive().default(1),
  CHATWOOT_API_TOKEN: optionalString,
  CHATWOOT_WEBHOOK_SECRET: z.string().default('local_dev_webhook_secret'),
  CHATWOOT_POSTGRES_PASSWORD: optionalString,
  CHATWOOT_SECRET_KEY_BASE: optionalString,

  // Section C: Live AI and voice
  AI_PROVIDER: z.enum(['openrouter', 'openai', 'gemini']).default('openrouter'),
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_BASE_URL: z
    .string()
    .url()
    .default('https://openrouter.ai/api/v1'),
  OPENROUTER_MODEL: z.string().min(1).default('google/gemini-2.5-flash'),
  OPENAI_MODEL: z.string().min(1).default('gpt-4o-mini'),
  GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),

  VOICE_PROVIDER: z.enum(['gemini', 'openai']).default('gemini'),
  VOICE_GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  VOICE_OPENAI_MODEL: z.string().min(1).default('gpt-4o-mini-transcribe'),
  GEMINI_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,

  DEBOUNCE_WINDOW_MS: z.coerce.number().int().min(0).max(60000).default(2500),
  DEBOUNCE_MAX_WAIT_MS: z.coerce.number().int().min(0).max(120000).default(8000),

  // Section D: Live integrations
  EASYORDERS_API_URL: z
    .string()
    .url()
    .default('https://api.easy-orders.net/api/v1'),
  EASYORDERS_API_KEY: optionalString,
  EASYORDERS_WEBHOOK_SECRET: optionalString,

  JNT_API_URL: z.string().url().default('https://openapi.jtexpress.com.eg'),
  JNT_API_ACCOUNT: optionalString,
  JNT_PRIVATE_KEY: optionalString,
  JNT_CUSTOMER_CODE: optionalString,
  JNT_WEBHOOK_SECRET: optionalString,

  GOOGLE_ADS_DEVELOPER_TOKEN: optionalString,
  GOOGLE_ADS_CLIENT_ID: optionalString,
  GOOGLE_ADS_CLIENT_SECRET: optionalString,
  GOOGLE_ADS_REFRESH_TOKEN: optionalString,
  GOOGLE_ADS_CUSTOMER_ID: optionalString,
  GOOGLE_ADS_CONVERSION_ACTION_ID: optionalString,

  // Section E: Business rules and security
  STORE_BRAND_NAME: z.string().min(1).default('Iron Fuel Supplements'),
  DEFAULT_SHIPPING_FEE_EGP: z.coerce.number().finite().min(0).default(60),
  FREE_SHIPPING_THRESHOLD_EGP: z.coerce.number().finite().min(0).default(2500),
  DEFAULT_SHIPPING_BUFFER_DAYS: z.coerce.number().int().min(1).max(30).default(2),
  FEFO_MIN_SELLABLE_DAYS: z.coerce.number().int().min(0).max(365).default(14),
  FEFO_CLEARANCE_WINDOW_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(365)
    .default(60),
  FEFO_DEFAULT_DISCOUNT_PCT: z.coerce.number().int().min(0).max(90).default(20),
  DASHBOARD_API_SECRET: z.string().default('change_me_in_production'),
  BACKUP_ENCRYPTION_KEY: optionalString,
  BACKUP_S3_BUCKET: optionalString,
});

const envSchema = rawEnvSchema.superRefine((data, ctx) => {
  if (data.FEFO_CLEARANCE_WINDOW_DAYS <= data.FEFO_MIN_SELLABLE_DAYS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['FEFO_CLEARANCE_WINDOW_DAYS'],
      message: 'FEFO_CLEARANCE_WINDOW_DAYS must be greater than FEFO_MIN_SELLABLE_DAYS',
    });
  }

  if (data.APP_MODE !== 'production') {
    return;
  }

  if (data.DEMO_FALLBACK_MODE) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DEMO_FALLBACK_MODE'],
      message: 'DEMO_FALLBACK_MODE must be false when APP_MODE=production',
    });
  }

  const modeFlags: Array<[keyof typeof data, 'mock' | 'live']> = [
    ['EASYORDERS_MODE', data.EASYORDERS_MODE],
    ['JNT_MODE', data.JNT_MODE],
    ['GOOGLE_ADS_MODE', data.GOOGLE_ADS_MODE],
  ];
  for (const [key, value] of modeFlags) {
    if (value === 'mock') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `${String(key)} cannot be "mock" when APP_MODE=production`,
      });
    }
  }

  const requiredProductionSecrets: Array<[keyof typeof data, string]> = [
    ['CHATWOOT_API_TOKEN', data.CHATWOOT_API_TOKEN],
    ['CHATWOOT_WEBHOOK_SECRET', data.CHATWOOT_WEBHOOK_SECRET],
    ['DASHBOARD_API_SECRET', data.DASHBOARD_API_SECRET],
  ];
  for (const [key, value] of requiredProductionSecrets) {
    if (value.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `${String(key)} is required when APP_MODE=production`,
      });
    }
  }

  const secretFieldsToScan: Array<[keyof typeof data, string]> = [
    ['CHATWOOT_API_TOKEN', data.CHATWOOT_API_TOKEN],
    ['CHATWOOT_WEBHOOK_SECRET', data.CHATWOOT_WEBHOOK_SECRET],
    ['CHATWOOT_POSTGRES_PASSWORD', data.CHATWOOT_POSTGRES_PASSWORD],
    ['CHATWOOT_SECRET_KEY_BASE', data.CHATWOOT_SECRET_KEY_BASE],
    ['DASHBOARD_API_SECRET', data.DASHBOARD_API_SECRET],
    ['BACKUP_ENCRYPTION_KEY', data.BACKUP_ENCRYPTION_KEY],
    ['EASYORDERS_API_KEY', data.EASYORDERS_API_KEY],
    ['EASYORDERS_WEBHOOK_SECRET', data.EASYORDERS_WEBHOOK_SECRET],
    ['JNT_PRIVATE_KEY', data.JNT_PRIVATE_KEY],
    ['JNT_WEBHOOK_SECRET', data.JNT_WEBHOOK_SECRET],
    ['GOOGLE_ADS_DEVELOPER_TOKEN', data.GOOGLE_ADS_DEVELOPER_TOKEN],
    ['GOOGLE_ADS_CLIENT_SECRET', data.GOOGLE_ADS_CLIENT_SECRET],
    ['GOOGLE_ADS_REFRESH_TOKEN', data.GOOGLE_ADS_REFRESH_TOKEN],
    ['OPENROUTER_API_KEY', data.OPENROUTER_API_KEY],
    ['GEMINI_API_KEY', data.GEMINI_API_KEY],
    ['OPENAI_API_KEY', data.OPENAI_API_KEY],
  ];
  for (const [key, value] of secretFieldsToScan) {
    if (isPlaceholderSecret(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `${String(key)} contains a placeholder value forbidden in production`,
      });
    }
  }
});

export type Env = z.infer<typeof envSchema> & {
  corsAllowedOrigins: string[];
};

export function parseEnv(input: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  const corsAllowedOrigins = result.data.CORS_ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return {
    ...result.data,
    corsAllowedOrigins,
  };
}

export const env: Env = parseEnv(process.env);
