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
};

export type GenerateObjectResult<T> = {
  data: T;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
};

export interface AiProvider {
  readonly name: ProviderName;
  readonly supportsImages: boolean;
  readonly supportsPdf: boolean;
  modelFor(tier: ModelTier): string;
  generateObject<T>(request: GenerateObjectRequest<T>): Promise<GenerateObjectResult<T>>;
}

export type AiErrorKind =
  | "not_configured"
  | "unsupported_input"
  | "refused"
  | "truncated"
  | "invalid_output"
  | "rate_limited"
  | "auth"
  | "provider_error";

export class AiError extends Error {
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
