import {
  type PluginComposer,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  useComposer,
  useComposers,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import { Action, ComposerPill, Icon } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { aiCorrectionRpc } from "../shared/ai-correction";
import {
  aiCorrectionQuickModeSettings,
  aiCorrectionSettings,
} from "../shared/ai-correction-settings";

export type ComposerResolver = () => PluginComposer | undefined;
export type CorrectText = (text: string) => Promise<{ text: string }>;

export type QuickCorrectionMode = "agent" | "direct" | "annotate";

/**
 * Empty labels keep the composer trigger icon-only (no text width); the
 * mode names ride in the descriptions shown inside the dropdown list.
 */
const MODE_OPTIONS: {
  value: QuickCorrectionMode;
  label: string;
  description: string;
}[] = [
  { value: "direct", label: "", description: "直连修正" },
  { value: "annotate", label: "", description: "极速模式" },
  { value: "agent", label: "", description: "智能体修正" },
];

/**
 * The mode the composer button runs by default on this device: the quick
 * selector's saved choice, falling back to the Host backend setting.
 */
function useQuickCorrectionMode(): {
  mode: QuickCorrectionMode;
  setMode(mode: QuickCorrectionMode): Promise<void>;
} {
  const quick = useSettings(aiCorrectionQuickModeSettings);
  const host = useSettings(aiCorrectionSettings);
  const [localMode, setLocalMode] = useState<QuickCorrectionMode | null>(null);
  const mode: QuickCorrectionMode =
    localMode ??
    (quick.status === "ready"
      ? quick.values.mode
      : host.status === "ready"
        ? host.values.backend
        : "agent");

  async function setMode(nextMode: QuickCorrectionMode): Promise<void> {
    setLocalMode(nextMode);
    if (quick.status === "ready") {
      await quick.save({ mode: nextMode }, quick.revision);
    }
  }

  return { mode, setMode };
}

/**
 * Prefer the first candidate that actually holds text. The overflow-sheet
 * copy of a composer item can resolve to a composer snapshot whose prompt
 * is empty even though the visible composer has text.
 */
function pickComposerWithPrompt(
  ...candidates: (PluginComposer | undefined)[]
): PluginComposer | undefined {
  return (
    candidates.find((composer) => composer?.prompt.trim()) ??
    candidates.find(Boolean)
  );
}

export async function correctComposer(
  resolveComposer: ComposerResolver,
  correctText: CorrectText,
): Promise<void> {
  const initialComposer = resolveComposer();
  if (!initialComposer) {
    throw new Error("找不到当前 Agent 的输入框");
  }

  const original = initialComposer.prompt;
  if (!original.trim()) {
    throw new Error("请先输入需要修正的内容");
  }

  const result = await correctText(original);
  const currentComposer = resolveComposer();
  if (!currentComposer) {
    throw new Error("Agent 输入框已关闭，修正结果未应用");
  }
  if (currentComposer.prompt !== original) {
    throw new Error("修正期间输入内容发生了变化，为避免覆盖，结果未应用");
  }

  currentComposer.setPrompt(result.text);
  await currentComposer.focus({
    selection: { start: result.text.length, end: result.text.length },
  });
}

export function AiCorrectionAction() {
  const composer = useComposer();
  const composerRef = useRef(composer);
  composerRef.current = composer;
  const [focusedComposer] = useComposers({ focused: true });
  const focusedRef = useRef(focusedComposer);
  focusedRef.current = focusedComposer;
  const correctText = useRpc(aiCorrectionRpc);
  const { mode } = useQuickCorrectionMode();

  return (
    <Action
      title="AI 修正"
      icon="Sparkles"
      disabled={!composer.prompt.trim() && !focusedComposer?.prompt.trim()}
      onPress={() =>
        correctComposer(
          () =>
            pickComposerWithPrompt(composerRef.current, focusedRef.current),
          (text) => correctText({ text, mode }),
        )
      }
    />
  );
}

export function AiCorrectionPill({
  agentId,
  layout,
}: PluginComposerPillItemProps) {
  const [composer] = useComposers({ agentId });
  const composerRef = useRef(composer);
  composerRef.current = composer;
  const [focusedComposer] = useComposers({ focused: true });
  const focusedRef = useRef(focusedComposer);
  focusedRef.current = focusedComposer;
  const correctText = useRpc(aiCorrectionRpc);
  const { mode } = useQuickCorrectionMode();

  if (!layout.compact) {
    return null;
  }

  return (
    <ComposerPill
      label="AI 修正"
      title="使用 AI 修正输入内容"
      icon="Sparkles"
      disabled={!composer?.prompt.trim() && !focusedComposer?.prompt.trim()}
      onPress={() =>
        correctComposer(
          () =>
            pickComposerWithPrompt(composerRef.current, focusedRef.current),
          (text) => correctText({ text, mode }),
        )
      }
    />
  );
}

const MODE_SHORT_LABELS: Record<QuickCorrectionMode, string> = {
  direct: "直连",
  annotate: "极速",
  agent: "智能体",
};

function AiCorrectionModePopover({
  theme,
  close,
}: PluginComposerPillPopoverProps) {
  const { mode, setMode } = useQuickCorrectionMode();

  return (
    <View style={{ paddingVertical: 6 }}>
      {MODE_OPTIONS.map((option) => {
        const selected = option.value === mode;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.description}
            accessibilityState={{ selected }}
            onPress={() => {
              close();
              void setMode(option.value);
            }}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingHorizontal: 16,
              paddingVertical: 12,
              backgroundColor: pressed
                ? theme.colors.surface2
                : "transparent",
            })}
          >
            {selected ? (
              <Icon name="Check" size={16} color={theme.colors.accent} />
            ) : (
              <View style={{ width: 16, height: 16 }} />
            )}
            <Text
              style={{
                color: selected
                  ? theme.colors.accent
                  : theme.colors.foreground,
                fontSize: 15,
              }}
            >
              {option.description}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Pill above the composer (all layouts) showing the current mode. */
export function AiCorrectionModePill({
  openPopover,
  theme,
}: PluginComposerPillItemProps) {
  const { mode } = useQuickCorrectionMode();

  // Mirrors the host pill (icon, label, trailing chevron) because
  // ComposerPill exposes no trailing slot and a text chevron sits off-center.
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`AI 修正模式：${MODE_SHORT_LABELS[mode]}`}
      onPress={() => openPopover(AiCorrectionModePopover)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 32,
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: pressed
          ? theme.colors.surface2
          : theme.colors.surface1,
      })}
    >
      <Icon name="Zap" size={16} color={theme.colors.foregroundMuted} />
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: 13,
        }}
      >
        {MODE_SHORT_LABELS[mode]}
      </Text>
      <Icon name="ChevronUp" size={14} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}
