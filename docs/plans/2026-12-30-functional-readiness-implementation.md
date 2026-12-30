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

## Verification

- Compile the local agent gateway. `npm run build:gateway`.
- Build the desktop process. `npm run build:electron`.
- Repeat the focused audited tests. `npx vitest run --project unit-backend tests/agent-first-chunk-watchdog.test.ts tests/agent-message-persistence.test.ts tests/agent-chat-llm-requirements.test.ts`.

## Recovery and handoff

Disable hosted dispatch if upstream completion cannot be reconciled. Preserve the profile and artifact store before downgrade and reattach outstanding jobs by provider ID rather than submitting them again.

## Source and test references

- [INSTALL.md](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/INSTALL.md)
- [tests/agent-first-chunk-watchdog.test.ts](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/tests/agent-first-chunk-watchdog.test.ts)
- [tests/agent-message-persistence.test.ts](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/tests/agent-message-persistence.test.ts)
- [tests/agent-chat-llm-requirements.test.ts](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/tests/agent-chat-llm-requirements.test.ts)
- [Dockerfile.cloud-agent-gateway](https://github.com/splitintech/paprwork/blob/70b9d067053accf32b486a20be86b696545f6355/Dockerfile.cloud-agent-gateway)
