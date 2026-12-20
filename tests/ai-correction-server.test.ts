import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { aiCorrectionSettings } from "../shared/ai-correction-settings.ts";

// The server module resolves its history/usage files at import time, so the
// temporary home must be set before it is loaded.
const home = await mkdtemp(join(tmpdir(), "zen-paseo-test-"));
process.env.PASEO_HOME = home;
const { correctInput } = await import("../server/ai-correction.ts");

const historyFile = join(
  home,
  "plugin-settings",
  "zen-paseo",
  "ai-correction-history.json",
);

type CapturedRequest = { url: string; body: Record<string, unknown> };
let captured: CapturedRequest | undefined;

function mockFetch(reply: unknown): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    captured = {
      url: String(input),
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    };
    return new Response(JSON.stringify(reply), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

function settingsFor(values: Record<string, unknown>) {
  const parsed = aiCorrectionSettings.schema.parse(values);
  return {
    read: async () => ({ status: "ready", values: parsed }),
  } as never;
}

describe("correctInput server paths", () => {
  beforeEach(async () => {
    captured = undefined;
    await rm(historyFile, { force: true });
  });

  after(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it("keeps direct API mode working against an OpenAI-compatible endpoint", async () => {
    mockFetch({
      choices: [{ message: { content: "这是修正后的文本。" } }],
    });
    const result = await correctInput(
      { text: "这是需要修正的文本", mode: "direct" },
      {} as never,
      settingsFor({
        backend: "direct",
        apiBaseUrl: "http://127.0.0.1:9999/v1",
        apiModel: "test-model",
      }),
    );

    assert.equal(result.text, "这是修正后的文本。");
    assert.equal(captured?.url, "http://127.0.0.1:9999/v1/chat/completions");
    assert.equal(captured?.body.model, "test-model");
  });

  it("calls Zenny's polish endpoint with the plugin hotwords as context", async () => {
    await mkdir(join(home, "plugin-settings", "zen-paseo"), { recursive: true });
    await writeFile(
      historyFile,
      JSON.stringify({
        version: 1,
        values: { entries: [], summarizedCount: 0, hotwords: ["Paseo", "Zenny"] },
      }),
    );
    mockFetch({ success: true, text: "Zenny 修正结果" });

    const result = await correctInput(
      { text: "zenny 修正结果", mode: "zenny" },
      {} as never,
      settingsFor({
        backend: "zenny",
        zennyBaseUrl: "http://127.0.0.1:8767",
      }),
    );

    assert.equal(result.text, "Zenny 修正结果");
    assert.equal(captured?.url, "http://127.0.0.1:8767/api/polish");
    assert.equal(captured?.body.text, "zenny 修正结果");
    assert.equal(captured?.body.context, "Paseo Zenny");
  });
});
