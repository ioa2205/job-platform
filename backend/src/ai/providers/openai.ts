/**
 * OpenAI (ChatGPT) and any OpenAI-compatible endpoint ("custom": OpenRouter, DeepSeek, Groq, Ollama, ...).
 * Uses Chat Completions because it is the API that compatible endpoints implement.
 */
import OpenAI from "openai";
import { z } from "zod";
import { AiError, type AiPart, type AiProvider, type GenerateObjectRequest, type GenerateObjectResult, type ModelTier } from "../types.js";

export const OPENAI_DEFAULT_MODEL = "gpt-5";

type Options = {
  name: "openai" | "custom";
  apiKey: string;
  baseURL?: string;
  models: { main: string; fast: string };
  // Some compatible endpoints only support {"type":"json_object"}; output is still validated.
  supportsJsonSchema: boolean;
  supportsPdf: boolean;
};

function toContent(parts: AiPart[]): OpenAI.Chat.ChatCompletionContentPart[] {
  return parts.map((part): OpenAI.Chat.ChatCompletionContentPart => {
    if (part.type === "text") return { type: "text", text: part.text };
    if (part.type === "image") return { type: "image_url", image_url: { url: `data:${part.mediaType};base64,${part.data}` } };
    if (part.type === "audio") throw new AiError("unsupported_input", "This provider cannot listen to audio");
    return { type: "file", file: { filename: "document.pdf", file_data: `data:application/pdf;base64,${part.data}` } };
  });
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly name: "openai" | "custom";
  readonly supportsImages = true;
  readonly supportsPdf: boolean;
  readonly supportsAudio = false;
  private readonly client: OpenAI;

  constructor(private readonly opts: Options) {
    this.name = opts.name;
    this.supportsPdf = opts.supportsPdf;
    this.client = new OpenAI({ apiKey: opts.apiKey || "not-needed", baseURL: opts.baseURL || undefined, maxRetries: 2, timeout: 120_000 });
  }

  modelFor(tier: ModelTier): string {
    return tier === "fast" ? this.opts.models.fast : this.opts.models.main;
  }

  async generateObject<T>(req: GenerateObjectRequest<T>): Promise<GenerateObjectResult<T>> {
    const model = this.modelFor(req.tier);
    const jsonSchema = z.toJSONSchema(req.schema, { target: "draft-7" });
    const responseFormat: OpenAI.Chat.ChatCompletionCreateParams["response_format"] = this.opts.supportsJsonSchema
      ? { type: "json_schema", json_schema: { name: req.schemaName, schema: jsonSchema as Record<string, unknown>, strict: false } }
      : { type: "json_object" };
    const system = this.opts.supportsJsonSchema
      ? req.system
      : `${req.system}\n\nRespond with a single JSON object that matches this JSON Schema:\n${JSON.stringify(jsonSchema)}`;

    try {
      const completion = await this.client.chat.completions.create({
        model,
        max_completion_tokens: req.maxOutputTokens ?? 16000,
        response_format: responseFormat,
        messages: [
          { role: "system", content: system },
          { role: "user", content: toContent(req.parts) },
        ],
      });
      const choice = completion.choices[0];
      if (!choice) throw new AiError("invalid_output", "Empty response", true);
      if (choice.message.refusal) throw new AiError("refused", choice.message.refusal);
      if (choice.finish_reason === "length") throw new AiError("truncated", "Output hit the token limit", true);
      const data = parseJson(choice.message.content ?? "", req.schema);
      return {
        data,
        model: completion.model,
        usage: { inputTokens: completion.usage?.prompt_tokens ?? 0, outputTokens: completion.usage?.completion_tokens ?? 0 },
      };
    } catch (err) {
      throw mapError(err, this.name);
    }
  }
}

export function parseJson<T>(text: string, schema: z.ZodType<T>): T {
  // Some models wrap JSON in a code fence; take the outermost object.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new AiError("invalid_output", "Model did not return JSON", true);
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new AiError("invalid_output", "Model returned malformed JSON", true);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new AiError("invalid_output", `Output failed validation: ${parsed.error.issues[0]?.message ?? ""}`, true);
  return parsed.data;
}

function mapError(err: unknown, name: string): unknown {
  if (err instanceof AiError) return err;
  if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) {
    return new AiError("auth", `${name} rejected the API key`, false, { cause: err });
  }
  if (err instanceof OpenAI.RateLimitError) return new AiError("rate_limited", `${name} rate limit reached`, true, { cause: err });
  if (err instanceof OpenAI.BadRequestError) return new AiError("provider_error", err.message, false, { cause: err });
  if (err instanceof OpenAI.APIError) return new AiError("provider_error", err.message, (err.status ?? 500) >= 500, { cause: err });
  return new AiError("provider_error", err instanceof Error ? err.message : String(err), true, { cause: err });
}
