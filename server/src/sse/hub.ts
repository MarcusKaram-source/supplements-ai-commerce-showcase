import type { FastifyReply } from 'fastify';
import { logger } from '../utils/logger.js';

export interface KpiUpdatedEvent {
  autoRefillRevenueEgp: number;
  jntReturnsRescuedCount: number;
  googleAdsSyncedCount: number;
  googleAdsSyncedRevenueEgp: number;
  deltaRevenue?: number;
  highlightType?: 'refill' | 'rescue' | 'ads' | 'reset';
}

export interface CustomerUpdatedEvent {
  chatwootConversationId: number | null;
  reason: string;
}

export interface AdsConversionFlashedEvent {
  orderId: string;
  valueEgp: number;
  gclid: string;
  message: string;
}

export interface SseEventMap {
  kpi_updated: KpiUpdatedEvent;
  customer_updated: CustomerUpdatedEvent;
  ads_conversion_flashed: AdsConversionFlashedEvent;
}

interface SseClient {
  id: number;
  reply: FastifyReply;
  heartbeatTimer: NodeJS.Timeout;
}

class SseHub {
  private readonly clients = new Map<number, SseClient>();
  private nextClientId = 1;

  addClient(reply: FastifyReply, allowedOrigin?: string): void {
    const clientId = this.nextClientId++;

    reply.raw.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.setHeader('X-Accel-Buffering', 'no');
    if (allowedOrigin) {
      reply.raw.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      reply.raw.setHeader('Vary', 'Origin');
    }
    reply.raw.flushHeaders();

    reply.raw.write(': connected\n\n');

    const heartbeatTimer = setInterval(() => {
      if (reply.raw.destroyed || reply.raw.writableEnded) {
        this.removeClient(clientId);
        return;
      }
      reply.raw.write(': keepalive\n\n');
    }, 25_000);
    heartbeatTimer.unref();

    this.clients.set(clientId, { id: clientId, reply, heartbeatTimer });

    reply.raw.on('close', () => {
      this.removeClient(clientId);
    });
    reply.raw.on('error', () => {
      this.removeClient(clientId);
    });

    logger.debug({ clientId, totalClients: this.clients.size }, 'SSE client connected');
  }

  private removeClient(clientId: number): void {
    const client = this.clients.get(clientId);
    if (!client) {
      return;
    }
    clearInterval(client.heartbeatTimer);
    this.clients.delete(clientId);
    logger.debug({ clientId, totalClients: this.clients.size }, 'SSE client disconnected');
  }

  emit<K extends keyof SseEventMap>(eventName: K, payload: SseEventMap[K]): void {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const [clientId, client] of this.clients) {
      if (client.reply.raw.destroyed || client.reply.raw.writableEnded) {
        this.removeClient(clientId);
        continue;
      }
      try {
        client.reply.raw.write(frame);
      } catch (err) {
        logger.warn({ err, clientId, eventName }, 'Failed to write SSE frame');
        this.removeClient(clientId);
      }
    }
  }

  closeAll(): void {
    for (const [clientId, client] of this.clients) {
      clearInterval(client.heartbeatTimer);
      try {
        client.reply.raw.end();
      } catch {
        // Ignore stream shutdown errors
      }
      this.clients.delete(clientId);
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }
}

export const sseHub = new SseHub();
