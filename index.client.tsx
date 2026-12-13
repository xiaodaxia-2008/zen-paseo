import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  AiCorrectionAction,
  AiCorrectionModePill,
  AiCorrectionModeSelect,
  AiCorrectionPill,
  correctComposer,
} from "./client/ai-correction-action";
import { AiCorrectionSettings } from "./client/ai-correction-settings";
import { FileLinkMessage } from "./client/file-link-message";
import { aiCorrectionRpc } from "./shared/ai-correction";
import {
  extractFileReferences,
  FileLinkMessageDataSchema,
} from "./shared/file-refs";

const TIMELINE_KIND = "file-link-message";

export default function contribute(client: PluginClientContext) {
  const removeCorrectionAction = client.addAction({
    id: "ai-correct",
    title: "AI 修正输入内容",
    icon: "Sparkles",
    context: "agent",
    async run({ agent, composers, rpc }) {
      await correctComposer(
        () => composers({ agentId: agent.id })[0],
        (text) => rpc(aiCorrectionRpc, { text }),
      );
    },
  });
  const removeCorrectionKeybinding = client.addKeybinding({
    action: "ai-correct",
    combo: "Mod+Shift+L",
  });
  const removeCorrectionCommand = client.addCommandCenterItem({
    id: "ai-correct",
    action: "ai-correct",
    keywords: ["rewrite", "polish", "修正", "润色"],
  });
  const removeCorrectionComposerItem = client.addComposerItem({
    id: "ai-correct",
    Component: AiCorrectionAction,
  });
  const removeCorrectionModeItem = client.addComposerItem({
    id: "ai-correct-mode",
    Component: AiCorrectionModeSelect,
  });
  const removeCorrectionPill = client.addComposerPillItem({
    id: "ai-correct-mobile",
    title: "AI 修正",
    Component: AiCorrectionPill,
  });
  const removeCorrectionModePill = client.addComposerPillItem({
    id: "ai-correct-mode-pill",
    title: "AI 修正模式",
    Component: AiCorrectionModePill,
  });
  const removeCorrectionSettings = client.addSettingsScreen({
    id: "ai-correction",
    title: "AI 修正",
    icon: "Sparkles",
    Component: AiCorrectionSettings,
  });

  const removeTransformer = client.addTimelineTransformer({
    id: "file-link-message-transformer",
    query: { itemType: "assistant_message" },
    transform({ item, phase }) {
      const references = extractFileReferences(item.text);
      if (references.length === 0) {
        return undefined;
      }

      return {
        items: [
          {
            type: "plugin",
            id: item.messageId ? `zen-paseo:${item.messageId}` : undefined,
            kind: TIMELINE_KIND,
            version: 1,
            data: {
              text: item.text,
              phase,
              references,
            },
          },
        ],
      };
    },
  });

  const removeRenderer = client.addTimelineRenderer({
    kind: TIMELINE_KIND,
    version: 1,
    schema: FileLinkMessageDataSchema,
    Component: FileLinkMessage,
  });

  return () => {
    removeRenderer();
    removeTransformer();
    removeCorrectionSettings();
    removeCorrectionPill();
    removeCorrectionModePill();
    removeCorrectionComposerItem();
    removeCorrectionModeItem();
    removeCorrectionCommand();
    removeCorrectionKeybinding();
    removeCorrectionAction();
  };
}
