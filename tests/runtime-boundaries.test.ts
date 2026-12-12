import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

function importedModules(source: string): string[] {
  return Array.from(
    source.matchAll(/(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g),
    (match) => match[1],
  );
}

describe("plugin runtime boundaries", () => {
  it("keeps client-only packages out of the server bundle", () => {
    const forbidden = new Set([
      "@getpaseo/client",
      "@getpaseo/plugin/client",
      "@getpaseo/plugin/client/ui",
      "react",
      "react-native",
    ]);

    for (const path of ["index.server.ts", ...sourceFiles("server")]) {
      const imports = importedModules(readFileSync(path, "utf8"));
      assert.deepEqual(
        imports.filter((module) => forbidden.has(module)),
        [],
        `${path} imports a client-only package`,
      );
    }
  });

  it("keeps server-only packages out of the client bundle", () => {
    for (const path of ["index.client.tsx", ...sourceFiles("client")]) {
      const imports = importedModules(readFileSync(path, "utf8"));
      assert.deepEqual(
        imports.filter(
          (module) =>
            module === "@getpaseo/plugin/server" || module.startsWith("node:"),
        ),
        [],
        `${path} imports a server-only package`,
      );
    }
  });
});
