import { z } from "zod";

export const FileReferenceSchema = z.object({
  path: z.string(),
  lineStart: z.number().int().positive(),
  lineEnd: z.number().int().positive().optional(),
  raw: z.string(),
});

export type FileReference = z.infer<typeof FileReferenceSchema>;

export const FileLinkMessageDataSchema = z.object({
  text: z.string(),
  phase: z.enum(["streaming", "complete"]),
  references: z.array(FileReferenceSchema),
});

export type FileLinkMessageData = z.infer<typeof FileLinkMessageDataSchema>;

const LINE_HASH_RE = /^#[Ll]?(\d+)(?:[Cc]\d+)?(?:-?[Ll]?(\d+)(?:[Cc]\d+)?)?$/;
const LINE_COLON_RE = /^:(\d+)(?::\d+)?(?:-(\d+)(?::\d+)?)?$/;
const EXTENSION_RE = /\.[a-zA-Z][a-zA-Z0-9]{0,15}$/;
const FENCED_CODE_RE = /(^|\n)[ \t]*(```+|~~~+)[^\n]*\n[\s\S]*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|$)/g;
const MARKDOWN_LINK_RE = /\[([^\]]*)\]\(([^)\n]+)\)/g;
const INLINE_CODE_RE = /`([^`\n]+)`/g;
const PLAIN_REF_RE =
  /(?:[A-Za-z]:[\\/]|\/|\.{1,2}[\\/])?[^\s`"'()[\]{}<>,;!?]+?(?:#[Ll]?\d+(?:[Cc]\d+)?(?:-[Ll]?\d+(?:[Cc]\d+)?)?|:\d+(?::\d+)?(?:-\d+(?::\d+)?)?)(?=[)\s.,;!?'"`\]}]|$)/g;

function stripLeadingSlashBeforeWindowsDrive(filePath: string): string {
  return filePath.replace(/^[\\/]+(?=[A-Za-z]:[\\/])/, "");
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function stripFileUrl(target: string): string | null {
  let clean = target.trim();
  if (clean.startsWith("<") && clean.endsWith(">")) {
    clean = clean.slice(1, -1).trim();
  }

  // Strip optional markdown link title: `url "title"`
  const titleMatch = clean.match(/^(\S+)\s+["'][\s\S]*["']$/);
  if (titleMatch) {
    clean = titleMatch[1];
  }

  if (/^(?:https?|mailto|paseo|data|tel|javascript):/i.test(clean)) {
    return null;
  }

  if (/^file:\/\//i.test(clean)) {
    let rest = clean.replace(/^file:\/\//i, "");
    if (rest.startsWith("localhost/")) {
      rest = rest.slice("localhost".length);
    }
    // `file:///E:/path` -> `/E:/path` -> `E:/path`
    return stripLeadingSlashBeforeWindowsDrive(decodeSafe(rest));
  }

  const ideMatch = clean.match(/^(?:vscode|vscode-insiders|cursor):\/\/file\/(.+)$/i);
  if (ideMatch) {
    let rest = ideMatch[1];
    if (/^[\\/]*[A-Za-z]:[\\/]/.test(rest)) {
      return stripLeadingSlashBeforeWindowsDrive(decodeSafe(rest));
    }
    return decodeSafe(rest.startsWith("/") ? rest : `/${rest}`);
  }

  // Reject any other unknown URI schemes (`foo://...`)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(clean)) {
    return null;
  }

  return stripLeadingSlashBeforeWindowsDrive(clean);
}

function splitLineSuffix(input: string): {
  filePath: string;
  lineStart?: number;
  lineEnd?: number;
} {
  const hashIdx = input.lastIndexOf("#");
  if (hashIdx > 0) {
    const suffix = input.slice(hashIdx);
    const match = suffix.match(LINE_HASH_RE);
    if (match) {
      const start = Number.parseInt(match[1], 10);
      const end = match[2] ? Number.parseInt(match[2], 10) : undefined;
      return buildSplitResult(input.slice(0, hashIdx), start, end);
    }
  }

  // Match `:line`, `:line:col`, `:line-line`, `:line:col-line:col` at the end.
  // Require at least one char before `:` so we don't match empty paths, and avoid Windows drive `C:`.
  const colonMatch = input.match(/:(\d+(?::\d+)?(?:-\d+(?::\d+)?)?)$/);
  if (colonMatch && colonMatch.index !== undefined && colonMatch.index > 1) {
    const suffix = `:${colonMatch[1]}`;
    const match = suffix.match(LINE_COLON_RE);
    if (match) {
      const start = Number.parseInt(match[1], 10);
      const end = match[2] ? Number.parseInt(match[2], 10) : undefined;
      return buildSplitResult(input.slice(0, colonMatch.index), start, end);
    }
  }

  return { filePath: input };
}

function buildSplitResult(
  rawPath: string,
  start: number,
  end: number | undefined,
): { filePath: string; lineStart?: number; lineEnd?: number } {
  if (!Number.isFinite(start) || start <= 0) {
    return { filePath: rawPath };
  }
  if (end !== undefined && Number.isFinite(end) && end > start) {
    return { filePath: rawPath, lineStart: start, lineEnd: end };
  }
  return { filePath: rawPath, lineStart: start };
}

export function isLikelyFilePath(filePath: string): boolean {
  if (!filePath || filePath.length > 512) return false;
  if (/[\n\r*?<>|"]/.test(filePath)) return false;
  // Reject pure numbers, host:port, or IPv4-like strings
  if (/^\d+(?:\.\d+)*$/.test(filePath)) return false;
  if (/^localhost$/i.test(filePath)) return false;

  const hasSeparator = filePath.includes("/") || filePath.includes("\\");
  const hasExtension = EXTENSION_RE.test(filePath);
  return hasSeparator || hasExtension;
}

export function parseFileReference(raw: string): FileReference | null {
  const unschemed = stripFileUrl(raw);
  if (!unschemed) return null;

  const { filePath, lineStart, lineEnd } = splitLineSuffix(unschemed);
  if (lineStart === undefined) return null;

  const trimmedPath = stripLeadingSlashBeforeWindowsDrive(filePath.trim());
  if (!isLikelyFilePath(trimmedPath)) return null;

  return {
    path: trimmedPath,
    lineStart,
    ...(lineEnd !== undefined ? { lineEnd } : {}),
    raw,
  };
}

function maskRange(chars: string[], start: number, end: number): void {
  for (let i = start; i < end; i++) {
    chars[i] = " ";
  }
}

function normalizeDedupKey(ref: FileReference): string {
  const normalizedPath = ref.path.replace(/\\/g, "/").replace(/\/+/g, "/");
  return `${normalizedPath}:${ref.lineStart}${ref.lineEnd !== undefined ? `-${ref.lineEnd}` : ""}`;
}

export function extractFileReferences(markdown: string): FileReference[] {
  if (!markdown) return [];

  const chars = markdown.split("");
  const results: FileReference[] = [];
  const seen = new Set<string>();

  const pushRef = (ref: FileReference | null) => {
    if (!ref) return;
    const key = normalizeDedupKey(ref);
    if (seen.has(key)) return;
    seen.add(key);
    results.push(ref);
  };

  // 1. Mask fenced code blocks so stack traces / examples inside ```...``` are ignored.
  for (const match of markdown.matchAll(FENCED_CODE_RE)) {
    const start = match.index ?? 0;
    maskRange(chars, start, start + match[0].length);
  }

  let masked = chars.join("");

  // 2. Extract markdown links `[label](target)`.
  for (const match of masked.matchAll(MARKDOWN_LINK_RE)) {
    const start = match.index ?? 0;
    const label = match[1].trim();
    const target = match[2].trim();

    let ref = parseFileReference(target);
    if (!ref) {
      // Fallback: target is a plain file path without line number, while label carries `:line` or `#Lline`.
      const cleanTarget = stripFileUrl(target);
      const labelRef = parseFileReference(label);
      if (cleanTarget && isLikelyFilePath(cleanTarget) && labelRef) {
        ref = {
          path: cleanTarget,
          lineStart: labelRef.lineStart,
          ...(labelRef.lineEnd !== undefined ? { lineEnd: labelRef.lineEnd } : {}),
          raw: match[0],
        };
      }
    }

    pushRef(ref);
    maskRange(chars, start, start + match[0].length);
  }

  masked = chars.join("");

  // 3. Extract inline code spans `` `path:line` ``.
  for (const match of masked.matchAll(INLINE_CODE_RE)) {
    const start = match.index ?? 0;
    const content = match[1].trim();
    pushRef(parseFileReference(content));
    maskRange(chars, start, start + match[0].length);
  }

  masked = chars.join("");

  // 4. Extract plain-text file:line references.
  for (const match of masked.matchAll(PLAIN_REF_RE)) {
    const start = match.index ?? 0;
    // Skip URLs like `https://example.com/a.ts:10`
    const prefix = masked.slice(Math.max(0, start - 10), start);
    if (/https?:\/\/\S*$/i.test(prefix) || /:\/\//.test(prefix.slice(-4))) {
      continue;
    }
    pushRef(parseFileReference(match[0]));
  }

  return results;
}

export function formatReferenceLabel(
  filePath: string,
  baseDirs: readonly (string | null | undefined)[] = [],
): string {
  const normalized = stripLeadingSlashBeforeWindowsDrive(filePath).replace(
    /\\/g,
    "/",
  );
  const lower = normalized.toLowerCase();

  for (const base of baseDirs) {
    if (!base) continue;
    const normBase = base.replace(/\\/g, "/").replace(/\/+$/, "");
    if (!normBase) continue;
    const lowerBase = normBase.toLowerCase();
    if (lower.startsWith(`${lowerBase}/`)) {
      return normalized.slice(normBase.length + 1);
    }
  }

  return normalized;
}

function stripTargetLineSuffix(target: string): string | null {
  let clean = target.trim();
  let titleSuffix = "";
  const titleMatch = clean.match(/^(\S+)(\s+["'][\s\S]*["'])$/);
  if (titleMatch) {
    clean = titleMatch[1];
    titleSuffix = titleMatch[2];
  }

  const wrapped = clean.startsWith("<") && clean.endsWith(">");
  const inner = wrapped ? clean.slice(1, -1).trim() : clean;

  if (!parseFileReference(inner)) {
    return null;
  }

  const { filePath } = splitLineSuffix(inner);
  const cleanedPath = /^file:\/\//i.test(filePath)
    ? filePath
    : stripLeadingSlashBeforeWindowsDrive(filePath);
  const rebuilt = wrapped ? `<${cleanedPath}>` : cleanedPath;
  return `${rebuilt}${titleSuffix}`;
}

export function stripLineNumbersFromMarkdownLinks(markdown: string): string {
  if (!markdown) return markdown;

  const fencedRanges: Array<{ start: number; end: number }> = [];
  for (const match of markdown.matchAll(FENCED_CODE_RE)) {
    const start = match.index ?? 0;
    fencedRanges.push({ start, end: start + match[0].length });
  }

  const isInFencedCode = (index: number) =>
    fencedRanges.some((range) => index >= range.start && index < range.end);

  return markdown.replace(MARKDOWN_LINK_RE, (full, label, target, offset) => {
    if (isInFencedCode(offset)) return full;
    const stripped = stripTargetLineSuffix(target);
    if (!stripped) return full;
    return `[${label}](${stripped})`;
  });
}
