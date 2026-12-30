import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";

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

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

async function start() {
  if (git("status", "--porcelain")) throw new Error("Save or commit local changes before starting another task.");
  const origin = git("remote", "get-url", "origin");
  const match = origin.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+)$/);
  if (!match) throw new Error("The origin remote must be a GitHub repository.");
  const repo = match[1].replace(/\.git$/, "");
  const headers = { Accept: "application/vnd.github+json" };
  if (process.env.GH_TOKEN) headers.Authorization = "Bearer " + process.env.GH_TOKEN;
  const response = await fetch("https://api.github.com/repos/" + repo + "/issues?state=open&per_page=100", {
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Cannot list issues (HTTP " + response.status + ").");
  const tasks = (await response.json()).filter((issue) => !issue.pull_request && /^\[\d+\.\d+\]/.test(issue.title));
  if (!tasks.length) throw new Error("No open tasks found.");
  tasks.forEach((issue, index) => console.log(index + 1 + ". #" + issue.number + " " + issue.title));
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const choice = await input
    .question("Choose a task, or comma-separated tasks for one PR: ")
    .finally(() => input.close());
  const picks = [...new Set(choice.split(",").map((value) => value.trim()))];
  const selected = picks.map((value) => (/^[1-9]\d*$/.test(value) ? tasks[Number(value) - 1] : undefined));
  if (selected.some((task) => !task)) throw new Error("Invalid task selection.");
  const numbers = selected.map((task) => task.number).sort((a, b) => a - b);
  const branch = taskBranch(numbers, selected[0].title);
  git("fetch", "origin", "main");
  git("switch", "--no-track", "-c", branch, "FETCH_HEAD");
  console.log("Started #" + numbers.join(" + #") + " on " + branch);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  start().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
