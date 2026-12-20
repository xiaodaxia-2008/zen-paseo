import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const MAX_INPUT_LENGTH = 100_000;

export const aiCorrectionRpc = defineRpc({
  name: "ai-correction.correct",
  input: z.object({
    text: z.string().min(1).max(MAX_INPUT_LENGTH),
    /** Per-call override from the composer mode selector; omitted = Host setting. */
    mode: z.enum(["agent", "direct", "annotate", "zenny"]).optional(),
  }),
  output: z.object({
    text: z.string().min(1).max(MAX_INPUT_LENGTH),
  }),
});

/** Fetch the model list from a direct API endpoint (key stays server-side). */
export const directModelsRpc = defineRpc({
  name: "ai-correction.direct-models",
  input: z.object({
    baseUrl: z.string().min(1).max(2_000),
    apiKey: z.string().max(4_000),
  }),
  output: z.object({
    models: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().optional(),
          contextWindow: z.number().int().min(0).optional(),
          maxOutputTokens: z.number().int().min(0).optional(),
          inputCostPerMillion: z.number().min(0).optional(),
          outputCostPerMillion: z.number().min(0).optional(),
          cachedInputCostPerMillion: z.number().min(0).optional(),
        }),
      )
      .max(1_000),
  }),
});

export interface DirectModelInfo {
  id: string;
  name?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  inputCostPerMillion?: number;
  outputCostPerMillion?: number;
  cachedInputCostPerMillion?: number;
}

export interface TokenUsage {
  /** Total input tokens, including any cached subset. */
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  /** Actual cost charged by the provider, when it reports one. */
  costUsd?: number;
}

/** Ask the configured backend to mine hotwords out of correction history. */
export const summarizeHotwordsRpc = defineRpc({
  name: "ai-correction.summarize-hotwords",
  input: z.object({}),
  output: z.object({
    added: z.array(z.string()),
    totalHotwords: z.number().int().min(0),
    processedEntries: z.number().int().min(0),
  }),
});

export interface CorrectionHistoryEntry {
  at: string;
  input: string;
  output: string;
  modelKey: string;
}

export const HOTWORD_SUMMARY_SYSTEM_PROMPT = [
  "你是一个热词提取器。",
  "下面是成对的原文（可能含语音识别或输入错误）和修正后文本。",
  "提取用户经常使用、且容易被识别错误或写错的词语：专有名词、人名、公司和产品名称、专业领域术语、缩略语。",
  "严格排除常用词、日常词汇，以及仅由标点、大小写或语气词引起的修正；不要提取整句。",
  "只输出 JSON 数组，元素是热词字符串，如 [\"热词一\",\"热词二\"]，不要输出任何解释。",
].join("\n");

export interface CorrectionAgentConfig {
  provider: string;
  model: string;
  thinkingOptionId: string;
  systemPrompt: string;
}

export function correctionConfigFingerprint(
  settings: CorrectionAgentConfig,
  hotwords: readonly string[] = [],
): string {
  const serialized = JSON.stringify([
    settings.provider,
    settings.model,
    settings.thinkingOptionId,
    settings.systemPrompt,
    hotwords,
  ]);
  let hash = 0x811c9dc5;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Placeholder templates use to splice the hotword list into a prompt. */
export const HOTWORDS_PLACEHOLDER = "{{hotwords}}";
const HOTWORDS_PLACEHOLDER_PATTERN = /\{\{\s*hotwords\s*\}\}/g;

export function hasHotwordsPlaceholder(template: string): boolean {
  return /\{\{\s*hotwords\s*\}\}/.test(template);
}

/** Replace every `{{hotwords}}` placeholder with the joined hotword list. */
export function applyHotwords(
  template: string,
  hotwords: readonly string[],
): string {
  const joined = hotwords.length > 0 ? hotwords.join(" ") : "（暂无）";
  return template.replace(HOTWORDS_PLACEHOLDER_PATTERN, joined);
}

export const CORRECTION_USER_PROMPT_TEMPLATE = [
  "<context>",
  "{{context}}",
  "</context>",
  "",
  "<hotwords>",
  "{{hotwords}}",
  "</hotwords>",
  "",
  "<input>",
  "{{input}}",
  "</input>",
  "",
  "只输出 <input> 的修正结果。",
].join("\n");

/**
 * Fill the user-prompt template. Substitution is single-pass, so placeholder
 * lookalikes inside the values themselves are never re-expanded.
 */
/** Minimal-mode note telling the receiving agent this is ASR output. */
export const SPEECH_TRANSCRIPT_ANNOTATION =
  "【语音转写说明：以下文本来自语音识别转写，可能存在错别字、同音字、漏字及标点断句错误，请结合上下文自行修正理解后回答，不要把转写中的错误当作精确输入。】";

/** Prefix speech-recognition text with the note above (idempotent). */
export function annotateSpeechText(text: string): string {
  if (text.trimStart().startsWith(SPEECH_TRANSCRIPT_ANNOTATION)) {
    return text;
  }
  return `${SPEECH_TRANSCRIPT_ANNOTATION}\n${text}`;
}

export function buildCorrectionPrompt(
  text: string,
  hotwords: readonly string[] = [],
  context = "",
): string {
  const values: Record<string, string> = {
    context,
    hotwords: hotwords.join(" "),
    input: text,
  };
  return CORRECTION_USER_PROMPT_TEMPLATE.replace(
    /\{\{(context|hotwords|input)\}\}/g,
    (_match, key: string) => values[key] ?? "",
  );
}

export function buildHotwordSummaryPrompt(
  entries: readonly CorrectionHistoryEntry[],
): string {
  const pairs = entries
    .map(
      (entry, index) =>
        `#${index + 1}\n原文：${entry.input}\n修正：${entry.output}`,
    )
    .join("\n\n");
  return ["请从下面的历史记录中提取热词，只输出 JSON 数组：", pairs].join(
    "\n\n",
  );
}

/** Parse a summary reply (JSON array preferred, plain lines tolerated). */
export function parseHotwordCandidates(raw: string): string[] {
  const cleaned: string[] = [];
  const accept = (value: unknown) => {
    if (typeof value !== "string") return;
    const term = value.trim().replace(/^["'“”‘’`*]+|["'“”‘’`*]+$/g, "").trim();
    if (term.length < 2 || term.length > 24) return;
    if (/[。！？；，,.!?;:]/.test(term)) return;
    cleaned.push(term);
  };

  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) accept(item);
      return dedupeHotwords(cleaned);
    }
  } catch {
    // Fall through to line-based parsing.
  }
  for (const line of trimmed.split(/\r?\n/)) {
    accept(line.replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, ""));
  }
  return dedupeHotwords(cleaned);
}

function dedupeHotwords(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const term of terms) {
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(term);
  }
  return result;
}

/** Unwrap a legacy `{"text": ...}` reply if a model still returns one. */
function unwrapLegacyJson(candidate: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return undefined;
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed) ||
    Object.keys(parsed).length !== 1
  ) {
    return undefined;
  }
  const text = (parsed as { text?: unknown }).text;
  return typeof text === "string" ? text : undefined;
}

export function parseCorrectionResponse(response: string): string {
  const trimmed = response.trim();
  if (!trimmed) {
    throw new Error("修正智能体没有返回任何内容");
  }

  const legacy = unwrapLegacyJson(trimmed);
  if (legacy !== undefined) {
    if (!legacy.trim()) throw new Error("修正智能体没有返回任何内容");
    return legacy;
  }

  const fenced = trimmed.match(/^```[^\n`]*\n([\s\S]*?)\n```$/);
  if (fenced) {
    const inner = fenced[1].trim();
    if (inner) {
      const unwrapped = unwrapLegacyJson(inner);
      if (unwrapped !== undefined && !unwrapped.trim()) {
        throw new Error("修正智能体没有返回任何内容");
      }
      return unwrapped ?? inner;
    }
  }

  return trimmed;
}

/** Accept either an API base URL or a full chat-completions endpoint. */
export function normalizeChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/chat/completions")
    ? trimmed
    : `${trimmed}/chat/completions`;
}

/** Derive the models endpoint from a base URL or chat-completions URL. */
export function normalizeModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/, "");
  return `${trimmed}/models`;
}

/** Zenny's local HTTP service, which also offers the /api/polish endpoint. */
export const DEFAULT_ZENNY_SERVICE_URL = "http://127.0.0.1:8767";

/**
 * Accept a Zenny service root, an /api base, or the full polish endpoint.
 * The endpoint itself is POST /api/polish.
 */
export function normalizeZennyPolishUrl(baseUrl: string): string {
  const trimmed = (baseUrl.trim() || DEFAULT_ZENNY_SERVICE_URL).replace(
    /\/+$/,
    "",
  );
  if (trimmed.endsWith("/api/polish")) return trimmed;
  if (trimmed.endsWith("/api")) return `${trimmed}/polish`;
  return `${trimmed}/api/polish`;
}

/** Read the polished text out of Zenny's /api/polish response. */
export function extractZennyPolishText(payload: unknown): string {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("Zenny 服务响应格式不符合预期");
  }
  const record = payload as Record<string, unknown>;
  if (record.success === false) {
    const error = asRecord(record.error);
    const message =
      (typeof record.message === "string" && record.message.trim()) ||
      (typeof error?.message === "string" && error.message.trim()) ||
      "";
    throw new Error(`Zenny 服务调用失败${message ? `：${message}` : ""}`);
  }
  const text = record.text;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Zenny 服务没有返回修正内容");
  }
  return text;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function numberField(value: unknown): number | undefined {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : undefined;
  return parsed !== undefined && Number.isFinite(parsed) && parsed >= 0
    ? parsed
    : undefined;
}

function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = numberField(value);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

/** Prices arrive per million tokens on some APIs and per token on others. */
function pricePerMillion(
  value: unknown,
  perToken: boolean,
): number | undefined {
  const parsed = numberField(value);
  return parsed === undefined ? undefined : perToken ? parsed * 1_000_000 : parsed;
}

function ambiguousPricePerMillion(value: unknown): number | undefined {
  const parsed = numberField(value);
  if (parsed === undefined) return undefined;
  // Per-token prices are far below one cent; per-million prices are not.
  return parsed < 0.01 ? parsed * 1_000_000 : parsed;
}

function extractDirectModelInfo(
  entry: Record<string, unknown>,
): DirectModelInfo | undefined {
  const id = typeof entry.id === "string" ? entry.id.trim() : "";
  if (!id) return undefined;

  const limit = asRecord(entry.limit);
  const limits = asRecord(entry.limits);
  const topProvider = asRecord(entry.top_provider);
  const pricing = asRecord(entry.pricing);
  const goTextCost = asRecord(asRecord(entry.cost)?.text);
  const goInputCost = asRecord(goTextCost?.input);
  const goCacheCost = asRecord(goInputCost?.cache);

  const name =
    typeof entry.name === "string" && entry.name.trim() && entry.name.trim() !== id
      ? entry.name.trim()
      : undefined;
  const contextWindow = firstNumber(
    limit?.context,
    limits?.max_input_tokens,
    entry.context_length,
    entry.context_window,
    entry.max_context_length,
    entry.max_input_tokens,
    entry.input_token_limit,
    entry.contextWindow,
  );
  const maxOutputTokens = firstNumber(
    limit?.output,
    limits?.max_output_tokens,
    topProvider?.max_completion_tokens,
    entry.max_output_tokens,
    entry.max_completion_tokens,
    entry.output_token_limit,
  );
  const inputCostPerMillion =
    pricePerMillion(goInputCost?.price, false) ??
    pricePerMillion(entry.input_cost_per_1m_tokens, false) ??
    pricePerMillion(entry.input_price_per_million, false) ??
    pricePerMillion(entry.input_cost_per_token, true) ??
    pricePerMillion(pricing?.prompt, true) ??
    ambiguousPricePerMillion(pricing?.input);
  const outputCostPerMillion =
    pricePerMillion(asRecord(goTextCost?.output)?.price, false) ??
    pricePerMillion(entry.output_cost_per_1m_tokens, false) ??
    pricePerMillion(entry.output_price_per_million, false) ??
    pricePerMillion(entry.output_cost_per_token, true) ??
    pricePerMillion(pricing?.completion, true) ??
    ambiguousPricePerMillion(pricing?.output);
  const cachedInputCostPerMillion =
    pricePerMillion(goCacheCost?.read, false) ??
    pricePerMillion(entry.cached_input_cost_per_token, true) ??
    pricePerMillion(entry.cache_read_cost_per_token, true) ??
    pricePerMillion(pricing?.cache_read, true) ??
    pricePerMillion(pricing?.cached, true);

  return {
    id,
    name,
    ...(contextWindow !== undefined
      ? { contextWindow: Math.round(contextWindow) }
      : {}),
    ...(maxOutputTokens !== undefined
      ? { maxOutputTokens: Math.round(maxOutputTokens) }
      : {}),
    ...(inputCostPerMillion !== undefined ? { inputCostPerMillion } : {}),
    ...(outputCostPerMillion !== undefined ? { outputCostPerMillion } : {}),
    ...(cachedInputCostPerMillion !== undefined
      ? { cachedInputCostPerMillion }
      : {}),
  };
}

/** Read model infos (id, limits, pricing) out of a `/models` response. */
export function extractDirectModels(payload: unknown): DirectModelInfo[] {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("接口返回格式不符合预期（缺少 data 模型列表）");
  }
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) {
    throw new Error("接口返回格式不符合预期（缺少 data 模型列表）");
  }
  const byId = new Map<string, DirectModelInfo>();
  for (const entry of data) {
    const record = asRecord(entry);
    if (!record) continue;
    const info = extractDirectModelInfo(record);
    if (info && !byId.has(info.id)) byId.set(info.id, info);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** Read token usage out of an OpenAI-compatible chat response. */
export function extractChatUsage(payload: unknown): TokenUsage | undefined {
  const usage = asRecord(asRecord(payload)?.usage);
  if (!usage) return undefined;
  const inputTokens =
    firstNumber(usage.prompt_tokens, usage.input_tokens) ?? 0;
  const outputTokens =
    firstNumber(usage.completion_tokens, usage.output_tokens) ?? 0;
  const cachedTokens =
    firstNumber(
      asRecord(usage.prompt_tokens_details)?.cached_tokens,
      usage.cache_read_input_tokens,
      usage.cached_tokens,
    ) ?? 0;
  const costUsd = numberField(usage.cost);
  if (!inputTokens && !outputTokens && !cachedTokens && costUsd === undefined) {
    return undefined;
  }
  return {
    inputTokens: Math.round(inputTokens),
    cachedTokens: Math.round(Math.min(cachedTokens, inputTokens || cachedTokens)),
    outputTokens: Math.round(outputTokens),
    ...(costUsd !== undefined ? { costUsd } : {}),
  };
}

export interface ModelPricing {
  inputCostPerMillion?: number;
  outputCostPerMillion?: number;
  cachedInputCostPerMillion?: number;
}

/** Estimate a call's cost; needs both input and output prices to count. */
export function estimateCostUsd(
  usage: TokenUsage,
  pricing: ModelPricing | undefined,
): number | undefined {
  if (usage.costUsd !== undefined) return usage.costUsd;
  if (
    pricing?.inputCostPerMillion === undefined ||
    pricing.outputCostPerMillion === undefined
  ) {
    return undefined;
  }
  const cached = Math.min(usage.cachedTokens, usage.inputTokens);
  const uncached = Math.max(usage.inputTokens - cached, 0);
  const cachedRate =
    pricing.cachedInputCostPerMillion ?? pricing.inputCostPerMillion;
  return (
    (uncached * pricing.inputCostPerMillion +
      cached * cachedRate +
      usage.outputTokens * pricing.outputCostPerMillion) /
    1_000_000
  );
}

export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens < 1_000) return String(Math.round(tokens));
  if (tokens < 1_000_000) {
    const value = tokens / 1_000;
    return `${Number.isInteger(value) ? value : value.toFixed(1)}K`;
  }
  const value = tokens / 1_000_000;
  return `${Number.isInteger(value) ? value : value.toFixed(1).replace(/\.0$/, "")}M`;
}

export function formatUsdAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return "$0";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  if (amount < 1) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}

/** One-line reference info (limits and prices) for a model picker row. */
export function formatDirectModelMeta(info: DirectModelInfo): string {
  const parts: string[] = [];
  if (info.name) parts.push(info.name);
  if (info.contextWindow) {
    parts.push(`上下文 ${formatTokenCount(info.contextWindow)}`);
  }
  if (info.maxOutputTokens) {
    parts.push(`最大输出 ${formatTokenCount(info.maxOutputTokens)}`);
  }
  if (
    info.inputCostPerMillion !== undefined ||
    info.outputCostPerMillion !== undefined
  ) {
    const pricing: string[] = [];
    if (info.inputCostPerMillion !== undefined) {
      pricing.push(`输入 ${formatUsdAmount(info.inputCostPerMillion)}`);
    }
    if (info.cachedInputCostPerMillion !== undefined) {
      pricing.push(`缓存 ${formatUsdAmount(info.cachedInputCostPerMillion)}`);
    }
    if (info.outputCostPerMillion !== undefined) {
      pricing.push(`输出 ${formatUsdAmount(info.outputCostPerMillion)}`);
    }
    parts.push(`${pricing.join(" · ")}/1M token`);
  }
  return parts.join(" · ");
}

/** Read the assistant text out of an OpenAI-compatible chat response. */
export function extractChatCompletionText(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("直连 API 响应格式不符合预期");
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error("直连 API 响应中没有内容");
  }
  const message = (choices[0] as { message?: { content?: unknown } })?.message;
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const text = content
      .filter(
        (part): part is { type: "text"; text: string } =>
          typeof part === "object" &&
          part !== null &&
          (part as { type?: unknown }).type === "text" &&
          typeof (part as { text?: unknown }).text === "string",
      )
      .map((part) => part.text)
      .join("");
    if (text) return text;
  }
  throw new Error("直连 API 响应格式不符合预期");
}
