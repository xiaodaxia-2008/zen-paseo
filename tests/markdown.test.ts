import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseInlines, parseMarkdownBlocks } from "../shared/markdown.ts";

describe("parseInlines", () => {
  it("parses markdown links with line numbers into fileRef", () => {
    const nodes = parseInlines("See [file.ts](file:///E:/demo/src/file.ts#L12-L20) now.");
    assert.equal(nodes.length, 3);
    assert.deepEqual(nodes[1], {
      type: "link",
      label: "file.ts",
      href: "file:///E:/demo/src/file.ts#L12-L20",
      fileRef: {
        path: "E:/demo/src/file.ts",
        lineStart: 12,
        lineEnd: 20,
        raw: "file:///E:/demo/src/file.ts#L12-L20",
      },
      filePathOnly: undefined,
    });
  });

  it("parses inline code with line numbers into clickable code node", () => {
    const nodes = parseInlines("Check `src/app.tsx:42` for details.");
    assert.equal(nodes.length, 3);
    assert.deepEqual(nodes[1], {
      type: "code",
      text: "src/app.tsx:42",
      fileRef: {
        path: "src/app.tsx",
        lineStart: 42,
        raw: "src/app.tsx:42",
      },
    });
  });

  it("parses plain text file:line references", () => {
    const nodes = parseInlines("Error at src/server.ts:99.");
    assert.equal(nodes.length, 3);
    assert.deepEqual(nodes[1], {
      type: "file_ref",
      text: "src/server.ts:99",
      fileRef: {
        path: "src/server.ts",
        lineStart: 99,
        raw: "src/server.ts:99",
      },
    });
  });
});

describe("parseMarkdownBlocks", () => {
  it("parses headings, lists, code blocks, and tables", () => {
    const md = [
      "# Summary",
      "",
      "- Check `src/a.ts:10`",
      "- And [b.ts:20](src/b.ts)",
      "",
      "```ts",
      "const x = 'src/ignored.ts:5';",
      "```",
    ].join("\n");

    const blocks = parseMarkdownBlocks(md);
    assert.equal(blocks[0].type, "heading");
    assert.equal(blocks[1].type, "list");
    assert.equal(blocks[2].type, "code");
  });
});
