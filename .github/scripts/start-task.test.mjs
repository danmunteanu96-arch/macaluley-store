import test from "node:test";
import assert from "node:assert/strict";
import { start } from "./start-task.mjs";

function fixture({ conclusion = "success", dirty = false, runId = 456 } = {}) {
  const calls = [];
  const git = (...args) => {
    calls.push(["git", ...args]);
    if (args[0] === "status") return dirty ? " M package.json" : "";
    if (args[0] === "remote") return "https://github.com/owner/repo.git";
    if (args[0] === "rev-parse") return "base-commit";
    return "";
  };
  const request = async (path, payload) => {
    calls.push(["api", path, payload]);
    if (path.endsWith("/issues/24")) return { number: 24, state: "open", title: "[2.1] Upload" };
    if (path.endsWith("/issues/25")) return { number: 25, state: "open", title: "[2.2] Confirm" };
    if (path.endsWith("/dispatches")) return { workflow_run_id: runId };
    if (path.endsWith("/runs/456")) return { status: "completed", conclusion: "success" };
    if (path.endsWith("/runs/456/jobs")) {
      return { jobs: [{ name: "Move assigned tasks to In Progress", conclusion }] };
    }
    assert.fail("Unexpected API path: " + path);
  };
  return { calls, git, request, log() {} };
}

test("starts exactly the requested issues before creating a branch from fetched main", async () => {
  const f = fixture();
  await start(["25,24"], f);
  const dispatch = f.calls.find(call => call[1].endsWith("/dispatches"));
  assert.deepEqual(dispatch[2], { ref: "main", inputs: { tasks: "24,25" } });
  assert.ok(f.calls.some(call => call[1].endsWith("/runs/456/jobs")));
  assert.deepEqual(f.calls.at(-1), ["git", "switch", "--no-track", "-c", "feat/24+25-upload", "base-commit"]);
});

test("failed or unconfirmed transition never creates a branch", async () => {
  for (const settings of [{ conclusion: "failure" }, { runId: undefined, conclusion: "skipped" }, { runId: null }]) {
    const f = fixture(settings);
    await assert.rejects(start(["24"], f), /not confirmed|run ID/);
    assert.ok(!f.calls.some(call => call[1] === "switch"));
  }
});

test("invalid ID or dirty checkout stops before dispatch", async () => {
  for (const [args, dirty] of [[["24+25"], false], [["24"], true]]) {
    const f = fixture({ dirty });
    await assert.rejects(start(args, f));
    assert.ok(!f.calls.some(call => call[1].endsWith("/dispatches")));
  }
});
