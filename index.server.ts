import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  correctInput,
  fetchDirectModels,
  summarizeHotwords,
} from "./server/ai-correction";
import { checkExistingFiles } from "./server/check-files";
import {
  aiCorrectionRpc,
  directModelsRpc,
  summarizeHotwordsRpc,
} from "./shared/ai-correction";
import {
  aiCorrectionHistorySettings,
  aiCorrectionSettings,
  aiCorrectionUsageSettings,
} from "./shared/ai-correction-settings";
import { checkFilesRpc } from "./shared/check-files";

export default function contribute(server: PluginServerContext) {
  const correctionSettings = server.registerSettings(aiCorrectionSettings);
  // Registered so clients can read/reset usage stats; the server persists
  // them directly (its settings handle is read-only).
  server.registerSettings(aiCorrectionUsageSettings);
  server.registerSettings(aiCorrectionHistorySettings);
  server.handle(aiCorrectionRpc, (input, { paseo }) =>
    correctInput(input, paseo, correctionSettings),
  );
  server.handle(directModelsRpc, fetchDirectModels);
  server.handle(summarizeHotwordsRpc, (input, { paseo }) =>
    summarizeHotwords(paseo, correctionSettings),
  );
  server.handle(checkFilesRpc, checkExistingFiles);
  return () => {};
}
