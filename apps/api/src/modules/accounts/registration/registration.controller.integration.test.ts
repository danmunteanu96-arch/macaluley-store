import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createApp } from "../../../app";
import { AccountAlreadyExists } from "./registration.errors";

const input = { name: "  Ana Test  ", email: "ANA@example.com", password: "Safe-Test123!" };
const accepted = { status: "accepted" };

test("Nest HTTP route enforces the allowlist and gives a neutral response", async ({ onTestFinished }) => {
  let calls = 0;
  const app = await createApp(
    {
      async signUp() {
        calls++;
        if (calls === 2) throw new AccountAlreadyExists();
        if (calls === 3) throw new Error("private upstream detail");
      },
    },
    { confirm: vi.fn(), resend: vi.fn() },
  );
  onTestFinished(() => app.close());
  await app.listen(0, "127.0.0.1");
  const url = (await app.getUrl()) + "/v1/accounts";
  const post = (body: unknown) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  for (const body of [
    { ...input, password: "weak" },
    { ...input, role: "admin" },
    { ...input, email: "invalid" },
    { ...input, name: "   " },
    [],
    null,
  ]) {
    const res = await post(body);
    assert.equal(res.status, 400);
    assert.match(res.headers.get("content-type") ?? "", /^application\/problem\+json\b/);
    const problem = await res.json();
    assert.equal(problem.code, "INVALID_REQUEST");
    assert.ok(problem.requestId);
    assert.deepEqual(Object.keys(problem).sort(), ["code", "requestId", "status", "title"]);
  }
  assert.equal(calls, 0);
  for (const body of [input, { ...input, email: "ana@example.com" }]) {
    const res = await post(body);
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), accepted);
  }
  const failure = await post(input);
  assert.equal(failure.status, 500);
  assert.equal((await failure.json()).code, "INTERNAL_ERROR");
});
