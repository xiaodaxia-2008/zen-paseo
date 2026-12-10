import {
  type FileReference,
  isLikelyFilePath,
  parseFileReference,
  stripFileUrl,
} from "./file-refs.ts";

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "del"; children: InlineNode[] }
  | { type: "code"; text: string; fileRef?: FileReference }
  | {
      type: "link";
      label: string;
      href: string;
      fileRef?: FileReference;
      filePathOnly?: string;
    }
  | { type: "file_ref"; text: string; fileRef: FileReference };

export type TableAlign = "left" | "center" | "right" | null;

export type MarkdownBlock =
  | { type: "heading"; level: number; inlines: InlineNode[] }
  | { type: "paragraph"; inlines: InlineNode[] }
  | { type: "code"; language: string; code: string }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; start: number; items: MarkdownBlock[][] }
  | {
      type: "table";
      headers: InlineNode[][];
      aligns: TableAlign[];
      rows: InlineNode[][][];
    }
  | { type: "hr" };

const PLAIN_INLINE_REF_RE =
  /(?:[A-Za-z]:[\\/]|\/|\.{1,2}[\\/])?[^\s`"'()[\]{}<>,;!?]+?(?:#[Ll]?\d+(?:[Cc]\d+)?(?:-[Ll]?\d+(?:[Cc]\d+)?)?|:\d+(?::\d+)?(?:-\d+(?::\d+)?)?)(?=[)\s.,;!?'"`\]}]|$)/;

function splitPlainFileRefs(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const rest = text.slice(cursor);
    const match = rest.match(PLAIN_INLINE_REF_RE);
    if (!match || match.index === undefined) {
      nodes.push({ type: "text", text: rest });
      break;
    }

    const matchStart = cursor + match.index;
    const prefix = text.slice(Math.max(0, matchStart - 10), matchStart);
    const isUrlPrefix =
      /https?:\/\/\S*$/i.test(prefix) || /:\/\//.test(prefix.slice(-4));
    const parsed = isUrlPrefix ? null : parseFileReference(match[0]);

    if (!parsed) {
      const advanceTo = matchStart + match[0].length;
      nodes.push({ type: "text", text: text.slice(cursor, advanceTo) });
      cursor = advanceTo;
      continue;
    }

    if (matchStart > cursor) {
      nodes.push({ type: "text", text: text.slice(cursor, matchStart) });
    }
    nodes.push({ type: "file_ref", text: match[0], fileRef: parsed });
    cursor = matchStart + match[0].length;
  }

  return nodes;
}

export function parseInlines(input: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let textBuffer = "";
  let i = 0;

  const flushText = () => {
    if (!textBuffer) return;
    for (const node of splitPlainFileRefs(textBuffer)) {
      const prev = nodes[nodes.length - 1];
      if (node.type === "text" && prev?.type === "text") {
        prev.text += node.text;
      } else {
        nodes.push(node);
      }
    }
    textBuffer = "";
  };

  const pushText = (chunk: string) => {
    textBuffer += chunk;
  };

  while (i < input.length) {
    const ch = input[i];

    // Escaped character
    if (ch === "\\" && i + 1 < input.length) {
      pushText(input[i + 1]);
      i += 2;
      continue;
    }

    // Inline code `...`
    if (ch === "`") {
      let ticks = 1;
      while (input[i + ticks] === "`") ticks++;
      const fence = "`".repeat(ticks);
      const close = input.indexOf(fence, i + ticks);
      if (close !== -1) {
        flushText();
        const codeText = input.slice(i + ticks, close).trim();
        const fileRef = parseFileReference(codeText) ?? undefined;
        nodes.push({ type: "code", text: input.slice(i + ticks, close), fileRef });
        i = close + ticks;
        continue;
      }
    }

    // Markdown link [label](target)
    if (ch === "[") {
      const closeBracket = input.indexOf("]", i + 1);
      if (closeBracket !== -1 && input[closeBracket + 1] === "(") {
        const closeParen = findClosingParen(input, closeBracket + 2);
        if (closeParen !== -1) {
          flushText();
          const label = input.slice(i + 1, closeBracket);
          const target = input.slice(closeBracket + 2, closeParen).trim();

          let fileRef = parseFileReference(target) ?? undefined;
          let filePathOnly: string | undefined;

          if (!fileRef) {
            const cleanTarget = stripFileUrl(target);
            if (cleanTarget && isLikelyFilePath(cleanTarget)) {
              const labelRef = parseFileReference(label.trim());
              if (labelRef) {
                fileRef = {
                  path: cleanTarget,
                  lineStart: labelRef.lineStart,
                  ...(labelRef.lineEnd !== undefined
                    ? { lineEnd: labelRef.lineEnd }
                    : {}),
                  raw: target,
                };
              } else {
                filePathOnly = cleanTarget;
              }
            }
          }

          nodes.push({
            type: "link",
            label: label || target,
            href: target,
            fileRef,
            filePathOnly,
          });
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Strikethrough ~~...~~
    if (input.startsWith("~~", i)) {
      const close = input.indexOf("~~", i + 2);
      if (close !== -1 && close > i + 2) {
        flushText();
        nodes.push({
          type: "del",
          children: parseInlines(input.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }

    // Strong **...** or __...__
    if (input.startsWith("**", i) || input.startsWith("__", i)) {
      const marker = input.slice(i, i + 2);
      const close = input.indexOf(marker, i + 2);
      if (close !== -1 && close > i + 2) {
        flushText();
        nodes.push({
          type: "strong",
          children: parseInlines(input.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }

    // Emphasis *...* or _..._
    if ((ch === "*" || ch === "_") && input[i + 1] !== " ") {
      const close = input.indexOf(ch, i + 1);
      if (close !== -1 && close > i + 1 && input[close - 1] !== " ") {
        flushText();
        nodes.push({
          type: "em",
          children: parseInlines(input.slice(i + 1, close)),
        });
        i = close + 1;
        continue;
      }
    }

    pushText(ch);
    i += 1;
  }

  flushText();
  return nodes;
}

function findClosingParen(input: string, start: number): number {
  let depth = 0;
  for (let i = start; i < input.length; i++) {
    const ch = input[i];
    if (ch === "\n") return -1;
    if (ch === "(") depth++;
    if (ch === ")") {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function parseTableSeparator(line: string): TableAlign[] | null {
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    if (cell.startsWith(":") && cell.endsWith(":")) aligns.push("center");
    else if (cell.endsWith(":")) aligns.push("right");
    else if (cell.startsWith(":")) aligns.push("left");
    else aligns.push(null);
  }
  return aligns;
}

export function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^[ \t]*(```+|~~~+)(.*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const language = fenceMatch[2].trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^[ \t]*(?:---+|\*\*\*+|___+)[ \t]*$/.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // ATX Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        inlines: parseInlines(headingMatch[2]),
      });
      i++;
      continue;
    }

    // Blockquote
    if (/^[ \t]*>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^[ \t]*>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^[ \t]*>[ \t]?/, ""));
        i++;
      }
      blocks.push({
        type: "blockquote",
        blocks: parseMarkdownBlocks(quoteLines.join("\n")),
      });
      continue;
    }

    // Table
    if (
      i + 1 < lines.length &&
      line.includes("|") &&
      parseTableSeparator(lines[i + 1]) !== null
    ) {
      const headers = splitTableRow(line).map((cell) => parseInlines(cell));
      const aligns = parseTableSeparator(lines[i + 1]) ?? [];
      i += 2;
      const rows: InlineNode[][][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]).map((cell) => parseInlines(cell)));
        i++;
      }
      blocks.push({ type: "table", headers, aligns, rows });
      continue;
    }

    // List
    const listMatch = line.match(/^([ \t]*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const ordered = /\d+\./.test(listMatch[2]);
      const start = ordered ? Number.parseInt(listMatch[2], 10) : 1;
      const items: MarkdownBlock[][] = [];

      while (i < lines.length) {
        const itemMatch = lines[i].match(/^([ \t]*)([-*+]|\d+\.)\s+(.*)$/);
        if (!itemMatch) break;
        const itemOrdered = /\d+\./.test(itemMatch[2]);
        if (itemOrdered !== ordered) break;

        const itemLines: string[] = [itemMatch[3]];
        i++;
        while (
          i < lines.length &&
          lines[i].trim() &&
          !/^([ \t]*)([-*+]|\d+\.)\s+/.test(lines[i]) &&
          !/^[ \t]*(```+|~~~+|#{1,6}\s|>)/.test(lines[i])
        ) {
          itemLines.push(lines[i].replace(/^[ \t]{2,}/, ""));
          i++;
        }
        items.push(parseMarkdownBlocks(itemLines.join("\n")));
      }

      blocks.push({ type: "list", ordered, start, items });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^[ \t]*(```+|~~~+|#{1,6}\s|>|---+|\*\*\*+|___+|([-*+]|\d+\.)\s+)/.test(
        lines[i],
      )
    ) {
      if (
        i + 1 < lines.length &&
        lines[i].includes("|") &&
        parseTableSeparator(lines[i + 1]) !== null
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({
      type: "paragraph",
      inlines: parseInlines(paraLines.join("\n")),
    });
  }

  return blocks;
}
