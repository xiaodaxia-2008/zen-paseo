import {
  type PluginTimelineItemProps,
  useAgent,
  useRpc,
  useTranslation,
  useWorkspace,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { Icon, Markdown, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { checkFilesRpc } from "../shared/check-files";
import {
  type FileLinkMessageData,
  type FileReference,
  formatReferenceLabel,
  stripLineNumbersFromMarkdownLinks,
} from "../shared/file-refs";
import { translations } from "./translations";

/** How many file references stay visible before the rest collapse behind a toggle. */
const COLLAPSED_VISIBLE_COUNT = 4;

function formatLineBadge(ref: FileReference): string {
  return ref.lineEnd !== undefined
    ? `L${ref.lineStart}-${ref.lineEnd}`
    : `L${ref.lineStart}`;
}

function normalizeOpenPath(
  rawPath: string,
  workspaceDir: string | null | undefined,
): string {
  const withoutDotSlash = rawPath.startsWith("./") ? rawPath.slice(2) : rawPath;
  return formatReferenceLabel(withoutDotSlash, [workspaceDir]);
}

function FileReferenceBar({
  workspaceId,
  agentCwd,
  references,
  theme,
}: {
  workspaceId: string;
  agentCwd: string | null | undefined;
  references: readonly FileReference[];
  theme: PluginTimelineItemProps<FileLinkMessageData>["theme"];
}) {
  const workspaceDir = useWorkspace(
    workspaceId,
    (workspace) => workspace.directory,
  );
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const toast = useToast();
  const checkFiles = useRpc(checkFilesRpc);
  const { t } = useTranslation(translations);
  const [expanded, setExpanded] = useState(false);

  const candidatePaths = useMemo(
    () => Array.from(new Set(references.map((ref) => ref.path))),
    [references],
  );

  const { data } = useQuery({
    queryKey: [
      "zen-paseo",
      "check-files",
      workspaceDir ?? "",
      agentCwd ?? "",
      candidatePaths,
    ],
    queryFn: () =>
      checkFiles({
        paths: candidatePaths,
        workspaceDir,
        agentCwd,
      }),
    enabled: candidatePaths.length > 0,
    staleTime: 30_000,
  });

  const visibleReferences = useMemo(() => {
    if (!data || data.existingPaths.length === 0) return [];
    const existingSet = new Set(data.existingPaths);
    return references.filter((ref) => existingSet.has(ref.path));
  }, [data, references]);

  const handleOpen = useCallback(
    (ref: FileReference) => {
      try {
        workspaceLayout.open({
          panelId: "paseo/file",
          params: {
            path: normalizeOpenPath(ref.path, workspaceDir),
            lineStart: ref.lineStart,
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

  const styles = useMemo(
    () => ({
      container: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 6,
        marginTop: 8,
      },
      chip: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        maxWidth: "100%" as const,
      },
      pathText: {
        color: theme.colors.foreground,
        fontSize: 12,
        flexShrink: 1,
      },
      lineText: {
        color: theme.colors.accent,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      toggleChip: {
        backgroundColor: "transparent" as const,
        borderColor: theme.colors.border,
      },
      toggleText: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
      },
    }),
    [theme],
  );

  const baseDirs = useMemo(
    () => [workspaceDir, agentCwd],
    [workspaceDir, agentCwd],
  );

  if (visibleReferences.length === 0) {
    return null;
  }

  const hiddenCount = visibleReferences.length - COLLAPSED_VISIBLE_COUNT;
  const collapsible = hiddenCount > 0;
  const shownReferences =
    expanded || !collapsible
      ? visibleReferences
      : visibleReferences.slice(0, COLLAPSED_VISIBLE_COUNT);
  const toggleLabel = expanded
    ? t("showFewer")
    : t("showMore", { count: hiddenCount });

  return (
    <View style={styles.container}>
      {shownReferences.map((ref) => {
        const label = formatReferenceLabel(ref.path, baseDirs);
        const lineBadge = formatLineBadge(ref);
        const key = `${ref.path}:${ref.lineStart}:${ref.lineEnd ?? ""}`;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={`Open ${label} at ${lineBadge}`}
            onPress={() => handleOpen(ref)}
            style={({ pressed }) => [
              styles.chip,
              pressed ? { opacity: 0.7 } : null,
            ]}
          >
            <Icon name="FileCode2" size={13} color={theme.colors.accent} />
            <Text numberOfLines={1} style={styles.pathText}>
              {label}
            </Text>
            <Text style={styles.lineText}>{lineBadge}</Text>
          </Pressable>
        );
      })}
      {collapsible ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={toggleLabel}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={({ pressed }) => [
            styles.chip,
            styles.toggleChip,
            pressed ? { opacity: 0.7 } : null,
          ]}
        >
          <Icon
            name={expanded ? "ChevronUp" : "ChevronDown"}
            size={13}
            color={theme.colors.foregroundMuted}
          />
          <Text style={styles.toggleText}>{toggleLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function FileLinkMessage({
  agentId,
  item,
  theme,
}: PluginTimelineItemProps<FileLinkMessageData>) {
  const workspaceId = useAgent(agentId, (agent) => agent.workspaceId);
  const agentCwd = useAgent(agentId, (agent) => agent.cwd);
  const displayText = useMemo(
    () => stripLineNumbersFromMarkdownLinks(item.data.text),
    [item.data.text],
  );

  return (
    <View>
      <Markdown>{displayText}</Markdown>
      {workspaceId && item.data.references.length > 0 ? (
        <FileReferenceBar
          workspaceId={workspaceId}
          agentCwd={agentCwd}
          references={item.data.references}
          theme={theme}
        />
      ) : null}
    </View>
  );
}
