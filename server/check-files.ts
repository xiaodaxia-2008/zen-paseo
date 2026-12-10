import { stat } from "node:fs/promises";
import path from "node:path";
import type { RpcInput } from "@getpaseo/plugin";
import type { checkFilesRpc } from "../shared/check-files";

function isWindowsAbsolute(target: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(target);
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.isFile();
  } catch {
    return false;
  }
}

export async function checkExistingFiles({
  paths,
  workspaceDir,
  agentCwd,
}: RpcInput<typeof checkFilesRpc>): Promise<{ existingPaths: string[] }> {
  const uniquePaths = Array.from(new Set(paths));

  const results = await Promise.all(
    uniquePaths.map(async (rawPath) => {
      const cleaned = rawPath.startsWith("./") ? rawPath.slice(2) : rawPath;
      const candidates: string[] = [];

      if (path.isAbsolute(cleaned) || isWindowsAbsolute(cleaned)) {
        candidates.push(cleaned);
      } else {
        if (workspaceDir) {
          candidates.push(path.resolve(workspaceDir, cleaned));
        }
        if (agentCwd && agentCwd !== workspaceDir) {
          candidates.push(path.resolve(agentCwd, cleaned));
        }
      }

      for (const candidate of candidates) {
        if (await fileExists(candidate)) {
          return rawPath;
        }
      }
      return null;
    }),
  );

  return {
    existingPaths: results.filter((value): value is string => value !== null),
  };
}
