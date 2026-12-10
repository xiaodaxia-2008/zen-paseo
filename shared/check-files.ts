import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const checkFilesRpc = defineRpc({
  name: "files.check",
  input: z.object({
    paths: z.array(z.string()),
    workspaceDir: z.string().nullable().optional(),
    agentCwd: z.string().nullable().optional(),
  }),
  output: z.object({
    existingPaths: z.array(z.string()),
  }),
});
