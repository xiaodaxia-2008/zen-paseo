import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractFileReferences,
  formatReferenceLabel,
  parseFileReference,
  stripLineNumbersFromMarkdownLinks,
} from "../shared/file-refs.ts";

describe("parseFileReference", () => {
  it("parses file:// URLs with #L line numbers and ranges", () => {
    assert.deepEqual(
      parseFileReference("file:///E:/AppSource/app/src/index.ts#L42"),
      {
        path: "E:/AppSource/app/src/index.ts",
        lineStart: 42,
        raw: "file:///E:/AppSource/app/src/index.ts#L42",
      },
    );

    assert.deepEqual(
      parseFileReference("file:///Users/alice/app/src/index.ts#L10-L25"),
      {
        path: "/Users/alice/app/src/index.ts",
        lineStart: 10,
        lineEnd: 25,
        raw: "file:///Users/alice/app/src/index.ts#L10-L25",
      },
    );
  });

  it("parses relative and Windows paths with :line, :line:col, and :line-line", () => {
    assert.deepEqual(parseFileReference("src/client/app.tsx:105"), {
      path: "src/client/app.tsx",
      lineStart: 105,
      raw: "src/client/app.tsx:105",
    });

    assert.deepEqual(parseFileReference("src/client/app.tsx:10:4"), {
      path: "src/client/app.tsx",
      lineStart: 10,
      raw: "src/client/app.tsx:10:4",
    });

    assert.deepEqual(parseFileReference("E:\\Work\\App\\src\\a.ts:12-20"), {
      path: "E:\\Work\\App\\src\\a.ts",
      lineStart: 12,
      lineEnd: 20,
      raw: "E:\\Work\\App\\src\\a.ts:12-20",
    });

    assert.deepEqual(parseFileReference("/E:/Work/App/src/a.ts:12"), {
      path: "E:/Work/App/src/a.ts",
      lineStart: 12,
      raw: "/E:/Work/App/src/a.ts:12",
    });

    assert.deepEqual(parseFileReference("\\C:\\Work\\App\\src\\a.ts:5"), {
      path: "C:\\Work\\App\\src\\a.ts",
      lineStart: 5,
      raw: "\\C:\\Work\\App\\src\\a.ts:5",
    });
  });

  it("parses vscode://file/ links", () => {
    assert.deepEqual(
      parseFileReference("vscode://file/E:/AppSource/foo/bar.ts:18:3"),
      {
        path: "E:/AppSource/foo/bar.ts",
        lineStart: 18,
        raw: "vscode://file/E:/AppSource/foo/bar.ts:18:3",
      },
    );
  });

  it("rejects non-file URLs, ports, timestamps, and IPv4 addresses", () => {
    assert.equal(parseFileReference("https://example.com:8080"), null);
    assert.equal(parseFileReference("http://localhost:3000/app.ts:10"), null);
    assert.equal(parseFileReference("192.168.1.1:80"), null);
    assert.equal(parseFileReference("localhost:3000"), null);
    assert.equal(parseFileReference("12:30"), null);
    assert.equal(parseFileReference("step:1"), null);
    assert.equal(parseFileReference("src/index.ts"), null);
  });
});

describe("extractFileReferences", () => {
  it("extracts markdown links, inline code, and plain text references without duplicates", () => {
    const markdown = [
      "Check [index.ts](file:///E:/AppSource/demo/src/index.ts#L12-L20) and `src/utils.ts:45`.",
      "Also see src/index.ts:12-20 or `src/utils.ts:45` again, plus src/helper.py:8:2.",
    ].join("\n");

    const refs = extractFileReferences(markdown);
    assert.deepEqual(
      refs.map((r) => ({ path: r.path, lineStart: r.lineStart, lineEnd: r.lineEnd })),
      [
        { path: "E:/AppSource/demo/src/index.ts", lineStart: 12, lineEnd: 20 },
        { path: "src/utils.ts", lineStart: 45, lineEnd: undefined },
        { path: "src/index.ts", lineStart: 12, lineEnd: 20 },
        { path: "src/helper.py", lineStart: 8, lineEnd: undefined },
      ],
    );
  });

  it("combines line number from markdown link label when target has none", () => {
    const refs = extractFileReferences(
      "See [app.tsx:88](file:///E:/AppSource/demo/app.tsx) for details.",
    );
    assert.deepEqual(
      refs.map((r) => ({ path: r.path, lineStart: r.lineStart })),
      [{ path: "E:/AppSource/demo/app.tsx", lineStart: 88 }],
    );
  });

  it("ignores fenced code blocks and web URLs", () => {
    const markdown = [
      "Visit https://example.com/src/main.ts:10 for docs.",
      "```ts",
      "// src/ignored.ts:99",
      "const port = 'localhost:3000';",
      "```",
      "Real reference: `src/real.ts:15`.",
    ].join("\n");

    const refs = extractFileReferences(markdown);
    assert.deepEqual(
      refs.map((r) => ({ path: r.path, lineStart: r.lineStart })),
      [{ path: "src/real.ts", lineStart: 15 }],
    );
  });
});

describe("formatReferenceLabel", () => {
  it("strips matching workspace or cwd prefix case-insensitively", () => {
    assert.equal(
      formatReferenceLabel("e:/AppSource/demo/src/index.ts", ["E:\\AppSource\\demo"]),
      "src/index.ts",
    );
    assert.equal(
      formatReferenceLabel("src/index.ts", ["/Users/alice/demo"]),
      "src/index.ts",
    );
  });
});

describe("stripLineNumbersFromMarkdownLinks", () => {
  it("strips line numbers from markdown link targets while keeping labels and fenced code intact", () => {
    const input = [
      "Check [index.ts:12](file:///E:/AppSource/demo/src/index.ts#L12-L20), [win.ts](/E:/AppSource/demo/src/win.ts#L5), and [app.tsx](src/app.tsx:42:5).",
      "Keep [docs](https://example.com:8080/page) untouched.",
      "```md",
      "[ignored](src/ignored.ts:10)",
      "```",
    ].join("\n");

    const expected = [
      "Check [index.ts:12](file:///E:/AppSource/demo/src/index.ts), [win.ts](E:/AppSource/demo/src/win.ts), and [app.tsx](src/app.tsx).",
      "Keep [docs](https://example.com:8080/page) untouched.",
      "```md",
      "[ignored](src/ignored.ts:10)",
      "```",
    ].join("\n");

    assert.equal(stripLineNumbersFromMarkdownLinks(input), expected);
  });
});
