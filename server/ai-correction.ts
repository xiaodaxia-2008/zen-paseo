import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { RpcInput } from "@getpaseo/plugin";
import type {
  PluginHandlerContext,
  PluginSettings,
} from "@getpaseo/plugin/server";
import type { output as ZodOutput } from "zod";
import type { aiCorrectionSettings } from "../shared/ai-correction-settings";
import { aiCorrectionUsageSettings } from "../shared/ai-correction-settings";
import {
  type aiCorrectionRpc,
  type DirectModelInfo,
  type directModelsRpc,
  type TokenUsage,
  buildCorrectionPrompt,
  correctionConfigFingerprint,
  estimateCostUsd,
  extractChatCompletionText,
  extractChatUsage,
  extractDirectModels,
  normalizeChatCompletionsUrl,
  normalizeModelsUrl,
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

// OpenCode Go rejects chat requests without a session header and asks
// clients to identify themselves; the ID stays stable for routing/caching.
const DIRECT_API_SESSION_ID = randomUUID();
const DIRECT_API_HEADERS = {
  "user-agent": "zen-paseo/0.1.0",
  "x-opencode-session": DIRECT_API_SESSION_ID,
};

type SettingsValues = ZodOutput<typeof aiCorrectionSettings.schema>;
type UsageValues = ZodOutput<typeof aiCorrectionUsageSettings.schema>;
type ModelUsage = UsageValues["models"][string];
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

/**
 * Archiving the dedicated visible workspace created by an earlier version,
 * so correction conversations stay out of the workspace sidebar again.
 */
async function archiveLegacyVisibleWorkspace(paseo: PaseoApi): Promise<void> {
  try {
    const listed = await paseo.workspaces.list({ page: { limit: 100 } });
    const entry = listed.entries.find(
      (candidate) =>
        !candidate.archivingAt &&
        candidate.background !== true &&
        (candidate.metadata?.[WORKSPACE_METADATA] === WORKSPACE_VALUE ||
          ((candidate.title === MANAGED_TITLE ||
            candidate.name === MANAGED_TITLE) &&
            candidate.projectRootPath === CORRECTION_DIRECTORY)),
    );
    if (entry) await paseo.workspaces.ref(entry).archive();
  } catch {
    // Best effort: a leftover empty workspace is harmless.
  }
}

async function createManagedAgent(
  paseo: PaseoApi,
  settings: SettingsValues,
  fingerprint: string,
): Promise<AgentHandle> {
  await mkdir(CORRECTION_DIRECTORY, { recursive: true });
  await archiveLegacyVisibleWorkspace(paseo);
  const providerAndModel = settings.model.startsWith(`${settings.provider}/`)
    ? settings.model
    : `${settings.provider}/${settings.model}`;

  return paseo.agents.create({
    cwd: CORRECTION_DIRECTORY,
    title: MANAGED_TITLE,
    background: true,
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
      // Visibility is fixed at creation: a legacy visible agent is retired
      // in favour of a hidden background one so correction conversations
      // stay out of the workspace.
      if (refreshed.agent.background === true) {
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

async function correctViaDirectApi(
  values: SettingsValues,
  text: string,
): Promise<string> {
  const baseUrl = values.apiBaseUrl.trim();
  const model = values.apiModel.trim();
  if (!baseUrl || !model) {
    throw new Error("请先在 zen-paseo 插件设置中填写直连 API 地址和模型");
  }

  let endpoint: URL;
  try {
    endpoint = new URL(normalizeChatCompletionsUrl(baseUrl));
  } catch {
    throw new Error("直连 API 地址无效，请填写完整的接口地址");
  }
  if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") {
    throw new Error("直连 API 地址无效，请填写完整的接口地址");
  }

  const apiKey = values.apiKey.trim();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RUN_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        ...DIRECT_API_HEADERS,
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: values.systemPrompt },
          { role: "user", content: buildCorrectionPrompt(text) },
        ],
        stream: false,
        ...(values.apiReasoningEffort
          ? { reasoning_effort: values.apiReasoningEffort }
          : {}),
      }),
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("直连 API 调用超时，请稍后再试");
    }
    throw new Error(
      `无法连接直连 API：${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).trim().slice(0, 300);
    throw new Error(
      `直连 API 调用失败（HTTP ${response.status}）${detail ? `：${detail}` : ""}`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("直连 API 返回的不是有效 JSON");
  }
  const content = extractChatCompletionText(payload);
  const usage = extractChatUsage(payload);
  if (usage) {
    await recordUsage({ modelKey: model, usage });
  }
  return parseCorrectionResponse(content);
}

const MODELS_FETCH_TIMEOUT_MS = 30_000;

function emptyModelUsage(): ModelUsage {
  return {
    calls: 0,
    inputTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    pricedCalls: 0,
  };
}

/**
 * The server settings handle is read-only, so usage totals are persisted
 * directly to the usage document's file in the daemon's settings store
 * (same envelope the daemon writes). Updates are serialized in-process.
 */
const USAGE_FILE = join(
  process.env.PASEO_HOME ?? join(homedir(), ".paseo"),
  "plugin-settings",
  "zen-paseo",
  "ai-correction-usage.json",
);
let usageQueue: Promise<void> = Promise.resolve();

async function readUsageDoc(): Promise<UsageValues> {
  try {
    const raw = await readFile(USAGE_FILE, "utf8");
    const parsed = JSON.parse(raw) as { values?: unknown };
    return aiCorrectionUsageSettings.schema.parse(
      parsed.values ?? {},
    ) as UsageValues;
  } catch {
    return aiCorrectionUsageSettings.schema.parse({}) as UsageValues;
  }
}

async function writeUsageDoc(values: UsageValues): Promise<void> {
  await mkdir(dirname(USAGE_FILE), { recursive: true });
  const target = USAGE_FILE;
  const temporary = `${target}.${randomUUID()}.tmp`;
  const raw = JSON.stringify({
    version: aiCorrectionUsageSettings.version,
    values,
  });
  try {
    await writeFile(temporary, raw, { mode: 0o600 });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

function updateUsageDoc(
  mutate: (doc: UsageValues) => UsageValues | null,
): Promise<void> {
  const task = async () => {
    const doc = await readUsageDoc();
    const next = mutate(doc);
    if (next) await writeUsageDoc(next);
  };
  usageQueue = usageQueue.then(task, task);
  return usageQueue;
}

async function recordModelCatalog(models: DirectModelInfo[]): Promise<void> {
  await updateUsageDoc((doc) => {
    const nextModels = { ...doc.models };
    let changed = false;
    for (const info of models) {
      const previous = nextModels[info.id] ?? emptyModelUsage();
      const merged: ModelUsage = {
        ...previous,
        ...(info.contextWindow !== undefined
          ? { contextWindow: info.contextWindow }
          : {}),
        ...(info.maxOutputTokens !== undefined
          ? { maxOutputTokens: info.maxOutputTokens }
          : {}),
        ...(info.inputCostPerMillion !== undefined
          ? { inputCostPerMillion: info.inputCostPerMillion }
          : {}),
        ...(info.outputCostPerMillion !== undefined
          ? { outputCostPerMillion: info.outputCostPerMillion }
          : {}),
        ...(info.cachedInputCostPerMillion !== undefined
          ? { cachedInputCostPerMillion: info.cachedInputCostPerMillion }
          : {}),
      };
      if (JSON.stringify(merged) !== JSON.stringify(previous)) changed = true;
      nextModels[info.id] = merged;
    }
    return changed ? { ...doc, models: nextModels } : null;
  });
}

async function recordUsage(entry: {
  modelKey: string;
  usage: TokenUsage;
}): Promise<void> {
  try {
    await updateUsageDoc((doc) => {
      const bareId = entry.modelKey.includes("/")
        ? entry.modelKey.slice(entry.modelKey.indexOf("/") + 1)
        : entry.modelKey;
      const catalog = doc.models[entry.modelKey] ?? doc.models[bareId];
      const cost =
        entry.usage.costUsd ??
        estimateCostUsd(entry.usage, {
          inputCostPerMillion: catalog?.inputCostPerMillion,
          outputCostPerMillion: catalog?.outputCostPerMillion,
          cachedInputCostPerMillion: catalog?.cachedInputCostPerMillion,
        });
      const previous = doc.models[entry.modelKey] ?? emptyModelUsage();
      const modelNext: ModelUsage = {
        ...previous,
        calls: previous.calls + 1,
        inputTokens: previous.inputTokens + entry.usage.inputTokens,
        cachedTokens: previous.cachedTokens + entry.usage.cachedTokens,
        outputTokens: previous.outputTokens + entry.usage.outputTokens,
        estimatedCostUsd: previous.estimatedCostUsd + (cost ?? 0),
        pricedCalls: previous.pricedCalls + (cost !== undefined ? 1 : 0),
      };
      return {
        ...doc,
        totalCalls: doc.totalCalls + 1,
        totalInputTokens: doc.totalInputTokens + entry.usage.inputTokens,
        totalCachedTokens: doc.totalCachedTokens + entry.usage.cachedTokens,
        totalOutputTokens: doc.totalOutputTokens + entry.usage.outputTokens,
        estimatedCostUsd: doc.estimatedCostUsd + (cost ?? 0),
        pricedCalls: doc.pricedCalls + (cost !== undefined ? 1 : 0),
        lastRecordedAt: new Date().toISOString(),
        models: { ...doc.models, [entry.modelKey]: modelNext },
      };
    });
  } catch {
    // Statistics are best-effort and must never fail a correction.
  }
}

export async function fetchDirectModels({
  baseUrl,
  apiKey,
}: RpcInput<typeof directModelsRpc>): Promise<{ models: DirectModelInfo[] }> {
  let endpoint: URL;
  try {
    endpoint = new URL(normalizeModelsUrl(baseUrl));
  } catch {
    throw new Error("直连 API 地址无效，请填写完整的接口地址");
  }
  if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") {
    throw new Error("直连 API 地址无效，请填写完整的接口地址");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MODELS_FETCH_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "GET",
      signal: controller.signal,
      headers: {
        ...DIRECT_API_HEADERS,
        ...(apiKey.trim()
          ? { authorization: `Bearer ${apiKey.trim()}` }
          : {}),
      },
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("获取模型列表超时，请稍后再试");
    }
    throw new Error(
      `无法连接直连 API：${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).trim().slice(0, 300);
    throw new Error(
      `获取模型列表失败（HTTP ${response.status}）${detail ? `：${detail}` : ""}`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("接口返回的不是有效 JSON");
  }
  const models = extractDirectModels(payload);
  try {
    await recordModelCatalog(models);
  } catch {
    // Pricing snapshots are best-effort; the list still returns.
  }
  return { models };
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
  if (values.backend === "direct") {
    return { text: await correctViaDirectApi(values, text) };
  }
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

    const lastUsage = result.final?.lastUsage;
    if (lastUsage) {
      const cached = lastUsage.cachedInputTokens ?? 0;
      const input = (lastUsage.inputTokens ?? 0) + cached;
      const output = lastUsage.outputTokens ?? 0;
      if (input > 0 || output > 0) {
        const modelKey = values.model.startsWith(`${values.provider}/`)
          ? values.model
          : `${values.provider}/${values.model}`;
        await recordUsage({
          modelKey,
          usage: {
            inputTokens: input,
            cachedTokens: cached,
            outputTokens: output,
          },
        });
      }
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
