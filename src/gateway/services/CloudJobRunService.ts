/**
 * Run a synced job on Papr Cloud while the desktop is awake (manual cloud test path).
 */

import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { getPaprRoot } from "../../core/utils/paprRoot.js";
import { cloudApiFetch } from "../utils/cloudApiClient.js";
import { getPaprApiKey } from "../utils/keyResolver.js";
import type { JobRuntimePatch } from "../types/cloudRuntime.js";
import { getCloudSyncService } from "./CloudSyncService.js";
import type { JobRecord } from "./jobs/types.js";
import type { JobsService } from "./JobsService.js";
import { CLOUD_AGENT_JOB_TIMEOUT_MS } from "../../core/constants/cloudAgentLimits.js";
import { buildJobRunDimensions } from "../../core/telemetry/jobRunTelemetry.js";
import { getGatewayTelemetry } from "./gatewayTelemetry.js";

export type JobRunRuntime = "local" | "cloud";

interface CloudJobRunApiResponse {
  jobId: string;
  runId?: string;
  name?: string;
  type?: string;
  status: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  lastOutput?: string;
  error?: string | null;
  backend?: string;
  tier?: string;
}

interface PendingCloudRun {
  requestId: string;
  submittedAt: string;
  result?: { payload: CloudJobRunApiResponse; recordedAt: string };
}

const activeRuns = new Map<string, Promise<JobRecord>>();
const terminalStatuses = new Set(["completed", "failed", "cancelled"]);

function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function readPendingRun(marker: string): Promise<PendingCloudRun | null> {
  try {
    const pending = JSON.parse(await fs.readFile(marker, "utf8")) as PendingCloudRun;
    if (typeof pending?.requestId === "string" && typeof pending.submittedAt === "string") {
      return pending;
    }
  } catch (error) {
    if (isMissingFile(error)) return null;
  }
  throw new Error("Cloud dispatch record could not be read. Check provider history before running this job again.");
}

function cloudRunTimeoutMs(job: JobRecord): number {
  if (job.type === "agent" || job.type === "subagent") {
    return CLOUD_AGENT_JOB_TIMEOUT_MS;
  }
  return 600_000;
}

async function appendCloudRunLog(
  logDirectory: string,
  requestId: string,
  payload: CloudJobRunApiResponse,
  recordedAt: string,
): Promise<void> {
  const logPath = path.join(logDirectory, "run.log");
  const header = `\n[${recordedAt}] ☁️ Cloud run (backend=${payload.backend ?? "unknown"}, request=${requestId}, run=${payload.runId ?? "unknown"})\n`;
  const existing = await fs.readFile(logPath, "utf8").catch((error) => {
    if (isMissingFile(error)) return "";
    throw error;
  });
  if (existing.includes(header)) return;
  const body = [payload.stdout, payload.stderr].filter(Boolean).join("\n");
  const footer = `\nexitCode=${payload.exitCode} status=${payload.status}\n`;
  await fs.appendFile(logPath, `${header}${body}${footer}`, "utf8");
}

/**
 * Cloud runs previously emitted nothing, so total agent hours silently meant
 * "local only". Same event names and dimension builder as the local path, with
 * surface=cloud as the only difference — so charts can sum both or split them.
 */
function emitCloudRunTelemetry(
  job: JobRecord,
  payload: CloudJobRunApiResponse,
  durationMs: number,
): void {
  const succeeded = payload.exitCode === 0;
  const dimensions = buildJobRunDimensions({
    jobId: job.id,
    jobType: job.type,
    appIds: job.appIds,
    durationMs,
    surface: "cloud",
    // Reached only via the explicit run-in-cloud action; scheduled cloud runs
    // report through applyCloudRunPatch instead.
    trigger: "manual",
    subAgentId: job.subAgentId,
  });

  getGatewayTelemetry().trackFireAndForget(
    succeeded ? "paprwork_job_completed" : "paprwork_job_failed",
    succeeded
      ? { ...dimensions, exit_code: payload.exitCode, attempts: 1 }
      : {
          ...dimensions,
          exit_code: payload.exitCode,
          error_type: `exit_${payload.exitCode}`,
          attempts: 1,
        },
  );
}

async function syncAfterCloudRun(
  jobsService: JobsService,
  jobId: string,
  result: NonNullable<PendingCloudRun["result"]>,
  pending: PendingCloudRun,
): Promise<void> {
  const { payload, recordedAt } = result;
  await jobsService.applyCloudRunPatch({
    jobId,
    requestId: pending.requestId,
    runId: payload.runId,
    lastRunAt: pending.submittedAt,
    completedAt: recordedAt,
    status: payload.status,
    exitCode: payload.exitCode,
    lastOutput: payload.lastOutput ?? payload.stdout,
    error: payload.error,
    recordedAt,
    source: "cloud_manual",
  });
}

function pendingRunError(requestId: string): Error {
  return new Error(
    `Cloud run outcome is unknown (request ${requestId}). Run in Cloud will check for the result without starting another run. Check provider history before clearing this request.`,
  );
}

async function finishCloudRun(
  jobsService: JobsService,
  job: JobRecord,
  workspace: string,
  marker: string,
  pending: PendingCloudRun,
): Promise<JobRecord> {
  if (workspace !== getPaprRoot()) {
    throw new Error("Workspace changed. Reopen the original workspace to recover the cloud run.");
  }
  if (pending.result) {
    const { payload, recordedAt } = pending.result;
    await appendCloudRunLog(path.dirname(marker), pending.requestId, payload, recordedAt);
    await syncAfterCloudRun(jobsService, job.id, pending.result, pending);
  } else {
    const response = await cloudApiFetch("/v1/cloud/runtime/job-runtime", {
      signal: AbortSignal.timeout(15_000),
    })
      .catch(() => null);
    if (!response?.ok) throw pendingRunError(pending.requestId);
    const body = await response.json().catch(() => null) as { patches?: JobRuntimePatch[] } | null;
    const patches = Array.isArray(body?.patches) ? body.patches : [];
    const patch = patches.find((item) => item.jobId === job.id &&
      item.source === "cloud_manual" && item.requestId === pending.requestId &&
      terminalStatuses.has(item.status));
    if (!patch) throw pendingRunError(pending.requestId);
    if (workspace !== getPaprRoot()) {
      throw new Error("Workspace changed. Reopen the original workspace to recover the cloud run.");
    }
    await jobsService.applyCloudRunPatch(patch);
  }

  const updated = await jobsService.getJob(job.id);
  if (!updated) throw new Error(`Job missing after cloud run: ${job.id}`);
  await fs.unlink(marker);
  return updated;
}

async function dispatchCloudRun(
  jobsService: JobsService,
  jobId: string,
  workspace: string,
  marker: string,
): Promise<JobRecord> {
  const job = await jobsService.getJob(jobId);
  if (!job) throw new Error(`Job not found: ${jobId}`);

  const previous = await readPendingRun(marker);
  if (previous) return finishCloudRun(jobsService, job, workspace, marker, previous);
  if (job.status === "running" || job.status === "waiting_permission") {
    throw new Error(`Job is already running locally: ${job.name}`);
  }

  const apiKey = await getPaprApiKey();
  if (!apiKey) throw new Error("PAPR_API_KEY not configured. Login with Papr first.");
  const cloudSync = getCloudSyncService();
  if (cloudSync) {
    console.log(`[CloudJobRun] Pushing workspace before cloud run: ${jobId}`);
    await cloudSync.pushNow();
  } else {
    console.warn("[CloudJobRun] Cloud Sync not active — cloud may run last-pushed GitHub state");
  }
  if (workspace !== getPaprRoot()) {
    throw new Error("Workspace changed before the cloud run was submitted.");
  }

  const timeoutMs = cloudRunTimeoutMs(job);
  const startedAt = Date.now();
  const pending: PendingCloudRun = {
    requestId: randomUUID(),
    submittedAt: new Date(startedAt).toISOString(),
  };
  await fs.mkdir(path.dirname(marker), { recursive: true });
  await fs.writeFile(marker, JSON.stringify(pending), { flag: "wx", mode: 0o600 });

  let response: Response;
  try {
    response = await cloudApiFetch("/v1/cloud/runtime/job-run", {
      method: "POST",
      body: { jobId, tier: "sandbox", timeoutMs },
      apiKey,
      idempotencyKey: pending.requestId,
      signal: AbortSignal.timeout(timeoutMs + 30_000),
    });
  } catch {
    throw pendingRunError(pending.requestId);
  }

  if (!response.ok) {
    // These responses explicitly deny admission. A timeout, conflict, gateway error,
    // or unrecognized response could mean the provider started the work.
    if (![400, 401, 403, 404, 422].includes(response.status)) {
      throw pendingRunError(pending.requestId);
    }
    await fs.unlink(marker);
    throw new Error(`Cloud job run failed (${response.status}).`);
  }

  const payload = (await response.json().catch(() => null)) as CloudJobRunApiResponse | null;
  if (!payload || payload.jobId !== job.id || !terminalStatuses.has(payload.status) ||
      !Number.isInteger(payload.exitCode)) {
    throw pendingRunError(pending.requestId);
  }

  pending.result = { payload, recordedAt: new Date().toISOString() };
  const resultFile = `${marker}.${pending.requestId}.tmp`;
  await fs.writeFile(resultFile, JSON.stringify(pending), { mode: 0o600 });
  await fs.rename(resultFile, marker);
  const updated = await finishCloudRun(jobsService, job, workspace, marker, pending);
  emitCloudRunTelemetry(job, payload, Date.now() - startedAt);
  return updated;
}

export async function runJobInCloud(jobsService: JobsService, jobId: string): Promise<JobRecord> {
  const workspace = getPaprRoot();
  const marker = path.join(workspace, "Jobs", jobId, "logs", ".pending-cloud-run.json");
  const active = activeRuns.get(marker);
  if (active) return active;

  const run = dispatchCloudRun(jobsService, jobId, workspace, marker);
  activeRuns.set(marker, run);
  try {
    return await run;
  } finally {
    activeRuns.delete(marker);
  }
}
