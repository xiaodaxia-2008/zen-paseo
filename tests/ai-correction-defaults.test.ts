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

  it("enables AI correction by default", () => {
    const values = aiCorrectionSettings.schema.parse({});
    assert.equal(values.enabled, true);
  });

  it("keeps AI correction switchable off", () => {
    const values = aiCorrectionSettings.schema.parse({ enabled: false });
    assert.equal(values.enabled, false);
  });
});
