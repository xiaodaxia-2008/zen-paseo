import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RpcInput } from "@getpaseo/plugin";
import type {
  PluginHandlerContext,
  PluginSettings,
} from "@getpaseo/plugin/server";
import type { output as ZodOutput } from "zod";
import type { aiCorrectionSettings } from "../shared/ai-correction-settings";
import {
  type aiCorrectionRpc,
  buildCorrectionPrompt,
  correctionConfigFingerprint,
  parseCorrectionResponse,
} from "../shared/ai-correction";

const RUN_TIMEOUT_MS = 120_000;
const CORRECTION_DIRECTORY = join(tmpdir(), "zen-paseo-ai-correction");
const ROLE_LABEL = "zen-paseo.role";
const ROLE_VALUE = "ai-correction";
const CONFIG_LABEL = "zen-paseo.config";
const USES_METADATA = "zen-paseo.aiCorrectionUses";
const WORKSPACE_METADATA = "zen-paseo.aiCorrectionWorkspace";
const WORKSPACE_VALUE = "ai-correction";
const MANAGED_TITLE = "zen-paseo AI 修正";
const busyConfigurations = new Set<string>();

type SettingsValues = ZodOutput<typeof aiCorrectionSettings.schema>;
type PaseoApi = PluginHandlerContext["paseo"];
type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;

function readUseCount(agent: { metadata?: Record<string, unknown> }): number {
  const value = agent.metadata?.[USES_METADATA];
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : 0;
}

async function archiveQuietly(agent: AgentHandle): Promise<void> {
  try {
    await agent.archive();
  } catch {
    // A concurrent cleanup or daemon restart can make the handle disappear.
  }
}

type WorkspaceHandle = ReturnType<PaseoApi["workspaces"]["ref"]>;

/**
 * Find or create the one visible workspace that hosts every correction
 * agent. Creating an agent from a bare cwd makes a fresh workspace each
 * time, so rotations must go through this shared workspace instead.
 */
async function findOrCreateManagedWorkspace(
  paseo: PaseoApi,
): Promise<WorkspaceHandle> {
  await mkdir(CORRECTION_DIRECTORY, { recursive: true });
  const listed = await paseo.workspaces.list({ page: { limit: 100 } });
  const existing = listed.entries.find(
    (entry) =>
      !entry.archivingAt &&
      entry.background !== true &&
      (entry.metadata?.[WORKSPACE_METADATA] === WORKSPACE_VALUE ||
        ((entry.title === MANAGED_TITLE || entry.name === MANAGED_TITLE) &&
          entry.projectRootPath === CORRECTION_DIRECTORY)),
  );
  if (existing) return paseo.workspaces.ref(existing);

  return paseo.workspaces.create({
    source: { kind: "directory", path: CORRECTION_DIRECTORY },
    title: MANAGED_TITLE,
    metadata: { [WORKSPACE_METADATA]: WORKSPACE_VALUE },
  });
}

async function createManagedAgent(
  paseo: PaseoApi,
  settings: SettingsValues,
  fingerprint: string,
): Promise<AgentHandle> {
  const providerAndModel = settings.model.startsWith(`${settings.provider}/`)
    ? settings.model
    : `${settings.provider}/${settings.model}`;
  const workspace = await findOrCreateManagedWorkspace(paseo);

  return workspace.agents.create({
    title: MANAGED_TITLE,
    background: false,
    config: {
      provider: providerAndModel,
      thinkingOptionId: settings.thinkingOptionId || undefined,
      systemPrompt: settings.systemPrompt,
      toolPolicy: { preapproved: [] },
    },
    labels: {
      [ROLE_LABEL]: ROLE_VALUE,
      [CONFIG_LABEL]: fingerprint,
    },
    metadata: { [USES_METADATA]: 0 },
  });
}

async function getManagedAgent(
  paseo: PaseoApi,
  settings: SettingsValues,
  fingerprint: string,
): Promise<{ agent: AgentHandle; useCount: number }> {
  const directory = await paseo.agents.list({
    includeBackground: true,
    filter: {
      labels: { [ROLE_LABEL]: ROLE_VALUE },
      includeArchived: false,
      includeBackground: true,
    },
    sort: [{ key: "updated_at", direction: "desc" }],
    page: { limit: 100 },
  });

  let matchingAgent: (typeof directory.entries)[number]["agent"] | undefined;
  for (const { agent } of directory.entries) {
    if (agent.labels[CONFIG_LABEL] === fingerprint && !matchingAgent) {
      matchingAgent = agent;
      continue;
    }
    if (agent.status !== "running" && agent.status !== "initializing") {
      await archiveQuietly(paseo.agents.ref(agent));
    }
  }

  if (matchingAgent) {
    const agent = paseo.agents.ref(matchingAgent);
    const refreshed = await agent.refresh();
    if (refreshed && !agent.archivedAt) {
      if (agent.status === "running" || agent.status === "initializing") {
        throw new Error("AI 修正 Agent 当前正忙，请稍后再试");
      }
      // Visibility is fixed at creation, so a legacy hidden agent cannot be
      // shown in place; retire it and let the caller create a visible one.
      if (refreshed.agent.background !== true) {
        const useCount = readUseCount(refreshed.agent);
        if (useCount < settings.maxReuseTurns) {
          return { agent, useCount };
        }
      }
      await archiveQuietly(agent);
    }
  }

  return {
    agent: await createManagedAgent(paseo, settings, fingerprint),
    useCount: 0,
  };
}

export async function correctInput(
  { text }: RpcInput<typeof aiCorrectionRpc>,
  paseo: PaseoApi,
  settings: PluginSettings<typeof aiCorrectionSettings.schema>,
): Promise<{ text: string }> {
  const currentSettings = await settings.read();
  if (currentSettings.status !== "ready") {
    throw new Error(`AI 修正设置无效：${currentSettings.error}`);
  }

  const values = currentSettings.values;
  if (!values.provider || !values.model) {
    throw new Error("请先在 zen-paseo 插件设置中选择提供商和模型");
  }
  const fingerprint = correctionConfigFingerprint(values);
  if (busyConfigurations.has(fingerprint)) {
    throw new Error("AI 修正 Agent 正在处理另一个请求，请稍后再试");
  }

  busyConfigurations.add(fingerprint);
  try {
    const { agent, useCount } = await getManagedAgent(
      paseo,
      values,
      fingerprint,
    );
    const result = await agent.run(buildCorrectionPrompt(text), {
      timeoutMs: RUN_TIMEOUT_MS,
      activeTurnBehavior: "queue",
    });

    if (result.status === "timeout") {
      throw new Error("AI 修正等待超时；智能体可能仍在运行，请稍后查看其状态");
    }
    if (result.status === "permission") {
      throw new Error("AI 修正 Agent 请求了权限；本操作不会自动批准权限");
    }
    if (result.status !== "idle" || !result.lastMessage) {
      throw new Error(result.error ?? "AI 修正 Agent 没有返回结果");
    }

    let correctedText: string;
    try {
      correctedText = parseCorrectionResponse(result.lastMessage);
    } finally {
      try {
        await agent.setMetadata({ [USES_METADATA]: useCount + 1 });
      } catch {
        // If the counter cannot be persisted, retire the agent instead of
        // allowing its context to grow without a reliable limit.
        await archiveQuietly(agent);
      }
    }
    return { text: correctedText };
  } finally {
    busyConfigurations.delete(fingerprint);
  }
}
