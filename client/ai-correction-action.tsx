import {
  type PluginComposer,
  type PluginComposerItemProps,
  type PluginComposerPillItemProps,
  useComposer,
  useComposers,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, useToast } from "@getpaseo/plugin/client/ui";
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

const MODE_OPTIONS: {
  value: QuickCorrectionMode;
  label: string;
  description: string;
}[] = [
  {
    value: "direct",
    label: "直连修正",
    description: "调用直连 API 模型修正",
  },
  {
    value: "annotate",
    label: "极速模式",
    description: "只在文本前面加语音转写说明，不调用模型",
  },
  {
    value: "agent",
    label: "智能体修正",
    description: "用 Paseo 智能体修正",
  },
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

/**
 * One composite button: the sparkle side runs correction in the current
 * default mode; the chevron side opens a small local menu above the button
 * to change that default.
 */
export function AiCorrectionAction({ theme }: PluginComposerItemProps) {
  const composer = useComposer();
  const composerRef = useRef(composer);
  composerRef.current = composer;
  const [focusedComposer] = useComposers({ focused: true });
  const focusedRef = useRef(focusedComposer);
  focusedRef.current = focusedComposer;
  const correctText = useRpc(aiCorrectionRpc);
  const toast = useToast();
  const { mode, setMode } = useQuickCorrectionMode();
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasText = Boolean(
    composer.prompt.trim() || focusedComposer?.prompt.trim(),
  );

  async function runCorrection(): Promise<void> {
    if (busy) return;
    setMenuOpen(false);
    setBusy(true);
    try {
      await correctComposer(
        () =>
          pickComposerWithPrompt(composerRef.current, focusedRef.current),
        (text) => correctText({ text, mode }),
      );
    } catch (error) {
      toast.show(error instanceof Error ? error.message : String(error), {
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ position: "relative" }}>
      {menuOpen ? (
        <View
          style={{
            position: "absolute",
            bottom: 44,
            right: 0,
            minWidth: 200,
            zIndex: 100,
            elevation: 8,
            backgroundColor: theme.colors.surface1,
            borderColor: theme.colors.border,
            borderWidth: 1,
            borderRadius: 12,
            paddingVertical: 6,
            shadowColor: theme.colors.foreground,
            shadowOpacity: 0.18,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 4 },
          }}
        >
          {MODE_OPTIONS.map((option) => {
            const selected = option.value === mode;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                onPress={() => {
                  setMenuOpen(false);
                  void setMode(option.value);
                }}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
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
                <View style={{ flexShrink: 1, gap: 2 }}>
                  <Text
                    style={{
                      color: selected
                        ? theme.colors.accent
                        : theme.colors.foreground,
                      fontSize: 14,
                    }}
                  >
                    {option.label}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: 12,
                    }}
                  >
                    {option.description}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          height: 36,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: theme.colors.border,
          overflow: "hidden",
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="AI 修正"
          disabled={!hasText || busy}
          onPress={() => void runCorrection()}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            height: 36,
            paddingHorizontal: 10,
            backgroundColor: pressed
              ? theme.colors.surface2
              : "transparent",
            opacity: !hasText ? 0.45 : 1,
          })}
        >
          <Icon name="Sparkles" size={17} color={theme.colors.foregroundMuted} />
        </Pressable>
        <View
          style={{
            width: 1,
            height: 18,
            backgroundColor: theme.colors.border,
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="AI 修正模式"
          disabled={busy}
          onPress={() => setMenuOpen((open) => !open)}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            height: 36,
            paddingHorizontal: 7,
            backgroundColor: pressed
              ? theme.colors.surface2
              : "transparent",
          })}
        >
          <Icon
            name="ChevronDown"
            size={14}
            color={theme.colors.foregroundMuted}
          />
        </Pressable>
      </View>
    </View>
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
