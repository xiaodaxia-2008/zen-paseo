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
import { View } from "react-native";
import { aiCorrectionSettings } from "../shared/ai-correction-settings";

export function AiCorrectionSettings({ layout }: PluginSurfaceProps) {
  const paseo = usePaseo();
  const settings = useSettings(aiCorrectionSettings);
  const agents = useQuery({
    queryKey: ["zen-paseo", "ai-correction", "agents"],
    queryFn: () =>
      paseo.agents.list({
        filter: { includeArchived: false },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: 100 },
      }),
  });

  const options = [
    { value: "", label: "未选择" },
    ...(agents.data?.entries.map(({ agent }) => ({
      value: agent.id,
      label: `${agent.title?.trim() || agent.id.slice(0, 12)} · ${agent.provider}${agent.model ? `/${agent.model}` : ""}`,
    })) ?? []),
  ];

  if (
    settings.status === "ready" &&
    settings.values.agentId &&
    !options.some((option) => option.value === settings.values.agentId)
  ) {
    options.push({
      value: settings.values.agentId,
      label: `当前选择（不可用）· ${settings.values.agentId}`,
    });
  }

  const settingsError =
    settings.status === "error" || settings.status === "invalid"
      ? settings.error
      : settings.saveError;
  const agentsError = agents.error
    ? agents.error instanceof Error
      ? agents.error.message
      : String(agents.error)
    : null;

  return (
    <View style={{ gap: layout.compact ? 16 : 20 }}>
      <SettingsSection
        title="AI 修正"
        info="选择一个专用 Agent。每次修正都会成为该 Agent 对话历史中的一个回合。"
      >
        <SettingsCard>
          <SettingsSelect
            label="修正智能体"
            hint="仅使用空闲智能体；不会打断正在运行的任务。"
            error={settingsError ?? agentsError}
            value={settings.status === "ready" ? settings.values.agentId : ""}
            options={options}
            disabled={settings.status !== "ready" || agents.isPending || settings.saving}
            onValueChange={(agentId) => {
              if (settings.status !== "ready") return;
              void settings.save(
                { ...settings.values, agentId },
                settings.revision,
              );
            }}
          />
          <SettingsAction
            label="智能体列表"
            hint="刷新 Paseo 中可用的智能体。"
            actionLabel={agents.isFetching ? "刷新中…" : "刷新"}
            disabled={agents.isFetching}
            onPress={() => void agents.refetch()}
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
