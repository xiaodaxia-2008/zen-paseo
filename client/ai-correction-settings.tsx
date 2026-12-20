import {
  type PluginSurfaceProps,
  usePaseo,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import {
  FlatList,
  Icon,
  Modal,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import {
  DEFAULT_ZENNY_SERVICE_URL,
  type DirectModelInfo,
  directModelsRpc,
  formatDirectModelMeta,
  formatTokenCount,
  formatUsdAmount,
  summarizeHotwordsRpc,
} from "../shared/ai-correction";
import {
  aiCorrectionHistorySettings,
  aiCorrectionModelProviderLabel,
  aiCorrectionSettings,
  aiCorrectionUsageSettings,
  DEFAULT_AI_CORRECTION_SYSTEM_PROMPT,
  formatAiCorrectionModelLabel,
} from "../shared/ai-correction-settings";

const REUSE_OPTIONS = [5, 10, 20, 50].map((turns) => ({
  value: String(turns),
  label: `${turns} 轮`,
}));

const REASONING_OPTIONS = [
  { value: "", label: "模型默认" },
  ...["minimal", "low", "medium", "high"].map((effort) => ({
    value: effort,
    label: effort,
  })),
];

function ApiTextField({
  label,
  hint,
  value,
  placeholder,
  secureTextEntry,
  foreground,
  foregroundMuted,
  border,
  surface0,
  onChangeText,
}: {
  label: string;
  hint: string;
  value: string;
  placeholder: string;
  secureTextEntry?: boolean;
  foreground: string;
  foregroundMuted: string;
  border: string;
  surface0: string;
  onChangeText(text: string): void;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: foreground, fontSize: 16 }}>{label}</Text>
      <Text style={{ color: foregroundMuted, fontSize: 14 }}>{hint}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={foregroundMuted}
        secureTextEntry={secureTextEntry}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        accessibilityLabel={label}
        style={{
          width: "100%",
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderWidth: 1,
          borderColor: border,
          borderRadius: 8,
          color: foreground,
          backgroundColor: surface0,
          fontSize: 14,
        }}
      />
    </View>
  );
}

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

  const modelOptions: {
    value: string;
    label: string;
    contextWindow?: number;
  }[] = [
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
      contextWindow: candidate.contextWindowMaxTokens,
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

  const backend = settings.status === "ready" ? settings.values.backend : "direct";
  const savedApiBaseUrl =
    settings.status === "ready" ? settings.values.apiBaseUrl : "";
  const savedApiKey = settings.status === "ready" ? settings.values.apiKey : "";
  const savedApiModel =
    settings.status === "ready" ? settings.values.apiModel : "";
  const savedZennyBaseUrl =
    settings.status === "ready"
      ? settings.values.zennyBaseUrl
      : DEFAULT_ZENNY_SERVICE_URL;
  const [apiBaseUrlDraft, setApiBaseUrlDraft] = useState(savedApiBaseUrl);
  const [apiKeyDraft, setApiKeyDraft] = useState(savedApiKey);
  const [apiModelDraft, setApiModelDraft] = useState(savedApiModel);
  const [zennyBaseUrlDraft, setZennyBaseUrlDraft] =
    useState(savedZennyBaseUrl);
  useEffect(() => {
    setApiBaseUrlDraft(savedApiBaseUrl);
    setApiKeyDraft(savedApiKey);
    setApiModelDraft(savedApiModel);
  }, [savedApiBaseUrl, savedApiKey, savedApiModel]);
  useEffect(() => {
    setZennyBaseUrlDraft(savedZennyBaseUrl);
  }, [savedZennyBaseUrl]);
  const apiConfigDirty =
    apiBaseUrlDraft.trim() !== savedApiBaseUrl.trim() ||
    apiKeyDraft.trim() !== savedApiKey.trim() ||
    apiModelDraft.trim() !== savedApiModel.trim();
  const zennyConfigDirty =
    zennyBaseUrlDraft.trim() !== savedZennyBaseUrl.trim();

  const toast = useToast();
  const fetchRemoteModels = useRpc(directModelsRpc);
  const [directModels, setDirectModels] = useState<DirectModelInfo[]>([]);
  const [directModelPickerOpen, setDirectModelPickerOpen] = useState(false);
  const [fetchingDirectModels, setFetchingDirectModels] = useState(false);
  const usageState = useSettings(aiCorrectionUsageSettings);
  const usageValues =
    usageState.status === "ready" ? usageState.values : null;
  // Only models that were actually called get a row; catalog-only entries
  // (fetched for pricing, never used) stay hidden.
  const usageModelRows = usageValues
    ? Object.entries(usageValues.models)
        .filter(([, modelUsage]) => modelUsage.calls > 0)
        .sort(
          (a, b) =>
            b[1].inputTokens + b[1].outputTokens -
            (a[1].inputTokens + a[1].outputTokens),
        )
    : [];
  const [showUsageModelDetails, setShowUsageModelDetails] = useState(false);

  const historyState = useSettings(aiCorrectionHistorySettings);
  const historyValues =
    historyState.status === "ready"
      ? historyState.values
      : { entries: [], summarizedCount: 0, hotwords: [] as string[] };
  const savedHotwordsText = historyValues.hotwords.join("，");
  const [hotwordsDraft, setHotwordsDraft] = useState(savedHotwordsText);
  useEffect(() => {
    setHotwordsDraft(savedHotwordsText);
  }, [savedHotwordsText]);
  const parsedHotwords = [
    ...new Map(
      hotwordsDraft
        .split(/[\s,，、;；]+/)
        .map((term) => term.trim())
        .filter(Boolean)
        .map((term) => [term.toLowerCase(), term] as const),
    ).values(),
  ].slice(0, 300);
  const hotwordsDirty =
    parsedHotwords.join("\n") !== historyValues.hotwords.join("\n");
  const pendingHistoryCount =
    historyValues.entries.length - historyValues.summarizedCount;
  const summarizeHotwords = useRpc(summarizeHotwordsRpc);
  const [summarizingHotwords, setSummarizingHotwords] = useState(false);

  async function runHotwordSummary() {
    setSummarizingHotwords(true);
    try {
      const result = await summarizeHotwords({});
      toast.show(
        result.added.length > 0
          ? `已总结 ${result.processedEntries} 条历史，新增 ${result.added.length} 个热词`
          : `已总结 ${result.processedEntries} 条历史，无新热词`,
        { variant: "success" },
      );
    } catch (error) {
      toast.show(error instanceof Error ? error.message : String(error), {
        variant: "error",
      });
    } finally {
      setSummarizingHotwords(false);
    }
  }

  async function fetchModelsFromEndpoint() {
    if (!apiBaseUrlDraft.trim()) {
      toast.show("请先填写 API 地址", { variant: "error" });
      return;
    }
    setFetchingDirectModels(true);
    try {
      const result = await fetchRemoteModels({
        baseUrl: apiBaseUrlDraft.trim(),
        apiKey: apiKeyDraft.trim(),
      });
      setDirectModels(result.models);
      if (result.models.length === 0) {
        toast.show("接口返回了空的模型列表", { variant: "error" });
        return;
      }
      setDirectModelPickerOpen(true);
    } catch (error) {
      toast.show(error instanceof Error ? error.message : String(error), {
        variant: "error",
      });
    } finally {
      setFetchingDirectModels(false);
    }
  }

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
      enabled: boolean;
      backend: "agent" | "direct" | "annotate" | "zenny";
      apiBaseUrl: string;
      apiKey: string;
      apiModel: string;
      zennyBaseUrl: string;
      apiReasoningEffort: string;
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

  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const enabled =
    settings.status === "ready" ? settings.values.enabled : true;
  const selectedModelLabel =
    modelOptions.find((option) => option.value === model)?.label ??
    (provider ? "请选择模型" : "请先选择提供商");
  const modelPickerDisabled =
    settings.status !== "ready" ||
    !provider ||
    providerModels.isFetching ||
    settings.saving;

  function selectModel(nextModel: string) {
    const definition = models.find((candidate) => candidate.id === nextModel);
    void savePatch({
      model: nextModel,
      thinkingOptionId: definition?.defaultThinkingOptionId ?? "",
    });
  }

  return (
    <View style={{ gap: layout.compact ? 16 : 20 }}>
      <SettingsSection
        title="AI 修正模型"
        info="三种调用方式：直连模型 API（默认）、Paseo 智能体，或只加语音转写注释的极简模式。"
      >
        <SettingsCard>
          <SettingsSwitch
            label="启用 AI 修正"
            hint="关闭后隐藏输入框旁的 AI 修正按钮、模式选择和快捷入口，服务端也会拒绝修正请求；下面的配置会保留，重新开启即可继续使用。"
            value={enabled}
            disabled={settings.status !== "ready" || settings.saving}
            onValueChange={(nextEnabled) => {
              void savePatch({ enabled: nextEnabled });
            }}
          />
          <SettingsSelect
            label="调用方式"
            hint="直连模式由插件服务端直接调用模型接口，不启动智能体，响应更快；Zenny 模式改用 Zenny 本地服务的 /api/polish；极简模式不调用模型，只在输入前加语音转写说明。"
            error={settingsError}
            value={backend}
            options={[
              { value: "direct", label: "直连模型 API（默认）" },
              { value: "zenny", label: "Zenny 本地服务" },
              { value: "annotate", label: "极简模式（仅加注释）" },
              { value: "agent", label: "Paseo 智能体" },
            ]}
            disabled={settings.status !== "ready" || settings.saving}
            onValueChange={(nextBackend) => {
              void savePatch({ backend: nextBackend });
            }}
          />
          {backend === "direct" ? (
            <>
              <View
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 16,
                  gap: 16,
                }}
              >
                <ApiTextField
                  label="API 地址"
                  hint="如 https://api.openai.com/v1，或完整的 /chat/completions 地址。"
                  value={apiBaseUrlDraft}
                  placeholder="https://api.openai.com/v1"
                  foreground={theme.colors.foreground}
                  foregroundMuted={theme.colors.foregroundMuted}
                  border={theme.colors.border}
                  surface0={theme.colors.surface0}
                  onChangeText={setApiBaseUrlDraft}
                />
                <ApiTextField
                  label="API 密钥"
                  hint="保存在此 Host 的插件设置中，仅服务端调用时使用；本地接口无密钥时可留空。"
                  value={apiKeyDraft}
                  placeholder="sk-..."
                  secureTextEntry
                  foreground={theme.colors.foreground}
                  foregroundMuted={theme.colors.foregroundMuted}
                  border={theme.colors.border}
                  surface0={theme.colors.surface0}
                  onChangeText={setApiKeyDraft}
                />
                <ApiTextField
                  label="模型"
                  hint="以接口提供方给出的模型名为准，如 gpt-5。"
                  value={apiModelDraft}
                  placeholder="gpt-5"
                  foreground={theme.colors.foreground}
                  foregroundMuted={theme.colors.foregroundMuted}
                  border={theme.colors.border}
                  surface0={theme.colors.surface0}
                  onChangeText={setApiModelDraft}
                />
              </View>
              <SettingsAction
                label="模型列表"
                hint="用上方地址和密钥获取接口的可用模型，再直接选择填写。"
                actionLabel={fetchingDirectModels ? "获取中…" : "获取模型"}
                disabled={
                  fetchingDirectModels ||
                  !apiBaseUrlDraft.trim() ||
                  settings.saving
                }
                onPress={() => {
                  void fetchModelsFromEndpoint();
                }}
              />
              <SettingsSelect
                label="推理强度"
                hint="发送给接口的 reasoning_effort；不支持的接口可能会忽略或拒绝该参数。"
                value={
                  settings.status === "ready"
                    ? settings.values.apiReasoningEffort
                    : ""
                }
                options={REASONING_OPTIONS}
                disabled={settings.status !== "ready" || settings.saving}
                onValueChange={(apiReasoningEffort) => {
                  void savePatch({ apiReasoningEffort });
                }}
              />
              <SettingsAction
                label="保存 API 配置"
                hint={
                  apiConfigDirty ? "有尚未保存的修改。" : "当前内容已保存。"
                }
                error={settingsError}
                actionLabel={settings.saving ? "保存中…" : "保存"}
                disabled={
                  settings.status !== "ready" ||
                  settings.saving ||
                  !apiBaseUrlDraft.trim() ||
                  !apiModelDraft.trim() ||
                  !apiConfigDirty
                }
                onPress={() => {
                  void savePatch({
                    apiBaseUrl: apiBaseUrlDraft.trim(),
                    apiKey: apiKeyDraft.trim(),
                    apiModel: apiModelDraft.trim(),
                  });
                }}
              />
            </>
          ) : backend === "zenny" ? (
            <>
              <View
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 16,
                  gap: 16,
                }}
              >
                <ApiTextField
                  label="Zenny 服务地址"
                  hint="默认 http://127.0.0.1:8767；只需填写服务根地址，修正请求会发到 /api/polish。"
                  value={zennyBaseUrlDraft}
                  placeholder={DEFAULT_ZENNY_SERVICE_URL}
                  foreground={theme.colors.foreground}
                  foregroundMuted={theme.colors.foregroundMuted}
                  border={theme.colors.border}
                  surface0={theme.colors.surface0}
                  onChangeText={setZennyBaseUrlDraft}
                />
              </View>
              <SettingsRow
                label="模型与提示词"
                hint="由 Zenny 自己的设置决定；本插件会把待修正文本和热词作为上下文发送，但系统提示词不发送，token 用量也不会回传。"
              >
                <Text style={{ color: theme.colors.foreground, fontSize: 14 }}>
                  Zenny 管理
                </Text>
              </SettingsRow>
              <SettingsAction
                label="保存 Zenny 配置"
                hint={
                  zennyConfigDirty ? "有尚未保存的修改。" : "当前内容已保存。"
                }
                error={settingsError}
                actionLabel={settings.saving ? "保存中…" : "保存"}
                disabled={
                  settings.status !== "ready" ||
                  settings.saving ||
                  !zennyBaseUrlDraft.trim() ||
                  !zennyConfigDirty
                }
                onPress={() => {
                  void savePatch({
                    zennyBaseUrl: zennyBaseUrlDraft.trim(),
                  });
                }}
              />
            </>
          ) : backend === "annotate" ? (
            <SettingsRow
              label="极简模式"
              hint="点击 AI 修正后不调用任何模型，只在输入开头添加语音转写说明；接收的 Agent 会自行结合上下文修正理解后回答。无 token 消耗，也不记录历史。"
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 14 }}>
                只加注释
              </Text>
            </SettingsRow>
          ) : (
            <>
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
          {/* Not SettingsSelect: the host dropdown has no height cap or
              scrolling, so a long model list overflows off-screen. Open a
              bounded, scrollable picker instead. */}
          <SettingsRow
            label="模型"
            hint="切换模型后，插件会在下次修正时创建新的后台 Agent。"
            error={catalogError}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`模型: ${selectedModelLabel}`}
              disabled={modelPickerDisabled}
              onPress={() => setModelPickerOpen(true)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 8,
                maxWidth: "100%",
                opacity: modelPickerDisabled ? 0.5 : pressed ? 0.85 : 1,
              })}
            >
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color: theme.colors.foreground,
                  fontSize: 14,
                }}
              >
                {selectedModelLabel}
              </Text>
              <Icon
                name="ChevronDown"
                size={16}
                color={theme.colors.foregroundMuted}
              />
            </Pressable>
          </SettingsRow>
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
            </>
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title="用量统计"
        info="插件服务端在本机持久化记录每次修正的 token 用量；费用按模型目录价格估算，直连接口返回实际费用时以实际为准。"
      >
        <SettingsCard>
          {usageValues ? (
            <>
              <SettingsRow
                label="累计调用"
                hint={
                  usageValues.totalCalls === 0
                    ? "暂无记录，完成一次修正后开始统计。"
                    : undefined
                }
              >
                <Text
                  style={{ color: theme.colors.foreground, fontSize: 14 }}
                >
                  {`${usageValues.totalCalls} 次`}
                </Text>
              </SettingsRow>
              <SettingsRow
                label="累计 Token"
                hint={`输入 ${formatTokenCount(usageValues.totalInputTokens)} · 输出 ${formatTokenCount(usageValues.totalOutputTokens)} · 缓存 ${formatTokenCount(usageValues.totalCachedTokens)}`}
              >
                <Text
                  style={{ color: theme.colors.foreground, fontSize: 14 }}
                >
                  {formatTokenCount(
                    usageValues.totalInputTokens + usageValues.totalOutputTokens,
                  )}
                </Text>
              </SettingsRow>
              <SettingsRow
                label="估算费用"
                hint={
                  usageValues.pricedCalls < usageValues.totalCalls
                    ? `仅含已获取价格的 ${usageValues.pricedCalls}/${usageValues.totalCalls} 次调用。`
                    : "按模型目录价格估算。"
                }
              >
                <Text
                  style={{ color: theme.colors.foreground, fontSize: 14 }}
                >
                  {formatUsdAmount(usageValues.estimatedCostUsd)}
                </Text>
              </SettingsRow>
              <SettingsRow
                label="按模型明细"
                hint={
                  usageModelRows.length > 0
                    ? `只显示实际用过的 ${usageModelRows.length} 个模型。`
                    : "暂无用过的模型。"
                }
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    showUsageModelDetails ? "收起模型明细" : "展开模型明细"
                  }
                  disabled={usageModelRows.length === 0}
                  onPress={() =>
                    setShowUsageModelDetails((open) => !open)
                  }
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    opacity:
                      usageModelRows.length === 0 ? 0.5 : pressed ? 0.7 : 1,
                  })}
                >
                  <Text
                    style={{
                      color: theme.colors.accent,
                      fontSize: 14,
                    }}
                  >
                    {showUsageModelDetails ? "收起" : "展开"}
                  </Text>
                  <Icon
                    name={showUsageModelDetails ? "ChevronUp" : "ChevronDown"}
                    size={16}
                    color={theme.colors.accent}
                  />
                </Pressable>
              </SettingsRow>
              {showUsageModelDetails
                ? usageModelRows.map(([modelKey, modelUsage]) => (
                    <SettingsRow
                      key={modelKey}
                      label={modelKey}
                      hint={`输入 ${formatTokenCount(modelUsage.inputTokens)} · 输出 ${formatTokenCount(modelUsage.outputTokens)} · 缓存 ${formatTokenCount(modelUsage.cachedTokens)} · ${modelUsage.calls} 次`}
                    >
                      <Text
                        style={{
                          color: theme.colors.foreground,
                          fontSize: 14,
                        }}
                      >
                        {formatUsdAmount(modelUsage.estimatedCostUsd)}
                      </Text>
                    </SettingsRow>
                  ))
                : null}
            </>
          ) : (
            <SettingsRow label="统计">
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 14 }}>
                统计加载中…
              </Text>
            </SettingsRow>
          )}
          <SettingsAction
            label="重置统计"
            hint="清零累计调用、Token 与费用统计。"
            actionLabel="重置"
            disabled={usageState.status !== "ready" || usageState.saving}
            onPress={() => {
              void usageState.reset();
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title="热词与历史"
        info="热词会在每次修正时作为上下文发送，用于把近似发音或写法的词修正为热词本身。修正历史仅保存在本机，用于阶段性总结出易错词和专业术语。"
      >
        <SettingsCard>
          <View style={{ paddingHorizontal: 16, paddingVertical: 16, gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 16 }}>
                热词列表
              </Text>
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: 14,
                }}
              >
                用空格、换行或逗号隔开都可以。也可以点“开始总结”，从历史记录中自动提取易错词和专业术语追加到这里。
              </Text>
            </View>
            <TextInput
              multiline
              accessibilityLabel="热词列表"
              autoCorrect={false}
              spellCheck={false}
              value={hotwordsDraft}
              onChangeText={setHotwordsDraft}
              placeholder={"输入热词，用空格隔开\n如：Paseo OpenCode Go"}
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{
                minHeight: 120,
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
            label="保存热词"
            hint={hotwordsDirty ? "有尚未保存的修改。" : "当前内容已保存。"}
            error={historyState.status === "ready" ? historyState.saveError : null}
            actionLabel={historyState.saving ? "保存中…" : "保存"}
            disabled={
              historyState.status !== "ready" ||
              historyState.saving ||
              !hotwordsDirty
            }
            onPress={() => {
              if (historyState.status !== "ready") return;
              void historyState.save(
                { ...historyState.values, hotwords: parsedHotwords },
                historyState.revision,
              );
            }}
          />
          <SettingsAction
            label="从历史总结热词"
            hint={
              pendingHistoryCount > 0
                ? `有 ${pendingHistoryCount} 条历史尚未总结；每满 20 条也会自动总结一次。`
                : "暂无待总结的历史；每满 20 条修正会自动总结一次。"
            }
            actionLabel={summarizingHotwords ? "总结中…" : "开始总结"}
            disabled={
              summarizingHotwords ||
              pendingHistoryCount <= 0 ||
              settings.saving
            }
            onPress={() => {
              void runHotwordSummary();
            }}
          />
          <SettingsRow
            label="历史记录"
            hint="仅保留最近 300 条实际发生修正的输入与输出，用于总结热词。"
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 14 }}>
              {`${historyValues.entries.length} 条`}
            </Text>
          </SettingsRow>
          <SettingsAction
            label="清除历史"
            hint="只清除输入/输出记录，热词保留。"
            actionLabel="清除"
            disabled={
              historyState.status !== "ready" ||
              historyState.saving ||
              historyValues.entries.length === 0
            }
            onPress={() => {
              if (historyState.status !== "ready") return;
              void historyState.save(
                { ...historyState.values, entries: [], summarizedCount: 0 },
                historyState.revision,
              );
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
                保存后生效。提示词中写 {"{{hotwords}}"} 可把热词列表插入该处；不写则热词随每次请求的用户消息发送。
              </Text>
            </View>
            <TextInput
              multiline
              accessibilityLabel="后台 Agent 指令"
              autoCorrect={false}
              spellCheck={false}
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

      <Modal
        title="选择模型"
        open={modelPickerOpen}
        onOpenChange={setModelPickerOpen}
      >
        <Modal.Content
          scrollable={false}
          contentContainerStyle={{ padding: 0, gap: 0 }}
        >
          <FlatList
            style={{ flex: 1, minHeight: 0 }}
            data={modelOptions}
            keyExtractor={(item) => item.value || "__none__"}
            renderItem={({ item }) => {
              const selected = item.value === model;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  accessibilityState={{ selected }}
                  disabled={settings.saving}
                  onPress={() => {
                    setModelPickerOpen(false);
                    selectModel(item.value);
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
                    opacity: settings.saving ? 0.5 : 1,
                  })}
                >
                  {selected ? (
                    <Icon
                      name="Check"
                      size={16}
                      color={theme.colors.accent}
                    />
                  ) : (
                    <View style={{ width: 16, height: 16 }} />
                  )}
                  <View style={{ flexShrink: 1, gap: 2 }}>
                    <Text
                      style={{
                        color: selected
                          ? theme.colors.accent
                          : theme.colors.foreground,
                        fontSize: 15,
                      }}
                    >
                      {item.label}
                    </Text>
                    {item.contextWindow ? (
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: 12,
                        }}
                      >
                        {`上下文 ${formatTokenCount(item.contextWindow)}`}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            }}
          />
        </Modal.Content>
      </Modal>

      <Modal
        title="选择模型（直连 API）"
        open={directModelPickerOpen}
        onOpenChange={setDirectModelPickerOpen}
      >
        <Modal.Content
          scrollable={false}
          contentContainerStyle={{ padding: 0, gap: 0 }}
        >
          <FlatList
            style={{ flex: 1, minHeight: 0 }}
            data={directModels}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => {
              const selected = item.id === apiModelDraft.trim();
              const meta = formatDirectModelMeta(item);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.id}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setApiModelDraft(item.id);
                    setDirectModelPickerOpen(false);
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
                    <Icon
                      name="Check"
                      size={16}
                      color={theme.colors.accent}
                    />
                  ) : (
                    <View style={{ width: 16, height: 16 }} />
                  )}
                  <View style={{ flexShrink: 1, gap: 2 }}>
                    <Text
                      style={{
                        color: selected
                          ? theme.colors.accent
                          : theme.colors.foreground,
                        fontSize: 15,
                      }}
                    >
                      {item.id}
                    </Text>
                    {meta ? (
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: 12,
                        }}
                      >
                        {meta}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            }}
          />
        </Modal.Content>
      </Modal>
    </View>
  );
}
