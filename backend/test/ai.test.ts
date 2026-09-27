import { ThinkingLevel } from "@google/genai";
import { describe, expect, it } from "vitest";
import { pickProvider } from "../src/ai/index.js";
import { thinkingFor } from "../src/ai/providers/gemini.js";
import { config } from "../src/config.js";

describe("AI provider selection", () => {
  const cfg = (over: Partial<typeof config>) => ({
    ...config,
    AI_PROVIDER: "auto" as const,
    AI_MODEL: "",
    ANTHROPIC_API_KEY: "",
    OPENAI_API_KEY: "",
    GEMINI_API_KEY: "",
    CUSTOM_AI_BASE_URL: "",
    ...over,
  });

  it("follows the model name, so a stray key in the environment cannot take over", () => {
    expect(pickProvider(cfg({ AI_MODEL: "gemini-3.8-flash", OPENAI_API_KEY: "sk-other", GEMINI_API_KEY: "g" }))).toBe("gemini");
    expect(pickProvider(cfg({ AI_MODEL: "claude-opus-5", ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" }))).toBe("anthropic");
    expect(pickProvider(cfg({ AI_MODEL: "gpt-5", ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" }))).toBe("openai");
  });

  it("falls back to the first provider with a key", () => {
    expect(pickProvider(cfg({ GEMINI_API_KEY: "g", OPENAI_API_KEY: "o" }))).toBe("openai");
    expect(pickProvider(cfg({ AI_MODEL: "gemini-3.8-flash", OPENAI_API_KEY: "o" }))).toBe("openai");
    expect(pickProvider(cfg({}))).toBeNull();
  });

  it("respects an explicit choice", () => {
    expect(pickProvider(cfg({ AI_PROVIDER: "gemini", OPENAI_API_KEY: "o" }))).toBe("gemini");
    expect(pickProvider(cfg({ AI_PROVIDER: "none", GEMINI_API_KEY: "g" }))).toBeNull();
  });
});

describe("Gemini thinking", () => {
  it("uses low thinking for extraction and medium for writing on Gemini 3 and later", () => {
    expect(thinkingFor("gemini-3.8-flash", "fast")).toEqual({ thinkingLevel: ThinkingLevel.LOW });
    expect(thinkingFor("gemini-3.1-flash-lite", "main")).toEqual({ thinkingLevel: ThinkingLevel.MEDIUM });
    expect(thinkingFor("gemini-2.5-flash", "fast")).toBeUndefined();
  });
});
