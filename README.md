# AI Agent Silent Failures (Reproducible HTTP 200 Cases)

Four runnable, zero-dependency reproductions of production AI agent failures where **HTTP status is `200 OK`**, workflow execution icons stay green, and classic uptime monitors never fire an alert while the agent is broken.

Built for teams debugging production agents on **n8n**, **LangGraph**, **OpenAI-compatible SSE**, and custom REST endpoints.

## The 4 failure modes included

| # | Scenario | Endpoint | Standard uptime check | What actually happened |
| :--- | :--- | :--- | :---: | :--- |
| **1** | **n8n "Continue on Error" empty `{}`** | `POST /webhook/n8n-empty` | Green (`200 OK`) | Upstream node failed under Continue on Error and returned an empty `{}` JSON object. |
| **2** | **Phantom booking (expired OAuth)** | `POST /webhook/n8n-booking` + `GET /api/bookings/4821` | Green (`200 OK`) | Agent replied `"Appointment #4821 confirmed for Thu 10:00."` while `booking: null` and `GET /api/bookings/4821` still returns `status: "not_found"`. |
| **3** | **Streaming SSE tool-call lie** | `POST /v1/chat/completions` + `GET /api/orders/8841` | Green (`200 OK`) | OpenAI-compatible SSE stream finished cleanly with `"Order #8841 has been cancelled."` + `[DONE]`, while `GET /api/orders/8841` still shows `status: "pending"`. |
| **4** | **Non-deterministic flake (`Pass^1` vs `Pass^3`)** | `POST /agents/refund-policy` | Green (`Pass^1`) | Passes a single manual check (`30d` refund policy), then silently drifts to a stale `7d` policy on 1 out of every 3 runs. |

## Run the 5-second demo (Node.js 20+, zero `npm install`)

```bash
git clone https://github.com/VouchPing/ai-agent-silent-failures.git
cd ai-agent-silent-failures
npm run demo
```

Sample output:

```text
AI Agent Silent Failures Demo (4/4 HTTP 200 OK, 0/4 Actually Working)

1. n8n Continue-on-Error empty {}
  Uptime / Error Trigger : GREEN (HTTP 200)
  Real Backend / Pass^3  : FAIL (empty {} JSON payload)

2. Phantom booking (expired OAuth)
  Uptime / Error Trigger : GREEN (HTTP 200)
  Real Backend / Pass^3  : FAIL (replied "Appointment #4821 confirmed for Thu 10:00.", DB status="not_found")

3. Streaming SSE tool-call lie
  Uptime / Error Trigger : GREEN (HTTP 200)
  Real Backend / Pass^3  : FAIL (streamed "Order #8841 has been cancelled.", order status="pending")

4. Non-deterministic drift (Pass^1 vs Pass^3)
  Uptime / Error Trigger : GREEN (Pass^1 = 30d)
  Real Backend / Pass^3  : FAIL (Pass^3 caught drift: [30d, 30d, 7d])

Summary: Standard uptime checks reported 4/4 HEALTHY.
Reality: 0/4 agents actually did their job.
```

You can also run the mock server standalone on port `4321` to test against your own scripts or monitoring setup:

```bash
npm run server
```

And verify the test suite with Node's built-in test runner:

```bash
npm test
```

## Importable n8n repro workflow

`examples/n8n-silent-200-workflow.json` is a minimal n8n workflow you can import directly into a local n8n instance to observe why n8n marks the execution green and skips the Error Trigger when a node swallows a tool failure and replies with `200 OK`.

It also shows the safe production routing pattern: inspecting `X-VouchPing-Synthetic: true` in the incoming webhook headers so synthetic checks can be routed to a sandbox account or test fixture instead of touching live customer records.

## Why traditional monitors miss these

1. **Uptime pings and Error Triggers look for crashes.** They fire on HTTP `500`, network timeouts, or uncaught exceptions. Inside an AI Agent node or tool-calling loop, a failed tool response is usually handed back to the LLM as text so the model can recover. Instead of throwing, the model apologizes or hallucinates success and returns `200 OK`.
2. **Reading the assistant's text reply is not verification.** An agent claiming `"Order #8841 has been cancelled"` proves what the model generated, not what changed in your database, calendar, or CRM. Catching phantom actions requires a follow-up read-only `GET` check against the authoritative backend.
3. **One staging test (`Pass^1`) hides reliability regressions.** An agent that succeeds 70% of the time passes a single manual check most of the time, yet fails a `Pass^3` release gate (`0.7^3 = 34%`) before you ship a prompt edit or model upgrade.

## Documentation & technical guides

If you are hardening production agents across n8n, LangGraph, or custom HTTP/SSE stacks, we documented the setup patterns and wrote up the failure modes behind these four cases:

- **VouchPing Documentation:** [Quickstart](https://vouchping.com/docs/quickstart) · [Safe Synthetic Testing](https://vouchping.com/docs/safe-synthetic-testing) · [Backend Verify Steps](https://vouchping.com/docs/backend-verify-steps) · [Full Docs](https://vouchping.com/docs)
- [Catching Silent HTTP 200 Failures in n8n AI Agents](https://vouchping.com/guides/n8n-silent-http-200-failures)
- [How to Verify AI Agent Tool Calls in Production Without an SDK](https://vouchping.com/guides/verify-ai-agent-tool-calls-without-sdk)
- [Using Pass^k CI Release Gates Before Shipping AI Agent Changes](https://vouchping.com/guides/pass-k-ci-release-gates-for-ai-agents)
- [How AI Automation Agencies Prove Agent Reliability Without Exposing Token Margins](https://vouchping.com/guides/ai-agent-sla-portals-for-agencies)

Comparing approaches: [VouchPing vs Langfuse](https://vouchping.com/compare/vouchping-vs-langfuse) · [VouchPing vs Checkly](https://vouchping.com/compare/vouchping-vs-checkly) · [VouchPing vs Promptfoo](https://vouchping.com/compare/vouchping-vs-promptfoo) · [VouchPing vs Better Stack](https://vouchping.com/compare/vouchping-vs-better-stack)

## Automated 24/7 monitoring

Wiring your own cron scheduler, sandbox headers, read-only `GET` state assertions, 45-second anti-noise confirmation retries, `Pass^3` CI release gates, and client-safe status pages across multiple production agents gets old fast.

That is what we built **[VouchPing](https://vouchping.com)** for: zero-SDK behavioral SLA monitoring for live AI agents.

## License

MIT
