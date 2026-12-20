import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  annotateSpeechText,
  applyHotwords,
  buildCorrectionPrompt,
  buildHotwordSummaryPrompt,
  correctionConfigFingerprint,
  estimateCostUsd,
  extractChatCompletionText,
  extractChatUsage,
  extractDirectModels,
  extractZennyPolishText,
  formatDirectModelMeta,
  formatTokenCount,
  formatUsdAmount,
  hasHotwordsPlaceholder,
  normalizeChatCompletionsUrl,
  normalizeModelsUrl,
  normalizeZennyPolishUrl,
  parseCorrectionResponse,
  parseHotwordCandidates,
} from "../shared/ai-correction.ts";

describe("buildCorrectionPrompt", () => {
  it("wraps the text in an input tag with empty context by default", () => {
    const prompt = buildCorrectionPrompt('修正这段话\n```ts\nconst x = "ok";\n```');
    assert.match(prompt, /<input>\n修正这段话/);
    assert.ok(prompt.includes('const x = "ok";'));
    assert.match(prompt, /<context>\n\n<\/context>/);
    assert.match(prompt, /<hotwords>\n\n<\/hotwords>/);
    assert.match(prompt, /只输出 <input> 的修正结果。/);
  });

  it("does not wrap the text or the expected reply in JSON", () => {
    const prompt = buildCorrectionPrompt("你好世界");
    assert.ok(!prompt.includes('"input"'));
    assert.ok(!prompt.includes('{"text"'));
  });

  it("adds hotwords inside the hotwords tag when provided", () => {
    const prompt = buildCorrectionPrompt("我用Paseo这个工具", [
      "Paseo",
      "OpenCode Go",
    ]);
    assert.match(prompt, /<hotwords>\nPaseo OpenCode Go\n<\/hotwords>/);
  });

  it("inserts provided context inside the context tag", () => {
    const prompt = buildCorrectionPrompt("他用这个写代码", ["Paseo"], "卡片上写着 Paseo");
    assert.match(prompt, /<context>\n卡片上写着 Paseo\n<\/context>/);
  });

  it("does not re-expand placeholders inside the values", () => {
    const prompt = buildCorrectionPrompt("{{hotwords}} 的问题", ["Paseo"]);
    assert.ok(prompt.includes("<input>\n{{hotwords}} 的问题\n</input>"));
    assert.match(prompt, /<hotwords>\nPaseo\n<\/hotwords>/);
  });
});

describe("annotateSpeechText", () => {
  it("prefixes the text with the speech-recognition note", () => {
    const annotated = annotateSpeechText("我去公园散步");
    assert.match(annotated, /^【语音转写说明：/);
    assert.ok(annotated.endsWith("我去公园散步"));
    assert.match(annotated, /自行修正理解后回答/);
  });

  it("is idempotent", () => {
    const once = annotateSpeechText("我去公园散步");
    assert.equal(annotateSpeechText(once), once);
  });
});

describe("hotword placeholders", () => {
  it("detects and replaces {{hotwords}} in templates", () => {
    assert.equal(hasHotwordsPlaceholder("热词：{{hotwords}}。"), true);
    assert.equal(hasHotwordsPlaceholder("没有占位符"), false);
    assert.equal(
      applyHotwords("热词：{{hotwords}}，再次：{{ hotwords }}", ["甲", "乙"]),
      "热词：甲 乙，再次：甲 乙",
    );
  });

  it("substitutes a placeholder when the list is empty", () => {
    assert.equal(applyHotwords("热词：{{hotwords}}", []), "热词：（暂无）");
  });

  it("changes the config fingerprint when hotwords change", () => {
    const base = {
      provider: "opencode",
      model: "opencode-go/model",
      thinkingOptionId: "",
      systemPrompt: "提示词 {{hotwords}}",
    };
    assert.notEqual(
      correctionConfigFingerprint(base, ["甲"]),
      correctionConfigFingerprint(base, ["乙"]),
    );
    assert.equal(
      correctionConfigFingerprint(base),
      correctionConfigFingerprint(base, []),
    );
  });
});

describe("hotword summary prompt and parsing", () => {
  it("formats original/corrected pairs", () => {
    const prompt = buildHotwordSummaryPrompt([
      { at: "t", input: "我用passio写代码", output: "我用Paseo写代码", modelKey: "m" },
    ]);
    assert.match(prompt, /原文：我用passio写代码/);
    assert.match(prompt, /修正：我用Paseo写代码/);
  });

  it("parses a JSON array response", () => {
    assert.deepEqual(parseHotwordCandidates('["Paseo", "OpenCode Go"]'), [
      "Paseo",
      "OpenCode Go",
    ]);
  });

  it("parses line-based replies and filters junk", () => {
    assert.deepEqual(
      parseHotwordCandidates("- Paseo\n2. OpenCode Go\nPaseo\nx\n这是一句完整的话。"),
      ["Paseo", "OpenCode Go"],
    );
  });
});

describe("correctionConfigFingerprint", () => {
  const base = {
    provider: "codex",
    model: "gpt-5",
    thinkingOptionId: "medium",
    systemPrompt: "Correct the input.",
  };

  it("is stable for the same model configuration", () => {
    assert.equal(
      correctionConfigFingerprint(base),
      correctionConfigFingerprint({ ...base }),
    );
  });

  it("changes when model behavior changes", () => {
    assert.notEqual(
      correctionConfigFingerprint(base),
      correctionConfigFingerprint({ ...base, thinkingOptionId: "high" }),
    );
    assert.notEqual(
      correctionConfigFingerprint(base),
      correctionConfigFingerprint({ ...base, systemPrompt: "Rewrite it." }),
    );
  });
});

describe("parseCorrectionResponse", () => {
  it("returns a plain-text response as-is", () => {
    assert.equal(
      parseCorrectionResponse("这是修正后的文本。"),
      "这是修正后的文本。",
    );
    assert.equal(
      parseCorrectionResponse("\n  这是修正后的文本。  \n"),
      "这是修正后的文本。",
    );
  });

  it("still unwraps a legacy strict JSON response", () => {
    assert.equal(
      parseCorrectionResponse('{"text":"这是修正后的文本。"}'),
      "这是修正后的文本。",
    );
  });

  it("still unwraps a legacy JSON fenced response", () => {
    assert.equal(
      parseCorrectionResponse('```json\n{"text":"修正结果"}\n```'),
      "修正结果",
    );
  });

  it("unwraps a plain fenced response", () => {
    assert.equal(
      parseCorrectionResponse("```\n这是修正后的文本。\n```"),
      "这是修正后的文本。",
    );
  });

  it("does not unwrap JSON that carries extra keys", () => {
    const response = '{"text":"修正后的文本。","extra":1}';
    assert.equal(parseCorrectionResponse(response), response);
  });

  it("rejects empty output", () => {
    assert.throws(() => parseCorrectionResponse(""), /没有返回任何内容/);
    assert.throws(() => parseCorrectionResponse("  \n "), /没有返回任何内容/);
    assert.throws(() => parseCorrectionResponse('{"text":""}'), /没有返回任何内容/);
  });
});

describe("normalizeChatCompletionsUrl", () => {
  it("appends the completions path to a base URL", () => {
    assert.equal(
      normalizeChatCompletionsUrl("https://api.openai.com/v1"),
      "https://api.openai.com/v1/chat/completions",
    );
    assert.equal(
      normalizeChatCompletionsUrl("https://api.openai.com/v1/"),
      "https://api.openai.com/v1/chat/completions",
    );
  });

  it("keeps a full endpoint and trims whitespace", () => {
    assert.equal(
      normalizeChatCompletionsUrl("  https://example.com/v1/chat/completions  "),
      "https://example.com/v1/chat/completions",
    );
  });
});

describe("normalizeModelsUrl", () => {
  it("derives the models endpoint from a base URL", () => {
    assert.equal(
      normalizeModelsUrl("https://api.openai.com/v1"),
      "https://api.openai.com/v1/models",
    );
    assert.equal(
      normalizeModelsUrl("https://api.openai.com/v1/"),
      "https://api.openai.com/v1/models",
    );
  });

  it("derives it from a full chat-completions URL", () => {
    assert.equal(
      normalizeModelsUrl("https://example.com/v1/chat/completions"),
      "https://example.com/v1/models",
    );
  });
});

describe("normalizeZennyPolishUrl", () => {
  it("appends the polish path to a service root", () => {
    assert.equal(
      normalizeZennyPolishUrl("http://127.0.0.1:8767"),
      "http://127.0.0.1:8767/api/polish",
    );
    assert.equal(
      normalizeZennyPolishUrl("http://127.0.0.1:8767/"),
      "http://127.0.0.1:8767/api/polish",
    );
  });

  it("handles an /api base and keeps a full endpoint", () => {
    assert.equal(
      normalizeZennyPolishUrl("http://127.0.0.1:8767/api"),
      "http://127.0.0.1:8767/api/polish",
    );
    assert.equal(
      normalizeZennyPolishUrl("  http://127.0.0.1:8767/api/polish  "),
      "http://127.0.0.1:8767/api/polish",
    );
  });

  it("falls back to the default service when empty", () => {
    assert.equal(
      normalizeZennyPolishUrl("  "),
      "http://127.0.0.1:8767/api/polish",
    );
  });
});

describe("extractZennyPolishText", () => {
  it("reads the polished text", () => {
    assert.equal(
      extractZennyPolishText({ success: true, text: "修正后的文本" }),
      "修正后的文本",
    );
  });

  it("rejects failed or empty responses", () => {
    assert.throws(
      () => extractZennyPolishText({ success: false, message: "模型未配置" }),
      /Zenny 服务调用失败：模型未配置/,
    );
    assert.throws(
      () => extractZennyPolishText({ success: true, text: "" }),
      /没有返回修正内容/,
    );
    assert.throws(() => extractZennyPolishText(null), /响应格式不符合预期/);
  });
});

describe("extractDirectModels", () => {
  it("reads limits and pricing from a Go-shaped response", () => {
    const models = extractDirectModels({
      data: [
        {
          id: "deepseek-v4.1-flash",
          name: "DeepSeek V4.1 Flash",
          limit: { context: 1_000_000, output: 384_000 },
          cost: {
            text: {
              input: { price: 0.15, cache: { read: 0.003 } },
              output: { price: 0.6 },
            },
          },
        },
      ],
    });
    assert.deepEqual(models, [
      {
        id: "deepseek-v4.1-flash",
        name: "DeepSeek V4.1 Flash",
        contextWindow: 1_000_000,
        maxOutputTokens: 384_000,
        inputCostPerMillion: 0.15,
        outputCostPerMillion: 0.6,
        cachedInputCostPerMillion: 0.003,
      },
    ]);
  });

  it("reads limits and per-token pricing from an OpenRouter-shaped response", () => {
    const models = extractDirectModels({
      data: [
        {
          id: "vendor/model-x",
          context_length: 200_000,
          top_provider: { max_completion_tokens: 16_384 },
          pricing: {
            prompt: "0.000001",
            completion: "0.000004",
            cache_read: "0.0000001",
          },
        },
      ],
    });
    assert.equal(models.length, 1);
    assert.equal(models[0]?.contextWindow, 200_000);
    assert.equal(models[0]?.maxOutputTokens, 16_384);
    assert.equal(models[0]?.inputCostPerMillion, 1);
    assert.equal(models[0]?.outputCostPerMillion, 4);
    assert.ok(
      Math.abs((models[0]?.cachedInputCostPerMillion ?? -1) - 0.1) < 1e-9,
    );
  });

  it("dedupes and sorts by id, skipping malformed entries", () => {
    const models = extractDirectModels({
      data: [
        { id: "gpt-5" },
        { id: "claude-sonnet" },
        { id: "gpt-5" },
        { id: " " },
        { name: "no-id" },
        "plain-string",
      ],
    });
    assert.deepEqual(
      models.map((model) => model.id),
      ["claude-sonnet", "gpt-5"],
    );
  });

  it("rejects payloads without a data list", () => {
    assert.throws(() => extractDirectModels(null), /缺少 data/);
    assert.throws(() => extractDirectModels({ models: [] }), /缺少 data/);
  });
});

describe("extractChatUsage and estimateCostUsd", () => {
  it("reads OpenAI-style usage with cached tokens", () => {
    assert.deepEqual(
      extractChatUsage({
        usage: {
          prompt_tokens: 10_000,
          completion_tokens: 500,
          total_tokens: 10_500,
          prompt_tokens_details: { cached_tokens: 4_000 },
        },
      }),
      { inputTokens: 10_000, cachedTokens: 4_000, outputTokens: 500 },
    );
  });

  it("estimates cost from per-million pricing", () => {
    const cost = estimateCostUsd(
      { inputTokens: 10_000, cachedTokens: 4_000, outputTokens: 500 },
      {
        inputCostPerMillion: 0.15,
        outputCostPerMillion: 0.6,
        cachedInputCostPerMillion: 0.003,
      },
    );
    // (6000 * 0.15 + 4000 * 0.003 + 500 * 0.6) / 1e6
    assert.ok(cost !== undefined && Math.abs(cost - 0.001212) < 1e-12);
  });

  it("returns undefined without complete pricing, actual cost wins", () => {
    assert.equal(
      estimateCostUsd(
        { inputTokens: 100, cachedTokens: 0, outputTokens: 10 },
        { inputCostPerMillion: 1 },
      ),
      undefined,
    );
    assert.equal(
      estimateCostUsd(
        { inputTokens: 100, cachedTokens: 0, outputTokens: 10, costUsd: 0.02 },
        undefined,
      ),
      0.02,
    );
  });

  it("returns undefined when usage is absent", () => {
    assert.equal(extractChatUsage({ choices: [] }), undefined);
    assert.equal(extractChatUsage({ usage: {} }), undefined);
  });
});

describe("token and price formatting", () => {
  it("formats token counts compactly", () => {
    assert.equal(formatTokenCount(0), "0");
    assert.equal(formatTokenCount(999), "999");
    assert.equal(formatTokenCount(1500), "1.5K");
    assert.equal(formatTokenCount(384_000), "384K");
    assert.equal(formatTokenCount(1_000_000), "1M");
    assert.equal(formatTokenCount(2_500_000), "2.5M");
  });

  it("formats USD amounts", () => {
    assert.equal(formatUsdAmount(0), "$0");
    assert.equal(formatUsdAmount(0.0012), "$0.0012");
    assert.equal(formatUsdAmount(0.15), "$0.150");
    assert.equal(formatUsdAmount(12.345), "$12.35");
  });

  it("builds the picker meta line", () => {
    assert.equal(
      formatDirectModelMeta({
        id: "deepseek-v4.1-flash",
        name: "DeepSeek V4.1 Flash",
        contextWindow: 1_000_000,
        maxOutputTokens: 384_000,
        inputCostPerMillion: 0.15,
        outputCostPerMillion: 0.6,
        cachedInputCostPerMillion: 0.003,
      }),
      "DeepSeek V4.1 Flash · 上下文 1M · 最大输出 384K · 输入 $0.150 · 缓存 $0.0030 · 输出 $0.600/1M token",
    );
    assert.equal(formatDirectModelMeta({ id: "plain" }), "");
  });
});

describe("extractChatCompletionText", () => {
  it("reads a plain string content", () => {
    assert.equal(
      extractChatCompletionText({
        choices: [{ message: { content: "你好世界" } }],
      }),
      "你好世界",
    );
  });

  it("joins text parts from an array content", () => {
    assert.equal(
      extractChatCompletionText({
        choices: [
          {
            message: {
              content: [
                { type: "text", text: "你好" },
                { type: "image_url", image_url: { url: "x" } },
                { type: "text", text: "世界" },
              ],
            },
          },
        ],
      }),
      "你好世界",
    );
  });

  it("rejects malformed payloads", () => {
    assert.throws(() => extractChatCompletionText(null), /格式不符合预期/);
    assert.throws(() => extractChatCompletionText({}), /没有内容/);
    assert.throws(
      () => extractChatCompletionText({ choices: [{ message: {} }] }),
      /格式不符合预期/,
    );
  });
});
