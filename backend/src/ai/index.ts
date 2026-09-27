/**
 * Entry point for all AI calls. Chooses the provider from configuration, records usage per call,
 * and retries once when a model returns output that does not match the schema.
 *
 * Provider selection (AI_PROVIDER):
 *   auto      → first of anthropic, openai, gemini, custom that has a key; otherwise none
 *   none      → no AI; features fall back to rule-based logic where one exists
 */
import { config, type Config } from "../config.js";
import { db } from "../db/client.js";
import { aiUsage } from "../db/schema.js";
import { logger } from "../logger.js";
import { ANTHROPIC_DEFAULT_MODEL, AnthropicProvider } from "./providers/anthropic.js";
import { GEMINI_DEFAULT_FAST_MODEL, GEMINI_DEFAULT_MODEL, GeminiProvider } from "./providers/gemini.js";
import { OPENAI_DEFAULT_MODEL, OpenAiCompatibleProvider } from "./providers/openai.js";
import { AiError, type AiProvider, type GenerateObjectRequest, type GenerateObjectResult, type ProviderName } from "./types.js";

export { AiError } from "./types.js";
export type { AiPart, AiProvider } from "./types.js";

/** The provider a well-known model name belongs to, so a stray key in the environment cannot take over. */
function providerForModel(model: string): ProviderName | null {
  if (/^claude-/.test(model)) return "anthropic";
  if (/^gemini-/.test(model)) return "gemini";
  if (/^(gpt-|chatgpt-|o\d)/.test(model)) return "openai";
  return null;
}

const keyFor: Record<ProviderName, (cfg: Config) => string> = {
  anthropic: (cfg) => cfg.ANTHROPIC_API_KEY,
  openai: (cfg) => cfg.OPENAI_API_KEY,
  gemini: (cfg) => cfg.GEMINI_API_KEY,
  custom: (cfg) => cfg.CUSTOM_AI_BASE_URL,
};

export function pickProvider(cfg: Config): ProviderName | null {
  if (cfg.AI_PROVIDER === "none") return null;
  if (cfg.AI_PROVIDER !== "auto") return cfg.AI_PROVIDER;
  const byModel = providerForModel(cfg.AI_MODEL);
  if (byModel && keyFor[byModel](cfg)) return byModel;
  if (cfg.ANTHROPIC_API_KEY) return "anthropic";
  if (cfg.OPENAI_API_KEY) return "openai";
  if (cfg.GEMINI_API_KEY) return "gemini";
  if (cfg.CUSTOM_AI_BASE_URL) return "custom";
  return null;
}

export function createProvider(cfg: Config): AiProvider | null {
  const name = pickProvider(cfg);
  const models = (main: string, fast = main) => ({ main: cfg.AI_MODEL || main, fast: cfg.AI_MODEL_FAST || cfg.AI_MODEL || fast });
  switch (name) {
    case null:
      return null;
    case "anthropic":
      if (!cfg.ANTHROPIC_API_KEY) throw new Error("AI_PROVIDER=anthropic needs ANTHROPIC_API_KEY");
      return new AnthropicProvider(cfg.ANTHROPIC_API_KEY, models(ANTHROPIC_DEFAULT_MODEL));
    case "openai":
      if (!cfg.OPENAI_API_KEY) throw new Error("AI_PROVIDER=openai needs OPENAI_API_KEY");
      return new OpenAiCompatibleProvider({
        name: "openai",
        apiKey: cfg.OPENAI_API_KEY,
        baseURL: cfg.OPENAI_BASE_URL,
        models: models(OPENAI_DEFAULT_MODEL),
        supportsJsonSchema: true,
        supportsPdf: true,
      });
    case "gemini":
      if (!cfg.GEMINI_API_KEY) throw new Error("AI_PROVIDER=gemini needs GEMINI_API_KEY");
      return new GeminiProvider(cfg.GEMINI_API_KEY, models(GEMINI_DEFAULT_MODEL, GEMINI_DEFAULT_FAST_MODEL));
    case "custom":
      if (!cfg.CUSTOM_AI_BASE_URL) throw new Error("AI_PROVIDER=custom needs CUSTOM_AI_BASE_URL");
      if (!cfg.AI_MODEL) throw new Error("AI_PROVIDER=custom needs AI_MODEL (the model name your endpoint expects)");
      return new OpenAiCompatibleProvider({
        name: "custom",
        apiKey: cfg.CUSTOM_AI_API_KEY,
        baseURL: cfg.CUSTOM_AI_BASE_URL,
        models: models(cfg.AI_MODEL),
        supportsJsonSchema: cfg.CUSTOM_AI_SUPPORTS_JSON_SCHEMA,
        supportsPdf: false,
      });
  }
}

let provider: AiProvider | null = createProvider(config);

/** For tests: replace the provider with a fake. */
export function setAiProvider(p: AiProvider | null) {
  provider = p;
}

export function aiProvider(): AiProvider | null {
  return provider;
}

export function aiStatus() {
  return provider
    ? { enabled: true, provider: provider.name, mainModel: provider.modelFor("main"), fastModel: provider.modelFor("fast") }
    : { enabled: false as const, provider: null, mainModel: null, fastModel: null };
}

type CallContext = { task: string; userId?: string | null };

export async function generateObject<T>(ctx: CallContext, req: GenerateObjectRequest<T>): Promise<GenerateObjectResult<T>> {
  const p = provider;
  if (!p) throw new AiError("not_configured", "No AI provider is configured");
  if (req.parts.some((x) => x.type === "pdf") && !p.supportsPdf) {
    throw new AiError("unsupported_input", `${p.name} provider cannot read PDF files directly`);
  }
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await p.generateObject(req);
      await recordUsage(ctx, p.name, result.model, result.usage.inputTokens, result.usage.outputTokens, true, null);
      return result;
    } catch (err) {
      lastError = err;
      const aiErr = err instanceof AiError ? err : new AiError("provider_error", String(err), true);
      await recordUsage(ctx, p.name, p.modelFor(req.tier), 0, 0, false, `${aiErr.kind}: ${aiErr.message}`.slice(0, 500));
      // The SDKs already retry transport errors; retry here only for bad model output.
      if (aiErr.kind !== "invalid_output" || attempt === 2) throw aiErr;
      logger.warn({ task: ctx.task, err: aiErr.message }, "AI output invalid, retrying once");
    }
  }
  throw lastError;
}

async function recordUsage(
  ctx: CallContext,
  providerName: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
  ok: boolean,
  error: string | null,
) {
  try {
    await db
      .insert(aiUsage)
      .values({ task: ctx.task, userId: ctx.userId ?? null, provider: providerName, model, inputTokens, outputTokens, ok, error });
  } catch (err) {
    logger.error({ err }, "Failed to record AI usage");
  }
}
