import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiError, type AiPart, type AiProvider, type GenerateObjectRequest, type GenerateObjectResult, type ModelTier } from "../types.js";

export const ANTHROPIC_DEFAULT_MODEL = "claude-opus-5";

/** Opus 5 / Fable-family models accept `effort` and server-side refusal fallbacks; older small models do not. */
function features(model: string) {
  const modern = /^claude-(opus-5|opus-4-[678]|fable|sonnet-5|sonnet-4-6)/.test(model);
  const fallbacks = /^claude-(opus-5|fable)/.test(model);
  return { effort: modern, fallbacks };
}

function toContent(parts: AiPart[]): Anthropic.Beta.BetaContentBlockParam[] {
  // Documents and images go before the instruction text.
  const media: Anthropic.Beta.BetaContentBlockParam[] = [];
  const text: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const part of parts) {
    if (part.type === "text") text.push({ type: "text", text: part.text });
    else if (part.type === "image") {
      media.push({ type: "image", source: { type: "base64", media_type: part.mediaType, data: part.data } });
    } else if (part.type === "audio") {
      throw new AiError("unsupported_input", "Anthropic provider cannot listen to audio");
    } else {
      media.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: part.data } });
    }
  }
  return [...media, ...text];
}

export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic" as const;
  readonly supportsImages = true;
  readonly supportsPdf = true;
  readonly supportsAudio = false;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly models: { main: string; fast: string },
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 });
  }

  modelFor(tier: ModelTier): string {
    return tier === "fast" ? this.models.fast : this.models.main;
  }

  async generateObject<T>(req: GenerateObjectRequest<T>): Promise<GenerateObjectResult<T>> {
    const model = this.modelFor(req.tier);
    const f = features(model);
    try {
      const response = await this.client.beta.messages.parse({
        model,
        max_tokens: req.maxOutputTokens ?? 16000,
        system: req.system,
        messages: [{ role: "user", content: toContent(req.parts) }],
        output_config: {
          format: betaZodOutputFormat(req.schema),
          ...(f.effort ? { effort: req.tier === "fast" ? ("low" as const) : ("medium" as const) } : {}),
        },
        ...(f.fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });
      if (response.stop_reason === "refusal") {
        throw new AiError("refused", `Model declined the request (${response.stop_details?.category ?? "unspecified"})`);
      }
      if (response.stop_reason === "max_tokens") throw new AiError("truncated", "Output hit the token limit", true);
      if (response.parsed_output == null) throw new AiError("invalid_output", "Model output did not match the schema", true);
      return {
        data: response.parsed_output as T,
        model: response.model,
        usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
      };
    } catch (err) {
      throw mapError(err);
    }
  }
}

function mapError(err: unknown): unknown {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new AiError("auth", "Anthropic rejected the API key", false, { cause: err });
  }
  if (err instanceof Anthropic.RateLimitError) return new AiError("rate_limited", "Anthropic rate limit reached", true, { cause: err });
  if (err instanceof Anthropic.BadRequestError) return new AiError("provider_error", err.message, false, { cause: err });
  if (err instanceof Anthropic.APIError) {
    return new AiError("provider_error", err.message, (err.status ?? 500) >= 500, { cause: err });
  }
  return new AiError("provider_error", err instanceof Error ? err.message : String(err), true, { cause: err });
}
