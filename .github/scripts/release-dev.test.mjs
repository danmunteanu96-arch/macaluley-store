import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRelease, checkCandidate } from "./release-dev.mjs";

const sha = "a".repeat(40);
test("requires an explicit full SHA, story and version, and defaults to preview", () => {
  assert.deepEqual(parseRelease(["--story", "S1", "--version", "0.1.0", "--sha", sha]), {
    story: "S1", version: "0.1.0", sha, branch: "release/aws-dev/s1-v0.1.0", execute: false,
  });
  assert.throws(() => parseRelease(["--story", "S1", "--sha", "main", "--version", "0.1.0"]), /SHA/);
});

test("only a green main push for the exact commit is eligible", async () => {
  const green = { workflow_runs: [{ head_sha: sha, event: "push", head_branch: "main", status: "completed", conclusion: "success" }] };
  await checkCandidate(async () => green, sha);
  await assert.rejects(checkCandidate(async () => ({ workflow_runs: [{ ...green.workflow_runs[0], conclusion: "failure" }] }), sha), /green CI/);
  await assert.rejects(checkCandidate(async () => ({ workflow_runs: [{ ...green.workflow_runs[0], head_sha: "b".repeat(40) }] }), sha), /green CI/);
});
