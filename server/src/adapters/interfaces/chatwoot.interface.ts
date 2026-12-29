export type ChatwootConversationStatus = 'open' | 'resolved' | 'pending' | 'snoozed';

export type ChatwootCustomAttributes = Record<string, string | number | boolean | null>;

export interface ChatwootContactRecord {
  id: number;
  name: string;
  phoneNumber?: string;
  customAttributes: Record<string, unknown>;
}

export interface ChatwootConversationRecord {
  id: number;
  status: ChatwootConversationStatus;
  labels: string[];
  customAttributes: Record<string, unknown>;
}

export interface ChatwootMessageRecord {
  id: number;
  content: string | null;
  messageType: string | number;
  private: boolean;
}

export interface CreateContactInput {
  inboxId: number;
  name: string;
  phoneNumber: string;
  customAttributes?: ChatwootCustomAttributes;
}

export interface CreateConversationInput {
  sourceId: string;
  inboxId: number;
  contactId: number;
  status?: ChatwootConversationStatus;
  customAttributes?: ChatwootCustomAttributes;
}

export interface SendMessageOptions {
  conversationId: number;
  content: string;
  messageType?: 'outgoing' | 'incoming';
  privateNote?: boolean;
}

export interface UploadAudioMessageInput {
  conversationId: number;
  content?: string;
  fileBuffer: Buffer;
  filename: string;
  contentType: string;
  messageType?: 'incoming' | 'outgoing';
}

export interface IChatwootAdapter {
  createContact(input: CreateContactInput): Promise<ChatwootContactRecord>;
  updateContactAttributes(
    contactId: number,
    customAttributes: ChatwootCustomAttributes,
  ): Promise<void>;
  createConversation(input: CreateConversationInput): Promise<ChatwootConversationRecord>;
  getConversation(conversationId: number): Promise<ChatwootConversationRecord>;
  sendMessage(options: SendMessageOptions): Promise<ChatwootMessageRecord>;
  sendPrivateNote(conversationId: number, content: string): Promise<ChatwootMessageRecord>;
  injectIncomingMessage(conversationId: number, content: string): Promise<ChatwootMessageRecord>;
  uploadAudioMessage(input: UploadAudioMessageInput): Promise<ChatwootMessageRecord>;
  setLabels(conversationId: number, labels: string[]): Promise<string[]>;
  updateLabels(
    conversationId: number,
    options: { add?: string[]; remove?: string[] },
  ): Promise<string[]>;
  updateConversationAttributes(
    conversationId: number,
    customAttributes: ChatwootCustomAttributes,
  ): Promise<void>;
  toggleStatus(
    conversationId: number,
    status: ChatwootConversationStatus,
  ): Promise<void>;
}
