import test from "node:test";
import assert from "node:assert/strict";
import { createSilentFailureServer } from "../src/server.mjs";
import { runDemo } from "../src/demo.mjs";

test("all 4 scenarios return HTTP 200 OK while failing real verification", async () => {
  const server = createSilentFailureServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const results = await runDemo(baseUrl);
    assert.equal(results.length, 4);

    for (const r of results) {
      assert.equal(r.httpStatus, 200, `${r.name} should return HTTP 200`);
      assert.equal(r.passed, false, `${r.name} should fail real backend / Pass^3 verification`);
    }
  } finally {
    server.close();
  }
});

test("endpoints echo synthetic header routing flag cleanly", async () => {
  const server = createSilentFailureServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/webhook/n8n-booking`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-VouchPing-Synthetic": "true",
      },
      body: JSON.stringify({ chatInput: "Book #4821" }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-synthetic-routed"), "true");
  } finally {
    server.close();
  }
});
