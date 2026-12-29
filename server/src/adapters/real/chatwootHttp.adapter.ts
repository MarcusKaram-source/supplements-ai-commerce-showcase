import { env } from '../../config/env.js';
import { AdapterError } from '../../utils/errors.js';
import type {
  ChatwootContactRecord,
  ChatwootConversationRecord,
  ChatwootConversationStatus,
  ChatwootCustomAttributes,
  ChatwootMessageRecord,
  CreateContactInput,
  CreateConversationInput,
  IChatwootAdapter,
  SendMessageOptions,
  UploadAudioMessageInput,
} from '../interfaces/chatwoot.interface.js';

interface RawChatwootContactResponse {
  id?: number;
  name?: string;
  phone_number?: string;
  custom_attributes?: Record<string, unknown>;
  payload?: {
    contact?: {
      id: number;
      name: string;
      phone_number?: string;
      custom_attributes?: Record<string, unknown>;
    };
  };
}

interface RawChatwootConversationResponse {
  id: number;
  status: ChatwootConversationStatus;
  labels?: string[];
  custom_attributes?: Record<string, unknown>;
}

interface RawChatwootMessageResponse {
  id: number;
  content: string | null;
  message_type: string | number;
  private: boolean;
}

interface RawChatwootLabelsResponse {
  payload?: string[];
}

export class ChatwootHttpAdapter implements IChatwootAdapter {
  private readonly baseUrl: string;
  private readonly apiToken: string;
  private readonly timeoutMs: number;

  constructor(
    options: {
      baseUrl?: string;
      accountId?: number;
      apiToken?: string;
      timeoutMs?: number;
    } = {},
  ) {
    const cleanBase = (options.baseUrl ?? env.CHATWOOT_BASE_URL).replace(/\/+$/, '');
    const accountId = options.accountId ?? env.CHATWOOT_ACCOUNT_ID;
    this.baseUrl = `${cleanBase}/api/v1/accounts/${accountId}`;
    this.apiToken = options.apiToken ?? env.CHATWOOT_API_TOKEN;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private assertTokenConfigured(): void {
    if (!this.apiToken || this.apiToken.trim().length === 0) {
      throw new AdapterError('Chatwoot', 'CHATWOOT_API_TOKEN is not configured');
    }
  }

  private async requestJson<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    this.assertTokenConfigured();
    const url = `${this.baseUrl}${path}`;

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          api_access_token: this.apiToken,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      throw new AdapterError('Chatwoot', `Failed ${method} ${path}: ${msg}`);
    }

    const text = await response.text();
    if (!response.ok) {
      throw new AdapterError(
        'Chatwoot',
        `${method} ${path} failed with HTTP ${response.status}: ${text.slice(0, 300)}`,
        response.status,
      );
    }

    if (text.trim().length === 0) {
      return {} as T;
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new AdapterError('Chatwoot', `Invalid JSON returned from ${method} ${path}`);
    }
  }

  async createContact(input: CreateContactInput): Promise<ChatwootContactRecord> {
    const raw = await this.requestJson<RawChatwootContactResponse>('POST', '/contacts', {
      inbox_id: input.inboxId,
      name: input.name,
      phone_number: input.phoneNumber,
      custom_attributes: input.customAttributes ?? {},
    });

    const contact = raw.payload?.contact ?? (typeof raw.id === 'number' ? raw : undefined);
    if (!contact || typeof contact.id !== 'number') {
      throw new AdapterError('Chatwoot', 'Unexpected createContact response shape');
    }

    return {
      id: contact.id,
      name: contact.name ?? input.name,
      phoneNumber: contact.phone_number ?? input.phoneNumber,
      customAttributes: contact.custom_attributes ?? {},
    };
  }

  async updateContactAttributes(
    contactId: number,
    customAttributes: ChatwootCustomAttributes,
  ): Promise<void> {
    await this.requestJson('PUT', `/contacts/${contactId}`, {
      custom_attributes: customAttributes,
    });
  }

  async createConversation(
    input: CreateConversationInput,
  ): Promise<ChatwootConversationRecord> {
    const raw = await this.requestJson<RawChatwootConversationResponse>(
      'POST',
      '/conversations',
      {
        source_id: input.sourceId,
        inbox_id: input.inboxId,
        contact_id: input.contactId,
        status: input.status ?? 'open',
        custom_attributes: input.customAttributes ?? {},
      },
    );

    return {
      id: raw.id,
      status: raw.status,
      labels: raw.labels ?? [],
      customAttributes: raw.custom_attributes ?? {},
    };
  }

  async getConversation(conversationId: number): Promise<ChatwootConversationRecord> {
    const raw = await this.requestJson<RawChatwootConversationResponse>(
      'GET',
      `/conversations/${conversationId}`,
    );

    return {
      id: raw.id,
      status: raw.status,
      labels: raw.labels ?? [],
      customAttributes: raw.custom_attributes ?? {},
    };
  }

  async sendMessage(options: SendMessageOptions): Promise<ChatwootMessageRecord> {
    const raw = await this.requestJson<RawChatwootMessageResponse>(
      'POST',
      `/conversations/${options.conversationId}/messages`,
      {
        content: options.content,
        message_type: options.messageType ?? 'outgoing',
        private: options.privateNote ?? false,
      },
    );

    return {
      id: raw.id,
      content: raw.content,
      messageType: raw.message_type,
      private: raw.private,
    };
  }

  async sendPrivateNote(
    conversationId: number,
    content: string,
  ): Promise<ChatwootMessageRecord> {
    return this.sendMessage({
      conversationId,
      content,
      messageType: 'outgoing',
      privateNote: true,
    });
  }

  async injectIncomingMessage(
    conversationId: number,
    content: string,
  ): Promise<ChatwootMessageRecord> {
    return this.sendMessage({
      conversationId,
      content,
      messageType: 'incoming',
      privateNote: false,
    });
  }

  async uploadAudioMessage(
    input: UploadAudioMessageInput,
  ): Promise<ChatwootMessageRecord> {
    this.assertTokenConfigured();
    const path = `/conversations/${input.conversationId}/messages`;
    const url = `${this.baseUrl}${path}`;

    // Uses native FormData so undici writes exact multipart/form-data boundaries for Chatwoot Rails.
    const formData = new FormData();
    formData.append('content', input.content ?? '');
    formData.append('message_type', input.messageType ?? 'incoming');
    formData.append('private', 'false');

    const audioBytes = new Uint8Array(input.fileBuffer);
    const audioBlob = new Blob([audioBytes], { type: input.contentType });
    formData.append('attachments[]', audioBlob, input.filename);

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          api_access_token: this.apiToken,
          Accept: 'application/json',
        },
        body: formData,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      throw new AdapterError('Chatwoot', `Failed multipart upload to ${path}: ${msg}`);
    }

    const text = await response.text();
    if (!response.ok) {
      throw new AdapterError(
        'Chatwoot',
        `Audio multipart upload failed with HTTP ${response.status}: ${text.slice(0, 300)}`,
        response.status,
      );
    }

    let raw: RawChatwootMessageResponse;
    try {
      raw = JSON.parse(text) as RawChatwootMessageResponse;
    } catch {
      throw new AdapterError('Chatwoot', 'Invalid JSON returned from audio multipart upload');
    }

    return {
      id: raw.id,
      content: raw.content,
      messageType: raw.message_type,
      private: raw.private,
    };
  }

  async setLabels(conversationId: number, labels: string[]): Promise<string[]> {
    const uniqueLabels = Array.from(new Set(labels.filter((label) => label.trim().length > 0)));
    const raw = await this.requestJson<RawChatwootLabelsResponse>(
      'POST',
      `/conversations/${conversationId}/labels`,
      { labels: uniqueLabels },
    );
    return raw.payload ?? uniqueLabels;
  }

  async updateLabels(
    conversationId: number,
    options: { add?: string[]; remove?: string[] },
  ): Promise<string[]> {
    const conversation = await this.getConversation(conversationId);
    const removeSet = new Set(options.remove ?? []);
    const next = conversation.labels.filter((label) => !removeSet.has(label));
    for (const label of options.add ?? []) {
      if (!next.includes(label)) {
        next.push(label);
      }
    }
    return this.setLabels(conversationId, next);
  }

  async updateConversationAttributes(
    conversationId: number,
    customAttributes: ChatwootCustomAttributes,
  ): Promise<void> {
    await this.requestJson(
      'POST',
      `/conversations/${conversationId}/custom_attributes`,
      { custom_attributes: customAttributes },
    );
  }

  async toggleStatus(
    conversationId: number,
    status: ChatwootConversationStatus,
  ): Promise<void> {
    await this.requestJson(
      'POST',
      `/conversations/${conversationId}/toggle_status`,
      { status },
    );
  }
}
