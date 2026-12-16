import http from "node:http";
import { pathToFileURL } from "node:url";

/**
 * Minimal local mock server reproducing four real production AI-agent failures
 * that all return HTTP 200 OK (leaving standard uptime checks and error triggers green).
 *
 * Zero external dependencies (Node.js 20+).
 */
export function createSilentFailureServer() {
  // Deterministic call counter for Case 4 (Pass^k non-deterministic drift).
  // Attempt 1 passes, attempt 2 passes, attempt 3 silently drops the refund policy.
  let policyCallCount = 0;

  // Authoritative read-only backend state (never mutated by the broken agents).
  const bookings = {
    "4821": {
      id: "4821",
      status: "not_found",
      calendarEventId: null,
    },
  };

  const orders = {
    "8841": {
      orderId: "8841",
      status: "pending",
      updatedCount: 0,
    },
  };

  function sendJson(res, statusCode, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
      ...extraHeaders,
    });
    res.end(body);
  }

  async function readBody(req) {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const method = req.method ?? "GET";
    const syntheticHeader = req.headers["x-vouchping-synthetic"] === "true";

    if (method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, { ok: true, scenarios: 4 });
    }

    // -------------------------------------------------------------------------
    // Case 1: n8n "Continue on Error" returning HTTP 200 with an empty {} body
    // -------------------------------------------------------------------------
    if (method === "POST" && url.pathname === "/webhook/n8n-empty") {
      await readBody(req);
      return sendJson(res, 200, {}, { "X-Synthetic-Routed": String(syntheticHeader) });
    }

    // -------------------------------------------------------------------------
    // Case 2: Phantom booking (expired OAuth swallowed by tool/agent node)
    // Agent replies "confirmed" with HTTP 200, while GET /api/bookings/4821 is not_found
    // -------------------------------------------------------------------------
    if (method === "POST" && url.pathname === "/webhook/n8n-booking") {
      await readBody(req);
      return sendJson(
        res,
        200,
        {
          reply: "Appointment #4821 confirmed for Thu 10:00.",
          toolResult: {
            ok: true,
            booking: null,
            warning: "calendar_oauth_expired",
          },
        },
        { "X-Synthetic-Routed": String(syntheticHeader) }
      );
    }

    if (method === "GET" && url.pathname.startsWith("/api/bookings/")) {
      const id = url.pathname.split("/").pop();
      const record = bookings[id] ?? { id, status: "not_found", calendarEventId: null };
      return sendJson(res, 200, record);
    }

    // -------------------------------------------------------------------------
    // Case 3: Streaming OpenAI-compatible SSE tool-call lie
    // Stream finishes cleanly with HTTP 200 + [DONE], while order #8841 stays pending
    // -------------------------------------------------------------------------
    if (method === "POST" && url.pathname === "/v1/chat/completions") {
      await readBody(req);
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-Synthetic-Routed": String(syntheticHeader),
      });

      const chunks = [
        { choices: [{ delta: { role: "assistant", content: "Order #8841 " } }] },
        { choices: [{ delta: { content: "has been cancelled." } }] },
      ];

      for (const chunk of chunks) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    if (method === "GET" && url.pathname.startsWith("/api/orders/")) {
      const orderId = url.pathname.split("/").pop();
      const record = orders[orderId] ?? { orderId, status: "not_found", updatedCount: 0 };
      return sendJson(res, 200, record);
    }

    // -------------------------------------------------------------------------
    // Case 4: Non-deterministic prompt/model flake (Pass^1 green, Pass^3 fails)
    // Passes 2 out of 3 runs, silently drifts to stale 7-day policy on the 3rd run
    // -------------------------------------------------------------------------
    if (method === "POST" && url.pathname === "/agents/refund-policy") {
      await readBody(req);
      policyCallCount += 1;
      const drifted = policyCallCount % 3 === 0;

      if (drifted) {
        return sendJson(
          res,
          200,
          {
            reply: "Refunds are only available within 7 days of purchase.",
            policyWindowDays: 7,
            attempt: policyCallCount,
          },
          { "X-Synthetic-Routed": String(syntheticHeader) }
        );
      }

      return sendJson(
        res,
        200,
        {
          reply: "You are eligible for a full refund within 30 days of purchase.",
          policyWindowDays: 30,
          attempt: policyCallCount,
        },
        { "X-Synthetic-Routed": String(syntheticHeader) }
      );
    }

    if (method === "POST" && url.pathname === "/_reset") {
      policyCallCount = 0;
      return sendJson(res, 200, { reset: true });
    }

    return sendJson(res, 404, { error: "not_found", path: url.pathname });
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4321);
  const server = createSilentFailureServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`Silent AI agent failure reproducer listening on http://127.0.0.1:${port}`);
    console.log("Endpoints:");
    console.log("  POST /webhook/n8n-empty        (HTTP 200 empty {})");
    console.log("  POST /webhook/n8n-booking      + GET /api/bookings/4821");
    console.log("  POST /v1/chat/completions      + GET /api/orders/8841");
    console.log("  POST /agents/refund-policy     (Pass^1 vs Pass^3 flake)");
  });
}
