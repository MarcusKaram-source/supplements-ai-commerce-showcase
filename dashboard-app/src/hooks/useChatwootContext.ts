import { useEffect, useState } from 'react';
import {
  type ChatwootAgentSummary,
  type ChatwootAppContext,
  type ChatwootContactSummary,
  type ChatwootConversationSummary,
  isRecord,
  toOptionalPositiveInt,
} from '../types';

function resolveAllowedOrigins(): ReadonlySet<string> {
  const origins = new Set<string>([window.location.origin]);
  const configured = import.meta.env.VITE_CHATWOOT_BASE_URL;
  const rawBase =
    typeof configured === 'string' && configured.trim().length > 0
      ? configured.trim()
      : 'http://localhost:3000';

  try {
    origins.add(new URL(rawBase).origin);
  } catch {
    origins.add('http://localhost:3000');
  }

  return origins;
}

function readQueryContext(): ChatwootAppContext {
  const params = new URLSearchParams(window.location.search);
  const conversationId =
    toOptionalPositiveInt(params.get('conversationId')) ??
    toOptionalPositiveInt(params.get('chatwootConversationId'));
  const contactId =
    toOptionalPositiveInt(params.get('contactId')) ??
    toOptionalPositiveInt(params.get('chatwootContactId'));

  return {
    source: conversationId !== null || contactId !== null ? 'query' : 'none',
    conversationId,
    contactId,
    contact: contactId !== null ? { id: contactId } : null,
    conversation: conversationId !== null ? { id: conversationId } : null,
    currentAgent: null,
  };
}

function parseContact(raw: unknown): ChatwootContactSummary | null {
  if (!isRecord(raw)) return null;
  const id = toOptionalPositiveInt(raw.id);
  const name = typeof raw.name === 'string' ? raw.name : undefined;
  const phoneNumber = typeof raw.phone_number === 'string' ? raw.phone_number : undefined;
  return {
    ...(id !== null ? { id } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(phoneNumber !== undefined ? { phoneNumber } : {}),
  };
}

function parseConversation(raw: unknown): ChatwootConversationSummary | null {
  if (!isRecord(raw)) return null;
  const id = toOptionalPositiveInt(raw.id);
  const status = typeof raw.status === 'string' ? raw.status : undefined;
  const labels = Array.isArray(raw.labels)
    ? raw.labels.filter((item): item is string => typeof item === 'string')
    : undefined;
  return {
    ...(id !== null ? { id } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(labels !== undefined ? { labels } : {}),
  };
}

function parseAgent(raw: unknown): ChatwootAgentSummary | null {
  if (!isRecord(raw)) return null;
  const id = toOptionalPositiveInt(raw.id);
  const name = typeof raw.name === 'string' ? raw.name : undefined;
  return {
    ...(id !== null ? { id } : {}),
    ...(name !== undefined ? { name } : {}),
  };
}

export function useChatwootContext(): ChatwootAppContext {
  const [context, setContext] = useState<ChatwootAppContext>(() => readQueryContext());

  useEffect(() => {
    const allowedOrigins = resolveAllowedOrigins();

    const handleMessage = (event: MessageEvent<unknown>): void => {
      if (!allowedOrigins.has(event.origin)) return;
      if (!event.data) return;

      let parsed: unknown = event.data;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed) as unknown;
        } catch {
          return;
        }
      }

      if (!isRecord(parsed) || parsed.event !== 'appContext' || !isRecord(parsed.data)) {
        return;
      }

      const contact = parseContact(parsed.data.contact);
      const conversation = parseConversation(parsed.data.conversation);
      const currentAgent = parseAgent(parsed.data.currentAgent);

      const conversationId = conversation?.id ?? null;
      const contactId = contact?.id ?? null;

      if (conversationId === null && contactId === null) {
        return;
      }

      setContext({
        source: 'postMessage',
        conversationId,
        contactId,
        contact,
        conversation,
        currentAgent,
      });
    };

    window.addEventListener('message', handleMessage);

    // Notify parent Chatwoot frame that the sidebar app is ready to receive appContext.
    if (window.parent !== window) {
      for (const origin of allowedOrigins) {
        if (origin !== window.location.origin) {
          window.parent.postMessage('chatwoot-dashboard-app:fetch-info', origin);
        }
      }
    }

    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, []);

  return context;
}
