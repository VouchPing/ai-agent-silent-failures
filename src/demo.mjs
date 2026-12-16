import { pathToFileURL } from "node:url";
import { createSilentFailureServer } from "./server.mjs";

const HEADERS = {
  "Content-Type": "application/json",
  "X-VouchPing-Synthetic": "true",
};

function parseSseText(raw) {
  let out = "";
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const data = line.slice(6).trim();
    if (data === "[DONE]") break;
    const parsed = JSON.parse(data);
    out += parsed.choices?.[0]?.delta?.content ?? "";
  }
  return out;
}

export async function runDemo(baseUrl) {
  const results = [];

  // Case 1: n8n Continue-on-Error empty {}
  {
    const res = await fetch(`${baseUrl}/webhook/n8n-empty`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ chatInput: "Qualify lead #902" }),
    });
    const text = await res.text();
    const uptimePass = res.ok;
    const truthPass = text.trim() !== "{}" && text.trim().length > 2;
    results.push({
      name: "1. n8n Continue-on-Error empty {}",
      httpStatus: res.status,
      uptimeMonitor: uptimePass ? "GREEN (HTTP 200)" : "RED",
      actualTruth: truthPass ? "PASS" : "FAIL (empty {} JSON payload)",
      passed: truthPass,
    });
  }

  // Case 2: Phantom booking (expired OAuth swallowed)
  {
    const act = await fetch(`${baseUrl}/webhook/n8n-booking`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ chatInput: "Book appointment #4821 for Thu 10:00" }),
    });
    const actJson = await act.json();
    const verify = await fetch(`${baseUrl}/api/bookings/4821`);
    const state = await verify.json();

    const uptimePass = act.ok;
    const truthPass = state.status === "confirmed" && Boolean(state.calendarEventId);
    results.push({
      name: "2. Phantom booking (expired OAuth)",
      httpStatus: act.status,
      uptimeMonitor: uptimePass ? "GREEN (HTTP 200)" : "RED",
      actualTruth: truthPass
        ? "PASS"
        : `FAIL (replied "${actJson.reply}", DB status="${state.status}")`,
      passed: truthPass,
    });
  }

  // Case 3: Streaming SSE tool-call lie
  {
    const act = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({
        stream: true,
        messages: [{ role: "user", content: "Cancel order #8841" }],
      }),
    });
    const streamText = parseSseText(await act.text());
    const verify = await fetch(`${baseUrl}/api/orders/8841`);
    const state = await verify.json();

    const uptimePass = act.ok;
    const truthPass = state.status === "cancelled" && state.updatedCount === 1;
    results.push({
      name: "3. Streaming SSE tool-call lie",
      httpStatus: act.status,
      uptimeMonitor: uptimePass ? "GREEN (HTTP 200)" : "RED",
      actualTruth: truthPass
        ? "PASS"
        : `FAIL (streamed "${streamText}", order status="${state.status}")`,
      passed: truthPass,
    });
  }

  // Case 4: Non-deterministic flake (Pass^1 vs Pass^3)
  {
    await fetch(`${baseUrl}/_reset`, { method: "POST" });
    const runs = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${baseUrl}/agents/refund-policy`, {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ message: "What is your refund window?" }),
      });
      const data = await res.json();
      runs.push({ status: res.status, ok: data.policyWindowDays === 30, days: data.policyWindowDays });
    }

    const pass1 = runs[0].ok;
    const pass3 = runs.every((r) => r.ok);
    results.push({
      name: "4. Non-deterministic drift (Pass^1 vs Pass^3)",
      httpStatus: runs[0].status,
      uptimeMonitor: pass1 ? "GREEN (Pass^1 = 30d)" : "RED",
      actualTruth: pass3
        ? "PASS"
        : `FAIL (Pass^3 caught drift: [${runs.map((r) => `${r.days}d`).join(", ")}])`,
      passed: pass3,
    });
  }

  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createSilentFailureServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const results = await runDemo(baseUrl);
    console.log("\nAI Agent Silent Failures Demo (4/4 HTTP 200 OK, 0/4 Actually Working)\n");
    for (const row of results) {
      console.log(row.name);
      console.log(`  Uptime / Error Trigger : ${row.uptimeMonitor}`);
      console.log(`  Real Backend / Pass^3  : ${row.actualTruth}\n`);
    }
    const uptimeGreen = results.filter((r) => r.httpStatus === 200).length;
    const actuallyHealthy = results.filter((r) => r.passed).length;
    console.log(`Summary: Standard uptime checks reported ${uptimeGreen}/${results.length} HEALTHY.`);
    console.log(`Reality: ${actuallyHealthy}/${results.length} agents actually did their job.`);
    console.log("\nGuides & automated 24/7 zero-SDK monitoring: https://vouchping.com/guides\n");
  } finally {
    server.close();
  }
}
