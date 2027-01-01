#!/usr/bin/env node
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { _electron as electron } from "playwright";

const project = fileURLToPath(new URL("..", import.meta.url));
const root = await mkdtemp(path.join(os.tmpdir(), "papr-readiness-"));
const home = path.join(root, "home");
const profile = path.join(root, "chromium");
const workspace = path.join(home, "Papr");
const model = "papr-readiness-fixture";
const completePrompt = "READINESS_STREAM_COMPLETE";
const cancelPrompt = "READINESS_STREAM_CANCEL";
const restartPrompt = "READINESS_STREAM_RESTART";
const toolPrompt = "READINESS_TOOL_JOB";
const stoppedJobPrompt = "READINESS_JOB_HOLD";
const cancelledJobPrompt = "READINESS_JOB_CANCEL";
const sample = `source-${randomUUID()}`;
const output = `Extracted synthetic record ${sample}\n`;
const requests = new Map();
const closedResponses = new Set();
let jobFiles;
let application;
let gatewayPid;
let log = "";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

function ollamaRecord(message, done = false, reason = "stop") {
  return JSON.stringify({
    model,
    created_at: new Date().toISOString(),
    message: { role: "assistant", content: "", ...message },
    done,
    ...(done ? { done_reason: reason, prompt_eval_count: 10, eval_count: 5 } : {}),
  }) + "\n";
}

const provider = createServer(async (request, response) => {
  try {
    if (request.url !== "/api/chat") {
      response.writeHead(404).end();
      return;
    }
    const bytes = [];
    for await (const chunk of request) bytes.push(chunk);
    const body = JSON.parse(Buffer.concat(bytes));
    const turns = body.messages.filter(({ role }) => role === "user");
    const prompt = turns.at(-1)?.content ?? "";
    const scenario = [completePrompt, cancelPrompt, restartPrompt, toolPrompt, stoppedJobPrompt, cancelledJobPrompt]
      .find((name) => prompt.includes(name));
    assert.equal(body.model, model);
    if (scenario) requests.set(scenario, (requests.get(scenario) ?? 0) + 1);

    response.writeHead(200, { "Content-Type": "application/x-ndjson" });
    if (scenario === toolPrompt) {
      const tools = body.tools.map(({ function: tool }) => tool.name);
      assert(tools.includes("read_file") && tools.includes("write_file"));
      assert(!tools.includes("bash"));
      const results = body.messages.filter(({ role }) => role === "tool");
      const call = (name, args) => response.end(ollamaRecord({
        tool_calls: [{ function: { name, arguments: args } }],
      }, true, "tool_calls"));
      if (results.length === 0) {
        call("read_file", { path: jobFiles.input });
      } else if (results.length === 1) {
        assert(results[0].content.includes(sample));
        call("write_file", { path: jobFiles.output, content: output });
      } else {
        assert(results.at(-1).content.includes("success"));
        response.write(ollamaRecord({ content: "Synthetic artifact saved." }));
        response.end(ollamaRecord({}, true));
      }
      return;
    }

    response.write(ollamaRecord({ content: `${scenario ?? "Fixture"} first token. ` }));
    if ([cancelPrompt, restartPrompt, stoppedJobPrompt, cancelledJobPrompt].includes(scenario)) {
      response.once("close", () => closedResponses.add(scenario));
      return;
    }
    await delay(180);
    response.write(ollamaRecord({ content: "Second token." }));
    response.end(ollamaRecord({}, true));
  } catch (error) {
    log += `\n[fixture] ${error.stack}\n`;
    response.destroy();
  }
});

async function waitUntil(check, label, timeout = 35_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

// Pass only process-launch environment, then point all profile stores and provider traffic
// at the fixture. This avoids inheriting the operator’s keys and configuration directories.
const launchEnvNames = ["PATH", "SystemRoot", "WINDIR", "ComSpec", "PATHEXT", "TEMP", "TMP",
  "TMPDIR", "DISPLAY", "XAUTHORITY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "LANG", "LC_ALL"];

async function launch(gatewayPort, providerPort, realModel) {
  const env = Object.fromEntries(launchEnvNames.flatMap((name) =>
    process.env[name] ? [[name, process.env[name]]] : []));
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, "appdata"),
    LOCALAPPDATA: path.join(home, "localappdata"),
    XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_DATA_HOME: path.join(home, "data"),
    NODE_ENV: "production",
    GATEWAY_PORT: String(gatewayPort),
    OLLAMA_BASE_URL: `http://127.0.0.1:${providerPort}/api`,
    PAPR_MEMORY_SERVER_URL: `http://127.0.0.1:${providerPort}`,
    PAPRWORK_TELEMETRY_ENABLED: "false",
    PAPR_AUTO_UPDATE: "false",
    PAPR_REGISTER_PROTOCOL: "false",
    ELECTRON_ENABLE_LOGGING: "1",
  });
  if (realModel?.provider === "openai") {
    env.OPENAI_BASE_URL = realModel.baseURL;
    env.OPENAI_API_KEY = "readiness-loopback-only";
  } else if (realModel?.provider === "ollama") {
    env.OLLAMA_BASE_URL = realModel.baseURL;
  }
  const executablePath = process.env.PAPR_READINESS_EXECUTABLE && path.resolve(process.env.PAPR_READINESS_EXECUTABLE);
  gatewayPid = undefined;
  application = await electron.launch({
    ...(executablePath ? { executablePath } : {}),
    args: [ ...(executablePath ? [] : [project]), `--user-data-dir=${profile}` ],
    env,
    timeout: 60_000,
  });
  application.process().stdout?.on("data", (chunk) => { log += chunk.toString(); });
  application.process().stderr?.on("data", (chunk) => { log += chunk.toString(); });
  const page = await application.firstWindow({ timeout: 60_000 });
  await page.getByTestId("new-chat-button").waitFor({ timeout: 60_000 });
  const actualProfile = await application.evaluate(({ app }) => app.getPath("userData"));
  assert.equal(path.resolve(actualProfile), path.resolve(profile));
  const port = String(gatewayPort);
  const origin = `http://localhost:${port}`;
  assert.equal(new URL(page.url()).origin, origin);
  assert.equal(await page.evaluate(() => window.electronAPI.env.GATEWAY_PORT), port);
  const rendererConnection = page.waitForEvent("websocket", {
    predicate: (socket) => new URL(socket.url()).port === port,
  });
  await page.reload();
  await rendererConnection;
  await waitUntil(async () => {
    try {
      return (await (await fetch(`${origin}/health`)).json()).status === "ok";
    } catch {
      return false;
    }
  }, "gateway ready");
  const diagnostics = await (await fetch(`${origin}/api/debug/gateway-background`)).json();
  gatewayPid = diagnostics.process.pid;
  assert(Number.isInteger(gatewayPid) && gatewayPid > 0 && gatewayPid !== application.process().pid);
  const version = await page.evaluate(() => window.electronAPI.getAppVersion());
  console.log(`Electron candidate ${version} loaded the renderer and gateway on port ${port}`);

  // Use the renderer’s WebSocket origin and exercise the same message protocol as GatewayClient.
  await page.evaluate(async () => {
    const url = new URL(location.origin);
    url.protocol = "ws:";
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    const events = [];
    socket.addEventListener("message", ({ data }) => events.push(JSON.parse(data)));
    window.readiness = { socket, events };
  });
  return page;
}

async function send(page, type, payload, id = randomUUID()) {
  await page.evaluate((message) => window.readiness.socket.send(JSON.stringify(message)), { id, type, payload });
  return id;
}

async function response(page, id, { type, chunk, timeout = 35_000 } = {}) {
  const result = await page.waitForFunction(({ id, type, chunk }) => window.readiness.events.find((event) =>
    event.id === id && (!type || event.type === type) && (!chunk || event.data?.type === chunk)),
  { id, type, chunk }, { timeout });
  return result.jsonValue();
}

async function call(page, type, payload) {
  const message = await response(page, await send(page, type, payload));
  assert.equal(message.success, true, `${type}: ${message.error ?? JSON.stringify(message.data)}`);
  return message.data;
}

async function startChat(page, prompt, config) {
  const { chatId } = await call(page, "chat:create", { title: prompt });
  const payload = {
    chatId,
    message: prompt,
    config: config ?? { provider: "ollama", model, systemPrompt: "Reply to this synthetic qualification case.", maxSteps: 4 },
  };
  const id = await send(page, "agent:stream", payload);
  return { chatId, id, payload };
}

async function assertHistory(page, chatId, prompt, outputText) {
  const history = await call(page, "agent:history", { chatId });
  assert.deepEqual(history.map(({ role }) => role), ["user", "assistant"]);
  assert.equal(history[0].content, prompt);
  assert.match(history[1].content, outputText);
  return history.map(({ id }) => id);
}

async function closeDesktop({ force = false } = {}) {
  const instance = application;
  application = undefined;
  if (!instance) return;
  const desktop = instance.process();
  if (desktop.exitCode !== null || desktop.signalCode !== null) return;
  const exited = once(desktop, "exit").then(() => true);
  if (!force) {
    void instance.close().catch(() => undefined);
    if (await Promise.race([exited, delay(4_000, false, { ref: false })])) return;
  }
  if (gatewayPid) {
    try {
      process.kill(gatewayPid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  desktop.kill("SIGKILL");
  assert(await Promise.race([exited, delay(4_000, false, { ref: false })]), "Fixture Electron process did not exit");
}

async function restart(gatewayPort, providerPort) {
  await closeDesktop({ force: true });
  // Let Chromium release the old profile's child-process handles before relaunch.
  await delay(300);
  return launch(gatewayPort, providerPort);
}

function getRealModelConfig() {
  const suppliedBase = process.env.PAPR_READINESS_REAL_BASE_URL;
  if (!suppliedBase) return null;
  const base = new URL(suppliedBase);
  assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
  assert.equal(base.protocol, "http:");
  const realProvider = process.env.PAPR_READINESS_REAL_PROVIDER ?? "ollama";
  const realModel = process.env.PAPR_READINESS_REAL_MODEL;
  assert(["openai", "ollama"].includes(realProvider));
  assert(realModel, "Set PAPR_READINESS_REAL_MODEL for the loopback inference endpoint");
  return { provider: realProvider, model: realModel, baseURL: base.toString() };
}

async function qualifyRealModel(gatewayPort, providerPort, realModel) {
  const page = await launch(gatewayPort, providerPort, realModel);
  const prompt = "Write one short sentence about a reusable blue cup.";
  const real = await startChat(page, prompt, { provider: realModel.provider, model: realModel.model,
    systemPrompt: "Reply in one sentence. Use no tools or external data.", maxSteps: 1, maxTokens: 72 });
  const deadline = Date.now() + 180_000;
  const first = await response(page, real.id, { type: "agent:chunk", chunk: "text-delta", timeout: deadline - Date.now() });
  assert.equal(first.data.chatId, real.chatId);
  const done = await response(page, real.id, { type: "agent:complete", timeout: Math.max(1, deadline - Date.now()) });
  assert.equal(done.data.chatId, real.chatId);
  await assertHistory(page, real.chatId, prompt, /\S/);
  console.log(`Loopback model completion verified (${realModel.provider}/${realModel.model}, ${real.chatId})`);
}

async function qualifyFixture(gatewayPort, providerPort) {
  let page = await launch(gatewayPort, providerPort);
  await waitUntil(() => page.evaluate(async () => {
    const response = await fetch("/api/db/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appId: "bbb7e17e-c810-47ef-b9ce-c8a83c0cd16c",
        sourceId: "briefs",
        sql: "SELECT (SELECT count(*) FROM briefs), (SELECT count(*) FROM brief_reviews), (SELECT count(*) FROM tasks), (SELECT count(*) FROM goals), (SELECT count(*) FROM goal_entities)",
      }),
    });
    return response.ok;
  }), "default Home database migrations");
  console.log("Fresh profile provisioned all five Home tables without a Papr account");
  await call(page, "settings:save-preferences", {
    cloudSyncEnabled: false, cloudAutoPublishEnabled: false,
  });
  await page.evaluate(() => window.electronAPI.telemetry.setEnabled(false));

  const refused = await startChat(page, "READINESS_MISSING_PROVIDER", {
    provider: "openai", model: "gpt-5.4", systemPrompt: "Synthetic case.",
  });
  const refusal = await response(page, refused.id);
  assert.equal(refusal.success, false);
  assert.match(refusal.error, /key|sign in/i);
  assert.deepEqual(await call(page, "agent:history", { chatId: refused.chatId }), []);

  const complete = await startChat(page, completePrompt);
  const first = await response(page, complete.id, { type: "agent:chunk", chunk: "text-delta" });
  assert.equal(first.data.chatId, complete.chatId);
  assert.match(first.data.payload.text, /first token/);
  await send(page, "agent:stream", complete.payload, complete.id);
  const result = await response(page, complete.id, { type: "agent:complete" });
  assert.equal(result.data.chatId, complete.chatId);
  const completedIds = await assertHistory(page, complete.chatId, completePrompt, /first token.*Second token/);
  assert.equal(requests.get(completePrompt), 1);

  const cancelled = await startChat(page, cancelPrompt);
  await response(page, cancelled.id, { type: "agent:chunk", chunk: "text-delta" });
  await call(page, "agent:stop", { chatId: cancelled.chatId });
  const cancelledIds = await assertHistory(page, cancelled.chatId, cancelPrompt, /first token/);
  console.log(`Stream identity, model refusal and stop verified (${complete.chatId}, ${cancelled.chatId})`);

  const interrupted = await startChat(page, restartPrompt);
  await response(page, interrupted.id, { type: "agent:chunk", chunk: "text-delta" });
  page = await restart(gatewayPort, providerPort);
  assert.deepEqual(await assertHistory(page, complete.chatId, completePrompt, /Second token/), completedIds);
  assert.deepEqual(await assertHistory(page, cancelled.chatId, cancelPrompt, /first token/), cancelledIds);
  await assertHistory(page, interrupted.chatId, restartPrompt, /first token/);
  const chats = page.getByRole("button", { name: "Chats", exact: true });
  await chats.hover();
  await page.getByRole("menuitem", { name: new RegExp(completePrompt) }).click({ timeout: 15_000 });
  await page.getByTestId("chat-container").getByText(/Second token/).waitFor({ timeout: 15_000 });
  assert.equal(requests.get(restartPrompt), 1);
  assert.equal(requests.get(completePrompt), 1);
  console.log(`Completed and interrupted conversations reopened without resubmission (${interrupted.chatId})`);

  const { agent: subagent } = await call(page, "subagent:upsert", {
    name: "Readiness agent", description: "Uses only selected synthetic files",
    systemPrompt: "Use the selected input in the fixture job directory and write the output next to it.",
    provider: "ollama", model, allowedToolIds: ["read_file", "write_file"], memoryPolicy: "none", maxTurns: 4,
  });
  const job = await call(page, "jobs:create", {
    name: "Readiness artifact job", type: "subagent", appIds: ["__standalone__"],
    subAgentId: subagent.id, command: toolPrompt, memoryPolicy: "none", maxTurns: 4,
  });
  const dir = path.join(workspace, "Jobs", job.id);
  jobFiles = { input: path.join(dir, "readiness-input.txt"), output: path.join(dir, "readiness-output.txt") };
  await call(page, "jobs:write-file", { jobId: job.id, filename: "readiness-input.txt", content: sample });
  await call(page, "jobs:update", { jobId: job.id,
    command: `${toolPrompt}\nRead only ${jobFiles.input}. Extract its synthetic record into ${jobFiles.output}.`,
  });
  const finalJob = await call(page, "jobs:run", { jobId: job.id });
  assert.equal(finalJob.status, "completed", JSON.stringify(finalJob));
  assert(finalJob.lastExecutionId);
  assert.equal(await readFile(jobFiles.output, "utf8"), output);
  const logs = await call(page, "jobs:logs", { jobId: job.id });
  assert.match(logs.logs, /Tool: read_file/);
  assert.match(logs.logs, /Tool: write_file/);
  assert.match(logs.logs, new RegExp(sample));
  console.log(`Local job completed both file tools and saved its artifact (${job.id})`);

  async function createHeldJob(name, command) {
    return call(page, "jobs:create", {
      name, type: "subagent", appIds: ["__standalone__"],
      subAgentId: subagent.id, command, memoryPolicy: "none", maxTurns: 2,
    });
  }
  const stoppedJob = await createHeldJob("Readiness cancelled job", cancelledJobPrompt);
  const running = await send(page, "jobs:run", { jobId: stoppedJob.id });
  await waitUntil(() => requests.get(cancelledJobPrompt) === 1, "cancellable job dispatch");
  assert.equal((await call(page, "jobs:stop", { jobId: stoppedJob.id })).status, "cancelled");
  await waitUntil(() => closedResponses.has(cancelledJobPrompt), "model connection to close after cancellation");
  assert.equal((await response(page, running)).data.status, "cancelled");
  console.log(`Job cancellation closed the model request (${stoppedJob.id})`);

  const held = await createHeldJob("Readiness interrupted job", stoppedJobPrompt);
  await send(page, "jobs:run", { jobId: held.id });
  await waitUntil(() => requests.get(stoppedJobPrompt) === 1, "bounded job dispatch");
  page = await restart(gatewayPort, providerPort);
  const afterRestart = await call(page, "jobs:get", { jobId: held.id });
  assert.equal(afterRestart.status, "failed");
  assert.match(afterRestart.error, /interrupted/i);
  assert.equal(requests.get(stoppedJobPrompt), 1);
  const reopenedJob = await call(page, "jobs:get", { jobId: job.id });
  assert.equal(reopenedJob.status, "completed");
  assert.equal(reopenedJob.lastExecutionId, finalJob.lastExecutionId);
  assert.equal((await call(page, "jobs:get", { jobId: stoppedJob.id })).status, "cancelled");
  const settings = await call(page, "settings:get");
  assert.equal(settings.preferences.cloudSyncEnabled, false);
  assert.equal(settings.preferences.cloudAutoPublishEnabled, false);
  assert.equal((await page.evaluate(() => window.electronAPI.telemetry.getEnabled())).enabled, false);
  const artifact = await call(page, "jobs:read-file", { jobId: job.id, filename: "readiness-output.txt" });
  assert.equal(artifact.content, output);
  const artifactUrl = new URL(`/api/jobs/${job.id}/files/readiness-output.txt`, page.url());
  const artifactResponse = await page.goto(artifactUrl.href);
  assert.equal(artifactResponse?.status(), 200);
  assert.equal((await page.locator("body").innerText()).trim(), output.trim());
  console.log(`Persisted job, tools and reopened artifact verified (${job.id}/readiness-output.txt)`);
  console.log(`Interrupted job had one recoverable status (${held.id})`);
}

try {
  await Promise.all([home, profile, path.join(workspace, "data")].map((entry) => mkdir(entry, { recursive: true })));
  const providerPort = await listen(provider);
  const reservation = createServer();
  const gatewayPort = await listen(reservation);
  await close(reservation);
  const realModel = getRealModelConfig();
  if (process.argv.includes("--real-model-only")) {
    assert(realModel, "Set the loopback inference endpoint before running --real-model-only");
    await qualifyRealModel(gatewayPort, providerPort, realModel);
  } else {
    await qualifyFixture(gatewayPort, providerPort);
    if (realModel) {
      await closeDesktop();
      await qualifyRealModel(gatewayPort, providerPort, realModel);
    }
  }
} catch (error) {
  console.error(log.slice(-12_000));
  throw error;
} finally {
  await close(provider);
  await closeDesktop();
  await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
}
