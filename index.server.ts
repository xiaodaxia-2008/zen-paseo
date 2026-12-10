import type { PluginServerContext } from "@getpaseo/plugin/server";
import { checkExistingFiles } from "./server/check-files";
import { checkFilesRpc } from "./shared/check-files";

export default function contribute(server: PluginServerContext) {
  server.handle(checkFilesRpc, checkExistingFiles);
  return () => {};
}
