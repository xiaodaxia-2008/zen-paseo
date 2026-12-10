import {
  openExternalUrl,
  type PluginTimelineItemProps,
  useAgent,
  useWorkspace,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useMemo } from "react";
import { Platform, Text, View } from "react-native";
import {
  type FileLinkMessageData,
  type FileReference,
  formatReferenceLabel,
} from "../shared/file-refs";
import {
  type InlineNode,
  type MarkdownBlock,
  parseMarkdownBlocks,
  type TableAlign,
} from "../shared/markdown";

const CODE_FONT_FAMILY = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});

function normalizeOpenPath(
  rawPath: string,
  workspaceDir: string | null | undefined,
): string {
  const withoutDotSlash = rawPath.startsWith("./") ? rawPath.slice(2) : rawPath;
  return formatReferenceLabel(withoutDotSlash, [workspaceDir]);
}

function createStyles(
  theme: PluginTimelineItemProps<FileLinkMessageData>["theme"],
  compact: boolean,
) {
  const fontSize = compact ? 14 : 15;
  const lineHeight = compact ? 20 : 22;
  const codeFontSize = compact ? 12.5 : 13;

  const body = {
    color: theme.colors.foreground,
    fontSize,
    lineHeight,
  };

  const headingSizes = [22, 19, 17, 15.5, 14.5, 14];

  return {
    column: {
      gap: compact ? 8 : 10,
    },
    body,
    heading: (level: number) => {
      const size = headingSizes[Math.min(Math.max(level, 1), 6) - 1];
      return {
        color:
          level >= 6 ? theme.colors.foregroundMuted : theme.colors.foreground,
        fontSize: size,
        lineHeight: Math.round(size * 1.35),
        fontWeight: "700" as const,
        marginTop: compact ? 4 : 6,
      };
    },
    strong: {
      fontWeight: "700" as const,
    },
    em: {
      fontStyle: "italic" as const,
    },
    del: {
      textDecorationLine: "line-through" as const,
    },
    inlineCode: {
      fontFamily: CODE_FONT_FAMILY,
      fontSize: codeFontSize,
      backgroundColor: theme.colors.surface2,
      color: theme.colors.foreground,
    },
    inlineCodeLink: {
      fontFamily: CODE_FONT_FAMILY,
      fontSize: codeFontSize,
      backgroundColor: theme.colors.surface2,
      color: theme.colors.accent,
      textDecorationLine: "underline" as const,
    },
    link: {
      color: theme.colors.accent,
      textDecorationLine: "underline" as const,
    },
    codeBlock: {
      backgroundColor: theme.colors.surface2,
      borderRadius: 8,
      padding: 12,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    codeBlockText: {
      fontFamily: CODE_FONT_FAMILY,
      fontSize: codeFontSize,
      lineHeight: Math.round(codeFontSize * 1.45),
      color: theme.colors.foreground,
    },
    blockquote: {
      borderLeftWidth: 3,
      borderLeftColor: theme.colors.border,
      paddingLeft: 12,
      gap: compact ? 6 : 8,
    },
    list: {
      gap: compact ? 4 : 6,
    },
    listItem: {
      flexDirection: "row" as const,
      alignItems: "flex-start" as const,
      gap: 8,
    },
    listMarker: {
      ...body,
      color: theme.colors.foregroundMuted,
      minWidth: 14,
    },
    listBody: {
      flex: 1,
      gap: 4,
    },
    hr: {
      height: 1,
      backgroundColor: theme.colors.border,
      marginVertical: 4,
    },
    table: {
      borderWidth: 1,
      borderColor: theme.colors.border,
      borderRadius: 8,
      overflow: "hidden" as const,
    },
    tableRow: {
      flexDirection: "row" as const,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.border,
    },
    tableLastRow: {
      flexDirection: "row" as const,
    },
    tableHeadRow: {
      backgroundColor: theme.colors.surface2,
    },
    tableCell: {
      flex: 1,
      paddingVertical: compact ? 6 : 8,
      paddingHorizontal: compact ? 8 : 10,
      borderRightWidth: 1,
      borderRightColor: theme.colors.border,
    },
    tableHeadText: {
      ...body,
      fontWeight: "700" as const,
    },
  };
}

type Styles = ReturnType<typeof createStyles>;

type OpenHandlers = {
  openFile(ref: Pick<FileReference, "path"> & Partial<FileReference>): void;
  openUrl(href: string): void;
};

function renderInlines(
  nodes: readonly InlineNode[],
  styles: Styles,
  handlers: OpenHandlers,
  keyPrefix: string,
): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case "text":
        return <Text key={key}>{node.text}</Text>;
      case "strong":
        return (
          <Text key={key} style={styles.strong}>
            {renderInlines(node.children, styles, handlers, key)}
          </Text>
        );
      case "em":
        return (
          <Text key={key} style={styles.em}>
            {renderInlines(node.children, styles, handlers, key)}
          </Text>
        );
      case "del":
        return (
          <Text key={key} style={styles.del}>
            {renderInlines(node.children, styles, handlers, key)}
          </Text>
        );
      case "code":
        if (node.fileRef) {
          const ref = node.fileRef;
          return (
            <Text
              key={key}
              accessibilityRole="link"
              onPress={() => handlers.openFile(ref)}
              style={styles.inlineCodeLink}
            >
              {node.text}
            </Text>
          );
        }
        return (
          <Text key={key} style={styles.inlineCode}>
            {node.text}
          </Text>
        );
      case "link":
        if (node.fileRef) {
          const ref = node.fileRef;
          return (
            <Text
              key={key}
              accessibilityRole="link"
              onPress={() => handlers.openFile(ref)}
              style={styles.link}
            >
              {node.label}
            </Text>
          );
        }
        if (node.filePathOnly) {
          const pathOnly = node.filePathOnly;
          return (
            <Text
              key={key}
              accessibilityRole="link"
              onPress={() => handlers.openFile({ path: pathOnly })}
              style={styles.link}
            >
              {node.label}
            </Text>
          );
        }
        return (
          <Text
            key={key}
            accessibilityRole="link"
            onPress={() => handlers.openUrl(node.href)}
            style={styles.link}
          >
            {node.label}
          </Text>
        );
      case "file_ref": {
        const ref = node.fileRef;
        return (
          <Text
            key={key}
            accessibilityRole="link"
            onPress={() => handlers.openFile(ref)}
            style={styles.link}
          >
            {node.text}
          </Text>
        );
      }
    }
  });
}

function textAlignStyle(align: TableAlign | undefined) {
  if (align === "center" || align === "right" || align === "left") {
    return { textAlign: align };
  }
  return undefined;
}

function renderBlocks(
  blocks: readonly MarkdownBlock[],
  styles: Styles,
  handlers: OpenHandlers,
  keyPrefix: string,
): ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case "heading":
        return (
          <Text key={key} style={styles.heading(block.level)}>
            {renderInlines(block.inlines, styles, handlers, key)}
          </Text>
        );
      case "paragraph":
        return (
          <Text key={key} style={styles.body}>
            {renderInlines(block.inlines, styles, handlers, key)}
          </Text>
        );
      case "code":
        return (
          <View key={key} style={styles.codeBlock}>
            <Text style={styles.codeBlockText}>{block.code}</Text>
          </View>
        );
      case "hr":
        return <View key={key} style={styles.hr} />;
      case "blockquote":
        return (
          <View key={key} style={styles.blockquote}>
            {renderBlocks(block.blocks, styles, handlers, key)}
          </View>
        );
      case "list":
        return (
          <View key={key} style={styles.list}>
            {block.items.map((itemBlocks, itemIndex) => (
              <View key={`${key}-item-${itemIndex}`} style={styles.listItem}>
                <Text style={styles.listMarker}>
                  {block.ordered ? `${block.start + itemIndex}.` : "•"}
                </Text>
                <View style={styles.listBody}>
                  {renderBlocks(
                    itemBlocks,
                    styles,
                    handlers,
                    `${key}-item-${itemIndex}`,
                  )}
                </View>
              </View>
            ))}
          </View>
        );
      case "table": {
        const totalRows = block.rows.length;
        return (
          <View key={key} style={styles.table}>
            <View
              style={[
                totalRows === 0 ? styles.tableLastRow : styles.tableRow,
                styles.tableHeadRow,
              ]}
            >
              {block.headers.map((cell, colIndex) => (
                <View
                  key={`${key}-h-${colIndex}`}
                  style={[
                    styles.tableCell,
                    colIndex === block.headers.length - 1
                      ? { borderRightWidth: 0 }
                      : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.tableHeadText,
                      textAlignStyle(block.aligns[colIndex]),
                    ]}
                  >
                    {renderInlines(
                      cell,
                      styles,
                      handlers,
                      `${key}-h-${colIndex}`,
                    )}
                  </Text>
                </View>
              ))}
            </View>
            {block.rows.map((row, rowIndex) => (
              <View
                key={`${key}-r-${rowIndex}`}
                style={
                  rowIndex === totalRows - 1
                    ? styles.tableLastRow
                    : styles.tableRow
                }
              >
                {block.headers.map((_, colIndex) => (
                  <View
                    key={`${key}-r-${rowIndex}-c-${colIndex}`}
                    style={[
                      styles.tableCell,
                      colIndex === block.headers.length - 1
                        ? { borderRightWidth: 0 }
                        : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.body,
                        textAlignStyle(block.aligns[colIndex]),
                      ]}
                    >
                      {renderInlines(
                        row[colIndex] ?? [],
                        styles,
                        handlers,
                        `${key}-r-${rowIndex}-c-${colIndex}`,
                      )}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        );
      }
    }
  });
}

function WorkspaceMessageBody({
  workspaceId,
  text,
  theme,
  compact,
}: {
  workspaceId: string;
  text: string;
  theme: PluginTimelineItemProps<FileLinkMessageData>["theme"];
  compact: boolean;
}) {
  const workspaceDir = useWorkspace(
    workspaceId,
    (workspace) => workspace.directory,
  );
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const toast = useToast();

  const styles = useMemo(() => createStyles(theme, compact), [theme, compact]);
  const blocks = useMemo(() => parseMarkdownBlocks(text), [text]);

  const openFile = useCallback(
    (ref: Pick<FileReference, "path"> & Partial<FileReference>) => {
      try {
        workspaceLayout.open({
          panelId: "paseo/file",
          params: {
            path: normalizeOpenPath(ref.path, workspaceDir),
            ...(ref.lineStart !== undefined
              ? { lineStart: ref.lineStart }
              : {}),
            ...(ref.lineEnd !== undefined ? { lineEnd: ref.lineEnd } : {}),
          },
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to open file";
        toast.error(message);
      }
    },
    [workspaceLayout, workspaceDir, toast],
  );

  const openUrl = useCallback(
    (href: string) => {
      void openExternalUrl(href).catch((error) => {
        const message =
          error instanceof Error ? error.message : "Failed to open link";
        toast.error(message);
      });
    },
    [toast],
  );

  const handlers = useMemo(
    () => ({ openFile, openUrl }),
    [openFile, openUrl],
  );

  return (
    <View style={styles.column}>
      {renderBlocks(blocks, styles, handlers, "b")}
    </View>
  );
}

export function FileLinkMessage({
  agentId,
  item,
  theme,
  layout,
}: PluginTimelineItemProps<FileLinkMessageData>) {
  const workspaceId = useAgent(agentId, (agent) => agent.workspaceId);
  const styles = useMemo(
    () => createStyles(theme, layout.compact),
    [theme, layout.compact],
  );
  const blocks = useMemo(
    () => (workspaceId ? [] : parseMarkdownBlocks(item.data.text)),
    [workspaceId, item.data.text],
  );
  const toast = useToast();

  const fallbackHandlers = useMemo<OpenHandlers>(
    () => ({
      openFile() {
        toast.error("Workspace unavailable");
      },
      openUrl(href) {
        void openExternalUrl(href).catch(() => {});
      },
    }),
    [toast],
  );

  if (!workspaceId) {
    return (
      <View style={styles.column}>
        {renderBlocks(blocks, styles, fallbackHandlers, "fb")}
      </View>
    );
  }

  return (
    <WorkspaceMessageBody
      workspaceId={workspaceId}
      text={item.data.text}
      theme={theme}
      compact={layout.compact}
    />
  );
}
