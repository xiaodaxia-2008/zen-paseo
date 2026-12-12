import {
  type PluginSurfaceProps,
  usePaseo,
  useSettings,
} from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Text, TextInput, View } from "react-native";
import {
  aiCorrectionModelProviderLabel,
  aiCorrectionSettings,
  DEFAULT_AI_CORRECTION_SYSTEM_PROMPT,
  formatAiCorrectionModelLabel,
} from "../shared/ai-correction-settings";

const REUSE_OPTIONS = [5, 10, 20, 50].map((turns) => ({
  value: String(turns),
  label: `${turns} 轮`,
}));

function errorMessage(error: unknown): string | null {
  if (!error) return null;
  return error instanceof Error ? error.message : String(error);
}

export function AiCorrectionSettings({
  layout,
  theme,
}: PluginSurfaceProps) {
  const paseo = usePaseo();
  const settings = useSettings(aiCorrectionSettings);
  const providerSnapshot = useQuery({
    queryKey: ["zen-paseo", "ai-correction", "providers"],
    queryFn: () => paseo.providers.waitForReady({ timeoutMs: 20_000 }),
  });

  const provider = settings.status === "ready" ? settings.values.provider : "";
  const model = settings.status === "ready" ? settings.values.model : "";
  const providerEntries = providerSnapshot.data?.entries ?? [];
  const selectedProvider = providerEntries.find(
    (entry) => entry.provider === provider,
  );
  const providerLabelById = new Map(
    providerEntries.map((entry) => [
      entry.provider,
      entry.label ?? entry.provider,
    ]),
  );
  type ProviderId = Parameters<typeof paseo.providers.listModels>[0];
  const providerModels = useQuery({
    queryKey: ["zen-paseo", "ai-correction", "models", provider],
    queryFn: () => paseo.providers.listModels(provider as ProviderId),
    enabled: Boolean(provider),
  });

  const models = useMemo(
    () =>
      (providerModels.data?.models ?? selectedProvider?.models ?? []).filter(
        (candidate) => candidate.isSelectable !== false,
      ),
    [providerModels.data?.models, selectedProvider?.models],
  );
  const selectedModel = models.find((candidate) => candidate.id === model);
  const thinkingOptions = selectedModel?.thinkingOptions ?? [];

  const providerOptions = [
    { value: "", label: "请选择提供商" },
    ...providerEntries
      .filter((entry) => entry.status === "ready" && entry.enabled !== false)
      .map((entry) => ({
        value: entry.provider,
        label: entry.label ?? entry.provider,
      })),
  ];
  if (provider && !providerOptions.some((option) => option.value === provider)) {
    providerOptions.push({ value: provider, label: `${provider}（不可用）` });
  }

  const modelOptions = [
    { value: "", label: provider ? "请选择模型" : "请先选择提供商" },
    ...models.map((candidate) => ({
      value: candidate.id,
      label: formatAiCorrectionModelLabel(
        aiCorrectionModelProviderLabel(
          candidate.id,
          candidate.provider,
          providerLabelById,
        ),
        candidate.label,
      ),
    })),
  ];
  if (model && !modelOptions.some((option) => option.value === model)) {
    const unavailableLabel = provider
      ? formatAiCorrectionModelLabel(
          aiCorrectionModelProviderLabel(model, provider, providerLabelById),
          model,
        )
      : model;
    modelOptions.push({
      value: model,
      label: `${unavailableLabel}（不可用）`,
    });
  }

  const thinkingSelectOptions = [
    { value: "", label: "模型默认" },
    ...thinkingOptions.map((option) => ({
      value: option.id,
      label: option.label,
    })),
  ];

  const savedSystemPrompt =
    settings.status === "ready"
      ? settings.values.systemPrompt
      : DEFAULT_AI_CORRECTION_SYSTEM_PROMPT;
  const [systemPromptDraft, setSystemPromptDraft] = useState(savedSystemPrompt);
  useEffect(() => {
    setSystemPromptDraft(savedSystemPrompt);
  }, [savedSystemPrompt]);

  const settingsError =
    settings.status === "error" || settings.status === "invalid"
      ? settings.error
      : settings.saveError;
  const catalogError =
    errorMessage(providerSnapshot.error) ??
    errorMessage(providerModels.error) ??
    providerModels.data?.error ??
    null;

  async function savePatch(
    patch: Partial<{
      provider: string;
      model: string;
      thinkingOptionId: string;
      systemPrompt: string;
      maxReuseTurns: number;
    }>,
  ): Promise<boolean> {
    if (settings.status !== "ready") return false;
    return settings.save({ ...settings.values, ...patch }, settings.revision);
  }

  return (
    <View style={{ gap: layout.compact ? 16 : 20 }}>
      <SettingsSection
        title="AI 修正模型"
        info="插件按此配置自动创建隐藏的后台 Agent，并在达到复用上限后自动轮换。"
      >
        <SettingsCard>
          <SettingsSelect
            label="提供商"
            hint="使用当前 Host 已配置并可用的提供商。"
            error={settingsError ?? errorMessage(providerSnapshot.error)}
            value={provider}
            options={providerOptions}
            disabled={
              settings.status !== "ready" ||
              providerSnapshot.isPending ||
              settings.saving
            }
            onValueChange={(nextProvider) => {
              void savePatch({
                provider: nextProvider,
                model: "",
                thinkingOptionId: "",
              });
            }}
          />
          <SettingsSelect
            label="模型"
            hint="切换模型后，插件会在下次修正时创建新的后台 Agent。"
            error={catalogError}
            value={model}
            options={modelOptions}
            disabled={
              settings.status !== "ready" ||
              !provider ||
              providerModels.isFetching ||
              settings.saving
            }
            onValueChange={(nextModel) => {
              const definition = models.find(
                (candidate) => candidate.id === nextModel,
              );
              void savePatch({
                model: nextModel,
                thinkingOptionId: definition?.defaultThinkingOptionId ?? "",
              });
            }}
          />
          <SettingsSelect
            label="思考等级"
            hint={
              thinkingOptions.length > 0
                ? "由所选模型提供。"
                : "该模型没有公布可选的思考等级。"
            }
            value={
              settings.status === "ready"
                ? settings.values.thinkingOptionId
                : ""
            }
            options={thinkingSelectOptions}
            disabled={
              settings.status !== "ready" ||
              !model ||
              thinkingOptions.length === 0 ||
              settings.saving
            }
            onValueChange={(thinkingOptionId) => {
              void savePatch({ thinkingOptionId });
            }}
          />
          <SettingsSelect
            label="最大复用轮数"
            hint="达到上限后自动归档旧 Agent，并创建一个干净的新 Agent。"
            value={
              settings.status === "ready"
                ? String(settings.values.maxReuseTurns)
                : "10"
            }
            options={REUSE_OPTIONS}
            disabled={settings.status !== "ready" || settings.saving}
            onValueChange={(turns) => {
              void savePatch({ maxReuseTurns: Number(turns) });
            }}
          />
          <SettingsAction
            label="模型目录"
            hint="重新读取当前 Host 的提供商、模型和思考等级。"
            actionLabel={
              providerSnapshot.isFetching || providerModels.isFetching
                ? "刷新中…"
                : "刷新"
            }
            disabled={
              providerSnapshot.isFetching || providerModels.isFetching
            }
            onPress={() => {
              void Promise.all([
                providerSnapshot.refetch(),
                provider ? providerModels.refetch() : Promise.resolve(),
              ]);
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="系统提示词">
        <SettingsCard>
          {/* Stacked instead of SettingsRow: the host row gives spare width to
              the label column, leaving a multiline editor squeezed beside it. */}
          <View
            style={{ paddingHorizontal: 16, paddingVertical: 16, gap: 12 }}
          >
            <View style={{ gap: 4 }}>
              <Text
                style={{
                  color: theme.colors.foreground,
                  fontSize: 16,
                }}
              >
                后台 Agent 指令
              </Text>
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: 14,
                }}
              >
                保存后，下次修正会按新提示词创建后台 Agent。
              </Text>
            </View>
            <TextInput
              multiline
              accessibilityLabel="后台 Agent 指令"
              value={systemPromptDraft}
              onChangeText={setSystemPromptDraft}
              placeholder="输入系统提示词"
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{
                minHeight: 180,
                width: "100%",
                alignSelf: "stretch",
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 8,
                color: theme.colors.foreground,
                backgroundColor: theme.colors.surface0,
                textAlignVertical: "top",
                fontSize: 14,
              }}
            />
          </View>
          <SettingsAction
            label="保存提示词"
            hint={
              systemPromptDraft === savedSystemPrompt
                ? "当前内容已保存。"
                : "有尚未保存的修改。"
            }
            error={settingsError}
            actionLabel={settings.saving ? "保存中…" : "保存"}
            disabled={
              settings.status !== "ready" ||
              settings.saving ||
              !systemPromptDraft.trim() ||
              systemPromptDraft === savedSystemPrompt
            }
            onPress={() => {
              void savePatch({ systemPrompt: systemPromptDraft });
            }}
          />
          <SettingsAction
            label="恢复默认提示词"
            actionLabel="恢复"
            disabled={
              settings.saving ||
              systemPromptDraft === DEFAULT_AI_CORRECTION_SYSTEM_PROMPT
            }
            onPress={() =>
              setSystemPromptDraft(DEFAULT_AI_CORRECTION_SYSTEM_PROMPT)
            }
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
