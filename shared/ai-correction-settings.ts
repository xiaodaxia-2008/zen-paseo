import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const aiCorrectionSettings = defineSettings({
  id: "ai-correction",
  scope: "host",
  version: 1,
  schema: z.object({
    agentId: z.string().default(""),
  }),
});
