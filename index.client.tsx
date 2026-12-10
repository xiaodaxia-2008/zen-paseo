import type { PluginClientContext } from "@getpaseo/plugin/client";
import { FileLinkMessage } from "./client/file-link-message";
import {
  extractFileReferences,
  FileLinkMessageDataSchema,
} from "./shared/file-refs";

const TIMELINE_KIND = "file-link-message";

export default function contribute(client: PluginClientContext) {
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
  };
}
