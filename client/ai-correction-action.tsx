import {
  type PluginComposer,
  type PluginComposerPillItemProps,
  useComposer,
  useComposers,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import { Action, ComposerPill, Select } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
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

export function AiCorrectionModeSelect() {
  const { mode, setMode } = useQuickCorrectionMode();

  return (
    <Select
      title="AI 修正模式"
      icon="Zap"
      value={mode}
      options={MODE_OPTIONS}
      onValueChange={async ({ value }) => {
        await setMode(value);
      }}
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
