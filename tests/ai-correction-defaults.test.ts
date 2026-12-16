import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aiCorrectionQuickModeSettings,
  aiCorrectionSettings,
} from "../shared/ai-correction-settings.ts";

describe("AI correction defaults", () => {
  it("defaults the host backend to direct API mode", () => {
    const values = aiCorrectionSettings.schema.parse({});
    assert.equal(values.backend, "direct");
  });

  it("defaults the composer pill mode to direct API mode", () => {
    const values = aiCorrectionQuickModeSettings.schema.parse({});
    assert.equal(values.mode, "direct");
  });
});
