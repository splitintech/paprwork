# paprwork functional readiness audit

30 December 2026 · Reviewed `master` at [24567942e1](https://github.com/splitintech/paprwork/commit/24567942e1a73fffb45de783fd67ea0175b61ad5).

**Selected agent backend paths passed. Desktop and hosted agent operation remain partially verified.**

This Electron application combines local agent execution, conversation and artifact storage, a gateway and optional external model/cloud integrations. Browser demo data can render independently of those services.

## User workflows and backend coverage

| Workflow | Evidence at this revision | Remaining boundary |
| --- | --- | --- |
| Run an agent conversation | Twenty-five focused unit tests passed for first response handling, persistence and model requirements. | Exercise a new desktop profile with an authorised model provider, stream the reply, restart and reopen the saved conversation. |
| Create and revisit an artifact | The application implements workspaces, tools and jobs. Its browser demonstration uses sample content. | Run a real agent-tool job with disposable local files and prove the artifact and job status survive a restart. |
| Use hosted execution | The fork contains cloud gateway and hosted-app deployment definitions. | Account-backed dispatch, billing, remote completion and release packaging were outside the selected unit checks. |

## Verification record

| Check | Entry point | Observed result |
| --- | --- | --- |
| agent-units | `Vitest unit-backend · first-chunk watchdog, persistence, model requirements` | Passed · 25 passed (25) |

GitHub returned no check rollup for this commit. Local results above describe only the listed checks.

## Distribution and hosted evidence

GitHub listed no published release for this repository at the time of review. The source revision is identified above.

The [public engineering page](https://www.splitin.net/engineering/open-internal-tools/paprwork) returned HTTP 200 with Vercel’s `react-request-ssr` response header and a heading in the original HTML. This checks the product page. The workflow results above describe the executable itself.

## Acceptance still open

Verify a packaged clean install with a real provider, one local tool call and one authorised hosted job. Retain receipts for each execution mode.

## Reviewed source

- [INSTALL.md](https://github.com/splitintech/paprwork/blob/24567942e1a73fffb45de783fd67ea0175b61ad5/INSTALL.md)
- [tests/agent-first-chunk-watchdog.test.ts](https://github.com/splitintech/paprwork/blob/24567942e1a73fffb45de783fd67ea0175b61ad5/tests/agent-first-chunk-watchdog.test.ts)
- [tests/agent-message-persistence.test.ts](https://github.com/splitintech/paprwork/blob/24567942e1a73fffb45de783fd67ea0175b61ad5/tests/agent-message-persistence.test.ts)
- [tests/agent-chat-llm-requirements.test.ts](https://github.com/splitintech/paprwork/blob/24567942e1a73fffb45de783fd67ea0175b61ad5/tests/agent-chat-llm-requirements.test.ts)
- [Dockerfile.cloud-agent-gateway](https://github.com/splitintech/paprwork/blob/24567942e1a73fffb45de783fd67ea0175b61ad5/Dockerfile.cloud-agent-gateway)
