import type { PaseoApi } from "@getpaseo/client";
import type { PluginSettings } from "@getpaseo/plugin/server";
import type { RpcInput } from "@getpaseo/plugin";
import type { aiCorrectionSettings } from "../shared/ai-correction-settings";
import {
  type aiCorrectionRpc,
  buildCorrectionPrompt,
  parseCorrectionResponse,
} from "../shared/ai-correction";

const RUN_TIMEOUT_MS = 120_000;
const busyAgents = new Set<string>();

export async function correctInput(
  { text }: RpcInput<typeof aiCorrectionRpc>,
  paseo: PaseoApi,
  settings: PluginSettings<typeof aiCorrectionSettings.schema>,
): Promise<{ text: string }> {
  const currentSettings = await settings.read();
  if (currentSettings.status !== "ready") {
    throw new Error(`AI 修正设置无效：${currentSettings.error}`);
  }

  const agentId = currentSettings.values.agentId.trim();
  if (!agentId) {
    throw new Error("请先在 zen-paseo 插件设置中选择一个修正智能体");
  }
  if (busyAgents.has(agentId)) {
    throw new Error("修正智能体正在处理另一个请求，请稍后再试");
  }

  const agent = paseo.agents.ref(agentId);
  const refreshed = await agent.refresh();
  if (!refreshed || agent.archivedAt) {
    throw new Error("所选修正智能体不存在或已归档，请重新选择");
  }
  if (agent.status !== "idle") {
    throw new Error("修正智能体当前正忙，请等待它空闲后再试");
  }

  busyAgents.add(agentId);
  try {
    const result = await agent.run(buildCorrectionPrompt(text), {
      timeoutMs: RUN_TIMEOUT_MS,
      activeTurnBehavior: "queue",
    });

    if (result.status === "timeout") {
      throw new Error("AI 修正等待超时；智能体可能仍在运行，请稍后查看其状态");
    }
    if (result.status === "permission") {
      throw new Error("修正智能体请求了权限；本操作不会自动批准权限");
    }
    if (result.status !== "idle" || !result.lastMessage) {
      throw new Error(result.error ?? "修正智能体没有返回结果");
    }

    return { text: parseCorrectionResponse(result.lastMessage) };
  } finally {
    busyAgents.delete(agentId);
  }
}
