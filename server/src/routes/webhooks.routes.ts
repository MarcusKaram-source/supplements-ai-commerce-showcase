import { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { AppContainer } from '../config/container.js';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import {
  JntWebhookPayloadSchema,
  processJntWebhook,
} from '../domain/shipping/jnt.service.js';
import { sseHub } from '../sse/hub.js';
import { UnauthorizedError, ValidationError } from '../utils/errors.js';
import { verifyHmacSha256Signature } from '../utils/hmac.js';
import { logger } from '../utils/logger.js';
import { assertAllowedChatwootOrigin } from '../utils/safeUrl.js';

const ChatwootAttachmentSchema = z.object({
  id: z.number(),
  file_type: z.enum(['image', 'audio', 'video', 'file', 'location', 'fallback']),
  data_url: z.string().url(),
  content_type: z.string().optional(),
});

const ChatwootMessageCreatedSchema = z.object({
  event: z.literal('message_created'),
  id: z.number(),
  content: z.string().nullable().default(''),
  message_type: z.union([
    z.enum(['incoming', 'outgoing', 'activity', 'template']),
    z.number(),
  ]),
  private: z.boolean(),
  created_at: z.union([z.string(), z.number()]),
  attachments: z.array(ChatwootAttachmentSchema).optional().default([]),
  conversation: z.object({
    id: z.number(),
    status: z.enum(['open', 'resolved', 'pending', 'snoozed']),
    labels: z.array(z.string()).optional().default([]),
    custom_attributes: z.record(z.unknown()).optional().default({}),
  }),
  sender: z
    .object({
      id: z.number(),
      type: z.string().optional(),
      name: z.string().optional(),
      phone_number: z.string().optional(),
    })
    .optional(),
});

const ChatwootStatusChangedSchema = z.object({
  event: z.literal('conversation_status_changed'),
  id: z.number(),
  status: z.enum(['open', 'resolved', 'pending', 'snoozed']),
  changed_at: z.string().optional(),
  custom_attributes: z.record(z.unknown()).optional().default({}),
  labels: z.array(z.string()).optional().default([]),
});

const ChatwootWebhookSchema = z.union([
  ChatwootMessageCreatedSchema,
  ChatwootStatusChangedSchema,
]);

const EasyOrdersMockWebhookSchema = z.object({
  event: z.string().min(1),
  order_id: z.string().min(1),
  customer: z.object({
    name: z.string().min(1),
    phone: z.string().min(1),
    city: z.string().optional(),
    address: z.string().optional(),
  }),
  items: z
    .array(
      z.object({
        sku: z.string().min(1),
        qty: z.number().int().positive(),
        unit_price: z.number().positive(),
      }),
    )
    .min(1),
  total_cost: z.number().positive(),
  utm_source: z.string().optional(),
  gclid: z.string().optional(),
});

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

function isIncomingMessage(messageType: string | number): boolean {
  return messageType === 'incoming' || messageType === 0;
}

function isUniqueError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

async function downloadAudioFromChatwoot(dataUrl: string): Promise<Buffer> {
  const safeUrl = assertAllowedChatwootOrigin(dataUrl);
  const response = await fetch(safeUrl.toString(), {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Audio download failed with status ${response.status}`);
  }
  const contentLength = Number(response.headers.get('content-length') ?? 0);
  if (contentLength > MAX_AUDIO_BYTES) {
    throw new Error(`Audio attachment exceeds 10MB limit (${contentLength} bytes)`);
  }
  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_AUDIO_BYTES) {
    throw new Error(`Audio attachment exceeds 10MB limit (${arrayBuffer.byteLength} bytes)`);
  }
  return Buffer.from(arrayBuffer);
}

export function createWebhookRoutes(container: AppContainer): FastifyPluginAsync {
  return async (app) => {
    app.post('/webhooks/chatwoot', async (request, reply) => {
      const signatureHeader = request.headers['x-chatwoot-signature'];
      const timestampHeader = request.headers['x-chatwoot-timestamp'];
      const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

      if (typeof signatureHeader === 'string' || env.APP_MODE === 'production') {
        const check = verifyHmacSha256Signature({
          rawBody,
          secret: env.CHATWOOT_WEBHOOK_SECRET,
          signatureHeader: typeof signatureHeader === 'string' ? signatureHeader : undefined,
          timestampHeader: typeof timestampHeader === 'string' ? timestampHeader : undefined,
        });
        if (!check.valid) {
          throw new UnauthorizedError(
            'INVALID_SIGNATURE',
            'Webhook HMAC signature verification failed or timestamp expired',
            { reason: check.reason },
          );
        }
      }

      const parsed = ChatwootWebhookSchema.safeParse(request.body);
      if (!parsed.success) {
        const maybeEvent =
          typeof request.body === 'object' &&
          request.body !== null &&
          'event' in request.body
            ? String((request.body as { event?: unknown }).event)
            : 'unknown';
        logger.debug({ event: maybeEvent }, 'Ignoring unsupported Chatwoot webhook event');
        return reply.code(200).send({ ok: true, ignored: true, event: maybeEvent });
      }

      const payload = parsed.data;
      if (payload.event === 'conversation_status_changed') {
        sseHub.emit('customer_updated', {
          chatwootConversationId: payload.id,
          reason: `conversation_${payload.status}`,
        });
        return reply.code(200).send({ ok: true, handled: 'conversation_status_changed' });
      }

      // CRITICAL LOOP PREVENTION: strictly accept only public incoming messages.
      if (!isIncomingMessage(payload.message_type) || payload.private !== false) {
        return reply.code(200).send({
          ok: true,
          ignored: true,
          reason: 'loop_prevention',
        });
      }

      // Pause AI when conversation carries human-handoff label.
      if (payload.conversation.labels.includes('human-handoff')) {
        return reply.code(200).send({
          ok: true,
          ignored: true,
          reason: 'human_handoff_active',
        });
      }

      const dedupeKey = `cw_msg_${payload.id}`;
      try {
        await prisma.processedWebhook.create({
          data: { id: dedupeKey, source: 'chatwoot' },
        });
      } catch (err) {
        if (isUniqueError(err)) {
          return reply.code(200).send({ ok: true, deduplicated: true });
        }
        throw err;
      }

      const customer = await prisma.customer.findFirst({
        where: { chatwootConversationId: payload.conversation.id },
      });

      if (!customer) {
        return reply.code(200).send({
          ok: true,
          ignored: true,
          reason: 'unknown_conversation',
        });
      }

      // Process async after fast webhook ACK (< 2s contract).
      const messageText = payload.content ?? '';
      const audioAttachment = payload.attachments.find(
        (att) =>
          att.file_type === 'audio' ||
          (att.content_type !== undefined && att.content_type.startsWith('audio/')),
      );

      setImmediate(async () => {
        try {
          let effectiveText = messageText.trim();
          let isVoiceTranscript = false;

          if (audioAttachment) {
            const audioBuffer = await downloadAudioFromChatwoot(audioAttachment.data_url);
            const transcription = await container.voiceTranscriber.transcribe({
              audioBuffer,
              filename: `voice-${audioAttachment.id}.ogg`,
              contentType: audioAttachment.content_type ?? 'audio/ogg',
            });
            effectiveText = transcription.transcript;
            isVoiceTranscript = true;
            await container.chatwoot.sendPrivateNote(
              payload.conversation.id,
              `[Voice Note Transcribed - ${transcription.durationSeconds}s]\n"${transcription.transcript}"`,
            );
          }

          if (effectiveText.length === 0) {
            return;
          }

          const aiResult = await container.aiEngine.handleTurn({
            conversationId: payload.conversation.id,
            customerId: customer.id,
            messageText: effectiveText,
            isVoiceTranscript,
          });

          await container.chatwoot.sendPrivateNote(
            payload.conversation.id,
            aiResult.privateNoteSummary,
          );
          await container.chatwoot.sendMessage({
            conversationId: payload.conversation.id,
            content: aiResult.replyAr,
            messageType: 'outgoing',
            privateNote: false,
          });
          if (aiResult.labelsToAdd || aiResult.labelsToRemove) {
            await container.chatwoot.updateLabels(payload.conversation.id, {
              add: aiResult.labelsToAdd,
              remove: aiResult.labelsToRemove,
            });
          }
          if (aiResult.createdEasyOrdersId) {
            await container.chatwoot.updateConversationAttributes(
              payload.conversation.id,
              { easyorders_id: aiResult.createdEasyOrdersId },
            );
          }

          sseHub.emit('customer_updated', {
            chatwootConversationId: payload.conversation.id,
            reason: 'chatwoot_ai_reply',
          });
        } catch (err) {
          logger.error(
            { err, conversationId: payload.conversation.id, messageId: payload.id },
            'Async Chatwoot webhook processing failed',
          );
        }
      });

      return reply.code(200).send({ ok: true, accepted: true });
    });

    if (env.APP_MODE === 'demo') {
      app.post('/mock/jnt/webhook', async (request, reply) => {
        const parsed = JntWebhookPayloadSchema.safeParse(request.body);
        if (!parsed.success) {
          throw new ValidationError('Invalid J&T webhook payload', {
            issues: parsed.error.issues,
          });
        }

        const result = await processJntWebhook(parsed.data, {
          chatwoot: container.chatwoot,
          googleAds: container.googleAds,
        });

        return reply.code(200).send({ ok: true, ...result });
      });

      app.post('/mock/easyorders/webhook', async (request, reply) => {
        const parsed = EasyOrdersMockWebhookSchema.safeParse(request.body);
        if (!parsed.success) {
          throw new ValidationError('Invalid EasyOrders mock webhook payload', {
            issues: parsed.error.issues,
          });
        }

        const payload = parsed.data;
        const dedupeId = `eo_${payload.event}_${payload.order_id}`;
        try {
          await prisma.processedWebhook.create({
            data: { id: dedupeId, source: 'easyorders' },
          });
        } catch (err) {
          if (isUniqueError(err)) {
            return reply.code(200).send({ ok: true, deduplicated: true });
          }
          throw err;
        }

        const customer = await prisma.customer.upsert({
          where: { phone: payload.customer.phone },
          create: {
            fullName: payload.customer.name,
            phone: payload.customer.phone,
            city: payload.customer.city ?? null,
            address: payload.customer.address ?? null,
            adSource: payload.utm_source ?? null,
            gclid: payload.gclid ?? null,
          },
          update: {
            ...(payload.customer.city ? { city: payload.customer.city } : {}),
            ...(payload.customer.address ? { address: payload.customer.address } : {}),
            ...(payload.utm_source ? { adSource: payload.utm_source } : {}),
            ...(payload.gclid ? { gclid: payload.gclid } : {}),
          },
        });

        const draft = await container.easyOrders.createOrderDraft({
          customerId: customer.id,
          easyOrdersIdOverride: payload.order_id,
          source: 'EASYORDERS_WEB',
          items: payload.items.map((item) => ({
            sku: item.sku,
            quantity: item.qty,
            discountPct: 0,
          })),
        });

        if (customer.chatwootConversationId) {
          sseHub.emit('customer_updated', {
            chatwootConversationId: customer.chatwootConversationId,
            reason: 'easyorders_order_created',
          });
        }

        return reply.code(201).send({ ok: true, order: draft });
      });
    }
  };
}
