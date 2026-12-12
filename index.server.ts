import type { PluginServerContext } from "@getpaseo/plugin/server";
import { correctInput, fetchDirectModels } from "./server/ai-correction";
import { checkExistingFiles } from "./server/check-files";
import { aiCorrectionRpc, directModelsRpc } from "./shared/ai-correction";
import { aiCorrectionSettings } from "./shared/ai-correction-settings";
import { checkFilesRpc } from "./shared/check-files";

export default function contribute(server: PluginServerContext) {
  const correctionSettings = server.registerSettings(aiCorrectionSettings);
  server.handle(aiCorrectionRpc, (input, { paseo }) =>
    correctInput(input, paseo, correctionSettings),
  );
  server.handle(directModelsRpc, fetchDirectModels);
  server.handle(checkFilesRpc, checkExistingFiles);
  return () => {};
}
