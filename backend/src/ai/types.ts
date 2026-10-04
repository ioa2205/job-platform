import type { z } from "zod";

export type ProviderName = "anthropic" | "openai" | "gemini" | "custom";

export type AiPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string }
  | { type: "pdf"; data: string };

/** "fast" = high-volume extraction and classification; "main" = writing and judgment. */
export type ModelTier = "fast" | "main";

export type GenerateObjectRequest<T> = {
  schema: z.ZodType<T>;
  /** Short identifier used by providers that name their output schema. */
  schemaName: string;
  system: string;
  parts: AiPart[];
  tier: ModelTier;
  maxOutputTokens?: number;
  /** Use main-model extraction with low thinking, independently of the model tier. */
  reasoning?: "low" | "medium";
  /** One attempt for staged extraction; other tasks retain the validated-output retry. */
  attempts?: 1 | 2;
  validate?: (data: T) => void;
};

export type AiUsage = {
  inputTokens: number;
  outputTokens: number;
  visibleOutputTokens?: number;
  thinkingTokens?: number;
  cachedInputTokens?: number;
};

export type CallContext = {
  task: string;
  userId?: string | null;
  listingId?: string;
  sourceId?: string;
  operationId?: string;
  scope?: "ingestion" | "candidate" | "evaluation";
  reason?: string;
  version?: string;
};

export type GenerateObjectResult<T> = {
  data: T;
  model: string;
  usage: AiUsage;
  usageKnown?: boolean;
};

export interface AiProvider {
  readonly name: ProviderName;
  readonly supportsImages: boolean;
  readonly supportsPdf: boolean;
  modelFor(tier: ModelTier): string;
  generateObject<T>(request: GenerateObjectRequest<T>): Promise<GenerateObjectResult<T>>;
  countInputTokens?<T>(request: GenerateObjectRequest<T>): Promise<number>;
}

export type AiErrorKind =
  | "not_configured"
  | "unsupported_input"
  | "refused"
  | "truncated"
  | "invalid_output"
  | "rate_limited"
  | "auth"
  | "provider_error"
  | "budget_exceeded";

export class AiError extends Error {
  usage?: AiUsage;
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly retryable = false,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "AiError";
  }
}
