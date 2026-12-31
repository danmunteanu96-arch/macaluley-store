import { createInterface } from "node:readline/promises";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { fetchMain, git, github, githubRepo } from "./github.mjs";
import { parseStartTasks } from "./project-status.mjs";

export function taskBranch(number, title) {
  const slug = title
    .replace(/^\[[^\]]+\]\s*/, "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70)
    .replace(/-$/, "");
  return "feat/" + [].concat(number).join("+") + "-" + (slug || "task");
}

const isTask = (issue) => issue.state === "open" && !issue.pull_request && /^\[\d+\.\d+\]/.test(issue.title);

async function selectTasks(request, log) {
  const tasks = (await request("/issues?state=open&per_page=100")).filter(isTask);
  if (!tasks.length) throw new Error("No open tasks found.");
  tasks.forEach((issue) => log("#" + issue.number + " " + issue.title));
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const choice = await input.question("Issue number(s), separated by commas: ").finally(() => input.close());
  return parseStartTasks(choice);
}

async function confirmStart(request, path, link) {
  const deadline = Date.now() + 360_000;
  while (Date.now() < deadline) {
    const run = await request(path);
    if (run.status === "completed") {
      const { jobs } = await request(path + "/jobs");
      if (
        run.conclusion === "success" &&
        jobs.some((job) => job.name === "Move assigned tasks to In Progress" && job.conclusion === "success")
      )
        return;
      throw new Error("In Progress not confirmed. Inspect " + link);
    }
    await wait(3000);
  }
  throw new Error("Timed out waiting for In Progress; run may still complete. Inspect " + link);
}

export async function start(args, { git: runGit = git, request, log = console.log } = {}) {
  if (args.length > 1) throw new Error("Usage: npm run task:start -- 24 or npm run task:start -- 13,14");
  let numbers = args.length ? parseStartTasks(args[0]) : null;
  if (runGit("status", "--porcelain")) throw new Error("Save or commit local changes before starting another task.");
  const repo = githubRepo(runGit("remote", "get-url", "origin"));
  request ??= github(repo);
  numbers ??= await selectTasks(request, log);
  numbers.sort((a, b) => a - b);
  const tasks = await Promise.all(numbers.map((number) => request("/issues/" + number)));
  if (tasks.some((issue, index) => !isTask(issue) || issue.number !== numbers[index])) {
    throw new Error("All issue numbers must identify open tasks in this repo.");
  }
  const branch = taskBranch(numbers, tasks[0].title);
  if (runGit("branch", "--list", branch)) throw new Error("Branch already exists: " + branch);
  const base = fetchMain(runGit);
  const dispatch = await request("/actions/workflows/ci.yml/dispatches", {
    ref: "main",
    inputs: { tasks: numbers.join(",") },
  });
  const runId = dispatch?.workflow_run_id;
  if (!Number.isSafeInteger(runId) || runId <= 0) {
    throw new Error("GitHub returned no workflow run ID; cannot confirm the transition.");
  }
  const link = "https://github.com/" + repo + "/actions/runs/" + runId;
  log("Waiting for " + link);
  await confirmStart(request, "/actions/runs/" + runId, link);
  runGit("switch", "--no-track", "-c", branch, base);
  log("In Progress: #" + numbers.join(" + #") + " — " + branch);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  start(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
