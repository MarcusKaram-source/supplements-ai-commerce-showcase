export type CanonicalAiToolName =
  | 'search_inventory'
  | 'get_product_details'
  | 'get_fefo_upsell_offer'
  | 'create_easyorders_draft'
  | 'reschedule_jnt_delivery'
  | 'escalate_to_human';

export interface SearchInventoryToolArgs {
  goal: string;
  avoid_stimulants: boolean;
  keyword?: string;
}

export interface GetProductDetailsToolArgs {
  sku: string;
}

export interface GetFefoUpsellOfferToolArgs {
  avoid_stimulants?: boolean;
}

export interface CreateEasyOrdersDraftToolArgs {
  items: Array<{ sku: string; quantity: number; discount_pct?: number }>;
  customer_city?: string;
  customer_address?: string;
  apply_free_shipping?: boolean;
}

export interface RescheduleJntDeliveryToolArgs {
  tracking_no: string;
  preferred_window: string;
  updated_address?: string;
}

export interface EscalateToHumanToolArgs {
  reason: string;
  summary_ar: string;
}

export interface AiToolCallTrace {
  tool: CanonicalAiToolName;
  args: Record<string, unknown>;
  resultSummary: string;
}

export interface AiTurnInput {
  conversationId: number;
  customerId: string;
  messageText: string;
  isVoiceTranscript?: boolean;
}

export interface AiTurnOutput {
  replyAr: string;
  privateNoteSummary: string;
  toolTraces: AiToolCallTrace[];
  labelsToAdd?: string[];
  labelsToRemove?: string[];
  escalatedToHuman?: boolean;
  createdOrderId?: string;
  createdEasyOrdersId?: string;
  rescheduledTrackingNo?: string;
}

export const CANONICAL_AI_TOOL_NAMES: readonly CanonicalAiToolName[] = [
  'search_inventory',
  'get_product_details',
  'get_fefo_upsell_offer',
  'create_easyorders_draft',
  'reschedule_jnt_delivery',
  'escalate_to_human',
] as const;

export interface IAiEngineAdapter {
  handleTurn(input: AiTurnInput): Promise<AiTurnOutput>;
}
