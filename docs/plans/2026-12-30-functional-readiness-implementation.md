# paprwork implementation and acceptance plan

30 December 2026 · Proposed work · [Functional readiness audit](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/docs/audits/2026-12-30-functional-readiness.md) · [Planning baseline](https://github.com/splitintech/paprwork/commit/70b9d067053accf32b486a20be86b696545f6355).

**Starting point.** Selected agent backend paths passed. Desktop and hosted agent operation remain partially verified.

**Accountable roles.** Desktop, gateway and persistence maintainers own their respective stages. A test provider account holder qualifies model and cloud behavior.

**Prepare before starting.** Use a fresh desktop profile, disposable project files, an authorised low-risk model account and a test deployment for any claimed hosted execution mode.

## Remaining audit items

| Audited workflow | Open work recorded in the audit | Steps |
| --- | --- | --- |
| Run an agent conversation | Exercise a new desktop profile with an authorised model provider, stream the reply, restart and reopen the saved conversation. | 1, 2, 3, 5 |
| Create and revisit an artifact | Run a real agent-tool job with disposable local files and prove the artifact and job status survive a restart. | 2, 3, 5 |
| Use hosted execution | Account-backed dispatch, billing, remote completion and release packaging were outside the selected unit checks. | 4, 5 |

## Implementation sequence

### 1. Establish the desktop-to-gateway contract

Install/build the actual Electron candidate on an empty profile. Trace renderer request, gateway, selected model and stored conversation identity. Reuse the first-chunk, model-requirement and persistence fixtures for refusal and timeout cases.

**Acceptance.** The operator can distinguish missing model configuration from an accepted run, and the first streamed chunk is associated with the intended conversation.

### 2. Run a real local agent task

Ask the configured agent to inspect an explicitly selected synthetic file and create a small original text artifact in the disposable workspace. Observe tool permissions, cancellation, completion and the saved artifact ID.

**Acceptance.** The user can open the artifact through the desktop UI and inspect the matching conversation and tool result without giving access to unrelated files.

### 3. Prove durability and recovery

Restart after the first chunk, during one bounded job and after the final write. Verify message ordering, persisted output, job status and recovery of a user-aborted operation. Turn each actual failure into a focused regression.

**Acceptance.** Completed messages/artifacts survive a fresh process. Incomplete jobs have one clear recoverable state and reopening a thread does not create duplicate operations.

### 4. Qualify the hosted agent path separately

Deploy the selected gateway/app-host candidate in a disposable account. Submit one test job, observe downstream completion, retrieve its artifact in the originating workspace, and record cost and teardown. Exercise a lost response without blindly resubmitting.

**Acceptance.** The desktop can correlate the cloud job and result. Cancellation/recovery and cleanup are evident from the provider, and the operator knows which services are needed.

### 5. Validate distribution on supported platforms

Package a candidate for the platforms the fork will claim. Install in a clean profile, migrate a copy of the previous profile, check privacy settings and reopen the test artifact. Publish a version only for systems that passed this flow.

**Acceptance.** The release record contains candidate versions, install/upgrade evidence, one local tool run and the status of each advertised hosted path.

## Implementation and qualification record · 1 January 2027

| Step | Implementation and evidence | Release acceptance |
| --- | --- | --- |
| 1. Desktop → gateway → model | The production renderer derives its HTTP and WebSocket gateway port from Electron preload. `scripts/test-functional-readiness.mjs` starts Electron on a free port with empty Chromium and Papr profiles, checks the rendered application and gateway health, and exercises a missing model key and the conversation ID on the first output from a loopback Ollama fixture. Model authentication logs retain only the authentication method. A 2.7.2 desktop run also streamed and persisted a real inference turn from Qwen2.5-1.5B in local llama.cpp at model revision `91cad51170dc`, with chat ID `5cc1f8d9-13b9-41c1-9823-18c73238d775`. | Repeat with an authorized model account and keep the provider receipt. |
| 2. Real local tool job | The fixture selects a synthetic file in one temporary job directory. Its subagent exposes `read_file` and `write_file`, and the real job executor writes a short text file after the read tool returns the synthetic marker. The harness checks the logs, file contents, and the renderer’s artifact endpoint. The deterministic model fixture supplies tool decisions and uses only files created for this test in its disposable workspace. | Repeat with the installed candidate and the chosen model. The fixture establishes a two-tool allowlist and selected-file access. File-specific permission enforcement remains unverified. |
| 3. Restart and cancellation | The gateway emits an initial short text delta without waiting for a full buffer, saves it before sending it and preserves the same assistant row at completion. It replays a repeat stream request while that request remains in its registry. At startup, the jobs service hydrates indexed job runtime before reconciling interrupted desktop work. The harness asserts message order, stable IDs and the provider request count after reopening, checks that cancellation closes the model request, and force-stops the fixture processes during an active job to check its persisted interrupted status. | Retain the candidate transcript, job ID and artifact locator from the run. |
| 4. Hosted execution | The desktop records an intent before submitting a manual cloud job. Concurrent clicks share one in-process request. After a lost response, the next click checks for the previous result using that request ID. A matching provider terminal event updates the workspace job; an ambiguous response keeps dispatch blocked. Six focused cloud dispatch/correlation tests use a simulated memory API. Both hosted processes returned HTTP 200 locally with synthetic configuration. The agent gateway refused a missing shared key and rejected a malformed authenticated request. | Account-backed gateway, app-host behavior, durable provider correlation, cancellation, billing, cloud artifact return and teardown require a disposable deployment and provider account. |
| 5. Platform distribution | The pre-package check rejects configuration fields outside the public desktop allowlist shared with the generator. The non-release candidate workflow assembles and exercises the bundle on macOS arm64 and x64, Windows x64 and Linux x64. It runs the same isolated fixture against each executable. | A passing candidate job covers bundle startup and fixture behavior. Signed installer installation, previous-version profile migration, commercial login, and the live hosted flow require separate release evidence. |

### Local verification receipts

- `npm run build` completed with Node 24.13.0. The focused backend checks passed 68 tests in 11 suites, including interrupted job runtime recovery and the short initial text regression.
- The Electron 2.7.2 source candidate passed `node scripts/test-functional-readiness.mjs` on macOS arm64. A profile with no Papr account opened all five Home tables. The completed conversation reopened through the Chats sidebar, and a force-stopped conversation kept its first output without resubmission.
- Job `4fbaec31-1f2c-47dc-b548-4c64d1258a08` ran the real `read_file` and `write_file` tools with synthetic model decisions. The renderer reopened `4fbaec31-1f2c-47dc-b548-4c64d1258a08/readiness-output.txt` after restart. Cancelling job `20777274-2fd3-4c59-a97d-1c04b7099717` closed its model request. The interrupted job `8bae9fa3-884d-46ed-8fc3-dc0e34fbf7d6` returned as failed and required an explicit new run.
- The separate local Qwen run was a real inference check. Provider billing, provider cancellation and hosted artifact return are still part of deployed acceptance.

### Reproduce the isolated desktop run

From a fresh checkout with Node 24 and a graphical session, run `npm ci`, `npm run build`, and `node scripts/test-functional-readiness.mjs`. On headless Linux wrap the last command in `xvfb-run --auto-servernum`. To test an already assembled application, set `PAPR_READINESS_EXECUTABLE` to the application executable. The script uses temporary profiles, the Ollama wire protocol over loopback, and no provider key. Set `PAPR_READINESS_REAL_BASE_URL`, `PAPR_READINESS_REAL_MODEL` and `PAPR_READINESS_REAL_PROVIDER` (`ollama` or `openai`) to add a short inference turn against a local Ollama or OpenAI Responses-compatible endpoint after the fixture passes. Add `--real-model-only` to run that inference turn independently. It checks that the bundled Home schema opens without an account, then verifies that telemetry and cloud settings survive restart after disabling them in the isolated profile.

To produce a non-release candidate on the host, run `npx electron-builder --dir --publish never` with the host target from the [Desktop functional readiness workflow](../../.github/workflows/functional-readiness.yml). Use the candidate executable for the same fixture. macOS candidate bundles use ad-hoc signing, with no notarization or distribution credentials. For an installer upgrade receipt, first create the synthetic job and artifact in a previous released build. Quit the previous build, copy both its Chromium profile and Papr workspace, and launch the candidate on the copies. Check privacy preferences, chat identity, job status and artifact contents before publishing a platform release.

### Qualify hosted execution in a disposable account

Use a namespace with no existing schedules. Deploy the [Cloud Agent Gateway](../../Dockerfile.cloud-agent-gateway) for job execution. Deploy the [Cloud App Host](../../Dockerfile.cloud-app-host) if the acceptance job serves a hosted mini-app. Configure their separate shared keys and the workspace repository, memory runtime, model credentials and any test database needed by the chosen job. Push the synthetic job and record the workspace/job ID, desktop request ID, provider execution ID, timestamps and artifact location. Interrupt only the client response once, then reopen the same workspace and check the provider run before invoking **Run in Cloud** again. Compare the provider’s single run and billing entry to the desktop result, then cancel any held run at the provider and tear down the disposable resources. The desktop also retains the provider run ID when the runtime supplies it.

A lost response with no matching provider receipt keeps `Jobs/<job-id>/logs/.pending-cloud-run.json` in the originating workspace. Leave the marker in place until you have confirmed the outcome using the provider’s history. If the provider establishes that dispatch was rejected or the operator records a terminal result, quit the app, preserve the marker with the receipt, and move the marker out of the job log folder before starting a new run. The runtime’s end-to-end support for the submitted `Idempotency-Key` and matching `requestId` must be recorded in the hosted acceptance run.

## Verification

- Compile the local agent gateway. `npm run build:gateway`.
- Build the desktop process. `npm run build:electron`.
- Repeat the audited and cloud recovery tests. `npx vitest run --project unit-backend tests/agent-first-chunk-watchdog.test.ts tests/agent-message-persistence.test.ts tests/agent-chat-llm-requirements.test.ts tests/cloud-job-run.test.ts`. Include `tests/agent-stream-orchestrator.test.ts` for short first output and `tests/jobs-service-runtime-patch.test.ts` for restart recovery.

## Recovery and handoff

Disable hosted dispatch if upstream completion cannot be reconciled. Preserve the profile and artifact store before downgrade and reattach outstanding jobs by provider ID rather than submitting them again.

## Source and test references

- [INSTALL.md](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/INSTALL.md)
- [tests/agent-first-chunk-watchdog.test.ts](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/tests/agent-first-chunk-watchdog.test.ts)
- [tests/agent-message-persistence.test.ts](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/tests/agent-message-persistence.test.ts)
- [tests/agent-chat-llm-requirements.test.ts](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/tests/agent-chat-llm-requirements.test.ts)
- [Dockerfile.cloud-agent-gateway](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/Dockerfile.cloud-agent-gateway)
