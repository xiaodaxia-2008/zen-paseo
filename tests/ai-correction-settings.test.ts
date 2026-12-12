import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatAiCorrectionModelLabel } from "../shared/ai-correction-settings.ts";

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
