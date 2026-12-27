import { AppError } from "@/lib/errors";

export type LlmProvider = "gemini" | "groq";
export type AgentMode = "llm" | "deterministic";
export type RequestedAgentMode = "auto" | "llm" | "deterministic";

export type AgentConfig = {
  mode: AgentMode;
  requestedMode: RequestedAgentMode;
  provider: LlmProvider | null;
  model: string | null;
  apiKey: string | null;
  baseUrl: string | null;
  fallbackReason: "no_api_key" | null;
  pricingTier: "free" | "paid";
  inputCostPerMillion: number;
  outputCostPerMillion: number;
  costModel: string;
};

export type PublicAgentConfig = {
  mode: AgentMode;
  provider: LlmProvider | null;
  model: string | null;
  fallbackReason: "no_api_key" | null;
};

export const DEFAULT_MODELS: Record<LlmProvider, string> = {
  gemini: "gemini-3.5-flash-lite",
  groq: "openai/gpt-oss-120b",
};

export const DEFAULT_BASE_URLS: Record<LlmProvider, string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  groq: "https://api.groq.com/openai/v1",
};

function envValue(env: Record<string, string | undefined>, key: string) {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function numberEnv(env: Record<string, string | undefined>, key: string, fallback: number) {
  const raw = envValue(env, key);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new AppError("INVALID_LLM_CONFIG", `${key} must be a non-negative number.`, 500);
  }
  return value;
}

// Default estimates are deliberately explicit and overridable. Gemini's free
// tier is $0; paid Gemini and Groq rates are USD per 1M tokens, not a billing
// quote. Set LLM_INPUT_COST_PER_1M / LLM_OUTPUT_COST_PER_1M for plan changes.
function defaultCosts(provider: LlmProvider, model: string, tier: "free" | "paid") {
  if (provider === "gemini") {
    if (tier === "free") return { input: 0, output: 0, label: "Gemini AI Studio free tier (verify your project's eligibility)" };
    if (model === "gemini-3.8-flash") {
      return { input: 0.75, output: 3.75, label: "Gemini 3.8 Flash paid estimate through 2026-12-31; override rates for later dates" };
    }
    return { input: 0.3, output: 2.5, label: "Gemini 3.5 Flash-Lite paid estimate; override rates for your plan" };
  }
  if (model === "openai/gpt-oss-20b") {
    return { input: 0.17, output: 0.36, label: "Groq gpt-oss-20b list-price estimate; override rates for your plan" };
  }
  return { input: 0.33, output: 0.71, label: "Groq gpt-oss-120b list-price estimate; override rates for your plan" };
}

/**
 * Resolve configuration on the server only. API keys never leave this module
 * in public metadata or browser events.
 *
 * auto (default): use a configured provider, otherwise deterministic fallback.
 * llm: request LLM mode; a missing key still uses the clearly labelled fallback.
 * deterministic: never call a provider, even when keys are present.
 */
export function resolveAgentConfig(env: Record<string, string | undefined> = process.env): AgentConfig {
  const requestedRaw = (envValue(env, "AGENT_MODE") ?? "auto").toLowerCase();
  if (!["auto", "llm", "deterministic"].includes(requestedRaw)) {
    throw new AppError("INVALID_LLM_CONFIG", "AGENT_MODE must be auto, llm, or deterministic.", 500);
  }
  const requestedMode = requestedRaw as RequestedAgentMode;
  if (requestedMode === "deterministic") {
    return {
      mode: "deterministic",
      requestedMode,
      provider: null,
      model: null,
      apiKey: null,
      baseUrl: null,
      fallbackReason: null,
      pricingTier: "free",
      inputCostPerMillion: 0,
      outputCostPerMillion: 0,
      costModel: "Deterministic planner; no LLM tokens or external inference cost",
    };
  }

  const providerRaw = (envValue(env, "LLM_PROVIDER") ?? "auto").toLowerCase();
  if (!["auto", "gemini", "groq"].includes(providerRaw)) {
    throw new AppError("INVALID_LLM_CONFIG", "LLM_PROVIDER must be auto, gemini, or groq.", 500);
  }
  const geminiKey = envValue(env, "GEMINI_API_KEY");
  const groqKey = envValue(env, "GROQ_API_KEY");
  let provider: LlmProvider | null = null;
  if (providerRaw === "gemini" || providerRaw === "groq") provider = providerRaw;
  else if (geminiKey) provider = "gemini";
  else if (groqKey) provider = "groq";

  const selectedKey = provider === "gemini" ? geminiKey : provider === "groq" ? groqKey : undefined;
  if (provider && !selectedKey) {
    throw new AppError(
      "INVALID_LLM_CONFIG",
      `LLM_PROVIDER=${provider} requires ${provider === "gemini" ? "GEMINI_API_KEY" : "GROQ_API_KEY"}.`,
      500,
    );
  }

  // No usable key means the old planner is a fallback, never a silent LLM.
  if (!provider || !selectedKey) {
    return {
      mode: "deterministic",
      requestedMode,
      provider: null,
      model: null,
      apiKey: null,
      baseUrl: null,
      fallbackReason: "no_api_key",
      pricingTier: "free",
      inputCostPerMillion: 0,
      outputCostPerMillion: 0,
      costModel: "Deterministic fallback because no provider API key is configured",
    };
  }

  const model = envValue(env, "LLM_MODEL") ?? DEFAULT_MODELS[provider];
  const baseUrl = envValue(env, "LLM_BASE_URL") ??
    (provider === "gemini" ? envValue(env, "GEMINI_BASE_URL") : envValue(env, "GROQ_BASE_URL")) ??
    DEFAULT_BASE_URLS[provider];
  // Paid rates are the conservative default so an estimate never silently
  // assumes a free tier. Set LLM_PRICING_TIER=free only for an eligible project.
  const pricingRaw = (envValue(env, "LLM_PRICING_TIER") ?? "paid").toLowerCase();
  if (!["free", "paid"].includes(pricingRaw)) {
    throw new AppError("INVALID_LLM_CONFIG", "LLM_PRICING_TIER must be free or paid.", 500);
  }
  const pricingTier = pricingRaw as "free" | "paid";
  const defaults = defaultCosts(provider, model, pricingTier);
  const inputCostPerMillion = numberEnv(env, "LLM_INPUT_COST_PER_1M", defaults.input);
  const outputCostPerMillion = numberEnv(env, "LLM_OUTPUT_COST_PER_1M", defaults.output);

  return {
    mode: "llm",
    requestedMode,
    provider,
    model,
    apiKey: selectedKey,
    baseUrl,
    fallbackReason: null,
    pricingTier,
    inputCostPerMillion,
    outputCostPerMillion,
    costModel: `${defaults.label}; usage-based estimate, not a billing quote`,
  };
}

export function publicAgentConfig(config: AgentConfig): PublicAgentConfig {
  return {
    mode: config.mode,
    provider: config.provider,
    model: config.model,
    fallbackReason: config.fallbackReason,
  };
}

export function estimateTokenCost(config: AgentConfig, inputTokens: number, outputTokens: number) {
  return Number(
    ((inputTokens / 1_000_000) * config.inputCostPerMillion +
      (outputTokens / 1_000_000) * config.outputCostPerMillion).toFixed(8),
  );
}
