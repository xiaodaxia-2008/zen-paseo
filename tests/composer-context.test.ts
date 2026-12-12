import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAgentChatComposer } from "../shared/composer-context.ts";

describe("isAgentChatComposer", () => {
  it("shows AI correction before and after an Agent's first message", () => {
    assert.equal(isAgentChatComposer("draft"), true);
    assert.equal(isAgentChatComposer("agent"), true);
  });

  it("does not add AI correction to the New workspace composer", () => {
    assert.equal(isAgentChatComposer("new-workspace"), false);
  });
});
