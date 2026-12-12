import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aiCorrectionModelProviderLabel,
  formatAiCorrectionModelLabel,
} from "../shared/ai-correction-settings.ts";

describe("formatAiCorrectionModelLabel", () => {
  it("prefixes the model label with its provider", () => {
    assert.equal(
      formatAiCorrectionModelLabel("Claude", "Sonnet 4.5"),
      "Claude · Sonnet 4.5",
    );
  });

  it("keeps same-named models from different providers distinguishable", () => {
    assert.notEqual(
      formatAiCorrectionModelLabel("OpenAI", "GPT-5"),
      formatAiCorrectionModelLabel("Custom", "GPT-5"),
    );
  });

  it("falls back to the bare model label without a provider", () => {
    assert.equal(formatAiCorrectionModelLabel("", "GPT-5"), "GPT-5");
    assert.equal(formatAiCorrectionModelLabel("  ", "GPT-5"), "GPT-5");
  });
});

describe("aiCorrectionModelProviderLabel", () => {
  const labels = new Map([
    ["codex", "Codex"],
    ["opencode", "OpenCode"],
  ]);

  it("uses the Paseo provider label when the model ID has no sub-provider", () => {
    assert.equal(
      aiCorrectionModelProviderLabel("gpt-5.5", "codex", labels),
      "Codex",
    );
  });

  it("uses the display label when the ID prefix repeats the provider", () => {
    assert.equal(
      aiCorrectionModelProviderLabel(
        "opencode/muse-ember-1.1-free",
        "opencode",
        labels,
      ),
      "OpenCode",
    );
  });

  it("distinguishes sub-providers aggregated under one Paseo provider", () => {
    assert.equal(
      aiCorrectionModelProviderLabel(
        "opencode-go/muse-ember-1.1-free",
        "opencode",
        labels,
      ),
      "opencode-go",
    );
    assert.equal(
      aiCorrectionModelProviderLabel("ooioo/gpt-6-luna", "opencode", labels),
      "ooioo",
    );
    assert.equal(
      aiCorrectionModelProviderLabel(
        "anyrouter/gpt-6.1-sol",
        "opencode",
        labels,
      ),
      "anyrouter",
    );
  });

  it("falls back to the raw provider when no display label is known", () => {
    assert.equal(
      aiCorrectionModelProviderLabel("some-model", "unknown", labels),
      "unknown",
    );
  });
});
