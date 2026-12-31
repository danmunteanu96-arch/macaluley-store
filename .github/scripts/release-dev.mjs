import { pathToFileURL } from "node:url";
import { fetchMain, git, github, githubRepo } from "./github.mjs";

export function parseRelease(args) {
  const values = {};
  let execute = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--execute" && !execute) {
      execute = true;
      continue;
    }
    const key = flag.slice(2);
    if (!/^(--story|--version|--sha)$/.test(flag) || key in values) throw new Error("Invalid release arguments");
    values[key] = args[++i];
  }
  const { story, version, sha } = values;
  if (!/^S(?:0|[1-9]\d?)$/.test(story ?? "")) throw new Error("Specify a story such as S1");
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? ""))
    throw new Error("Specify a release version such as 0.1.0");
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("Specify the full commit SHA");
  return { story, version, sha, branch: "release/aws-dev/" + story.toLowerCase() + "-v" + version, execute };
}

export async function checkCandidate(request, sha) {
  const { workflow_runs: runs } = await request(
    "/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=" + sha,
  );
  const latest = runs.find((run) => run.head_sha === sha && run.event === "push" && run.head_branch === "main");
  if (latest?.status !== "completed" || latest.conclusion !== "success") {
    throw new Error("The exact SHA must have green CI from a push to main");
  }
}

async function run(args) {
  const gate = args[0] === "--verify-dispatch";
  const release = parseRelease(gate ? args.slice(1) : args);
  const { story, version, sha, branch, execute } = release;
  const repo = githubRepo(git("remote", "get-url", "origin"));
  const request = github(repo);
  const main = gate ? process.env.GITHUB_SHA : fetchMain();
  if (gate && (process.env.GITHUB_REF !== "refs/heads/main" || !/^[0-9a-f]{40}$/.test(main ?? ""))) {
    throw new Error("Run the release workflow from main");
  }
  git("merge-base", "--is-ancestor", sha, main);
  await checkCandidate(request, sha);
  const refs = await request("/git/matching-refs/heads/" + branch);
  const existing = refs.find((ref) => ref.ref === "refs/heads/" + branch);
  if ((existing && existing.object.sha !== sha) || (gate && !existing))
    throw new Error("Release branch does not match the candidate SHA");
  if (gate) return;

  console.log(story + " " + version + " | " + sha + " | AWS dev / store-dev | " + branch);
  console.log(git("log", "--oneline", sha));
  if (!execute) {
    console.log("Preview only. Add --execute after approval to create the release branch and dispatch deployment.");
    return;
  }
  if (!existing) await request("/git/refs", { ref: "refs/heads/" + branch, sha });
  const result = await request("/actions/workflows/deploy-aws-dev.yml/dispatches", {
    ref: "main",
    inputs: { story, version, sha },
  });
  if (!result?.workflow_run_id) throw new Error("No workflow run ID returned; check Actions before retrying");
  console.log("Deploy run: https://github.com/" + repo + "/actions/runs/" + result.workflow_run_id);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
