import {
  type PluginComposer,
  type PluginComposerPillItemProps,
  useComposer,
  useComposers,
  useRpc,
} from "@getpaseo/plugin/client";
import { Action, ComposerPill } from "@getpaseo/plugin/client/ui";
import { useRef } from "react";
import { aiCorrectionRpc } from "../shared/ai-correction";
import { isAgentChatComposer } from "../shared/composer-context";

export type ComposerResolver = () => PluginComposer | undefined;
export type CorrectText = (text: string) => Promise<{ text: string }>;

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
  const correctText = useRpc(aiCorrectionRpc);

  // A newly opened Agent uses a draft composer until its first message is sent.
  // Keep the correction action visible there, while excluding New workspace.
  if (!isAgentChatComposer(composer.context)) {
    return null;
  }

  return (
    <Action
      title="AI 修正"
      icon="Sparkles"
      disabled={!composer.prompt.trim()}
      onPress={() =>
        correctComposer(() => composerRef.current, (text) => correctText({ text }))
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
  const correctText = useRpc(aiCorrectionRpc);

  if (!layout.compact) {
    return null;
  }

  return (
    <ComposerPill
      label="AI 修正"
      title="使用 AI 修正输入内容"
      icon="Sparkles"
      disabled={!composer?.prompt.trim()}
      onPress={() =>
        correctComposer(() => composerRef.current, (text) => correctText({ text }))
      }
    />
  );
}
