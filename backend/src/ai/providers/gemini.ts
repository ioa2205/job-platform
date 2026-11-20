import { ApiError, GoogleGenAI, ThinkingLevel, type Part, type ThinkingConfig } from "@google/genai";
import { z } from "zod";
import {
  AiError,
  type AiPart,
  type AiProvider,
  type AiUsage,
  type GenerateObjectRequest,
  type GenerateObjectResult,
  type ModelTier,
} from "../types.js";
import { parseJson } from "./openai.js";

export const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";
export const GEMINI_DEFAULT_FAST_MODEL = "gemini-3.1-flash-lite";

/** Gemini 3 and later take a thinking level; extraction needs little reasoning, writing a bit more. */
export function thinkingFor(model: string, tier: ModelTier): ThinkingConfig | undefined {
  const m = /^gemini-(\d+)(?:\.\d+)?-/.exec(model);
  if (!m || Number(m[1]) < 3) return undefined;
  return { thinkingLevel: tier === "fast" ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM };
}

function toParts(parts: AiPart[]): Part[] {
  return parts.map((part): Part => {
    if (part.type === "text") return { text: part.text };
    if (part.type === "image" || part.type === "audio") return { inlineData: { mimeType: part.mediaType, data: part.data } };
    return { inlineData: { mimeType: "application/pdf", data: part.data } };
  });
}

export class GeminiProvider implements AiProvider {
  readonly name = "gemini" as const;
  readonly supportsImages = true;
  readonly supportsPdf = true;
  // Gemini's audio docs list audio/ogg among its input formats; Telegram voice notes are OGG with Opus (H5).
  readonly supportsAudio = true;
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string,
    private readonly models: { main: string; fast: string },
  ) {
    // Paid retries are handled explicitly and each attempt reserves its own allowance.
    this.client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 90_000, retryOptions: { attempts: 1 } } });
  }

  modelFor(tier: ModelTier): string {
    return tier === "fast" ? this.models.fast : this.models.main;
  }

  async countInputTokens<T>(req: GenerateObjectRequest<T>): Promise<number> {
    const result = await this.client.models.countTokens({
      model: this.modelFor(req.tier),
      contents: [{ role: "user", parts: toParts(req.parts) }],
    });
    if (result.totalTokens == null || !Number.isFinite(result.totalTokens))
      throw new AiError("provider_error", "Input token count unavailable", true);
    return result.totalTokens;
  }

  async generateObject<T>(req: GenerateObjectRequest<T>): Promise<GenerateObjectResult<T>> {
    const model = this.modelFor(req.tier);
    let usage: AiUsage | undefined;
    try {
      const response = await this.client.models.generateContent({
        model,
        contents: [{ role: "user", parts: toParts(req.parts) }],
        config: {
          systemInstruction: req.system,
          responseMimeType: "application/json",
          responseJsonSchema: z.toJSONSchema(req.schema, { target: "draft-7" }),
          maxOutputTokens: req.maxOutputTokens ?? 16000,
          thinkingConfig: thinkingFor(model, req.reasoning === "low" ? "fast" : req.reasoning === "medium" ? "main" : req.tier),
        },
      });
      if (response.usageMetadata)
        usage = {
          inputTokens: response.usageMetadata.promptTokenCount ?? 0,
          outputTokens: (response.usageMetadata.candidatesTokenCount ?? 0) + (response.usageMetadata.thoughtsTokenCount ?? 0),
          visibleOutputTokens: response.usageMetadata.candidatesTokenCount ?? 0,
          thinkingTokens: response.usageMetadata.thoughtsTokenCount ?? 0,
          cachedInputTokens: response.usageMetadata.cachedContentTokenCount ?? 0,
        };
      const candidate = response.candidates?.[0];
      if (response.promptFeedback?.blockReason || candidate?.finishReason === "SAFETY") {
        throw new AiError("refused", `Gemini blocked the request (${response.promptFeedback?.blockReason ?? "SAFETY"})`);
      }
      if (candidate?.finishReason === "MAX_TOKENS") throw new AiError("truncated", "Output hit the token limit", true);
      const data = parseJson(response.text ?? "", req.schema);
      return {
        data,
        model,
        usage: usage ?? { inputTokens: 0, outputTokens: 0 },
        usageKnown: !!usage,
      };
    } catch (err) {
      if (err instanceof AiError) {
        err.usage = usage;
        throw err;
      }
      if (err instanceof ApiError) {
        if (err.status === 401 || err.status === 403) throw new AiError("auth", "Gemini rejected the API key", false, { cause: err });
        if (err.status === 429) throw new AiError("rate_limited", "Gemini rate limit reached", true, { cause: err });
        throw new AiError("provider_error", err.message, err.status >= 500, { cause: err });
      }
      throw new AiError("provider_error", err instanceof Error ? err.message : String(err), true, { cause: err });
    }
  }
}
