import { execFileSync } from "node:child_process";

export const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

export function githubRepo(origin) {
  const repo = origin.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+)$/)?.[1]?.replace(/\.git$/, "");
  if (!repo) throw new Error("Origin must point to GitHub");
  return repo;
}

export function fetchMain(runGit = git) {
  runGit("fetch", "origin", "main");
  return runGit("rev-parse", "FETCH_HEAD");
}

function repoToken(repo) {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  try {
    const output = execFileSync("git", ["credential", "fill"], {
      encoding: "utf8",
      input: "protocol=https\nhost=github.com\npath=" + repo + ".git\n\n",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "Never" },
      stdio: ["pipe", "pipe", "ignore"],
      timeout: 15_000,
    });
    const token = output.match(/^password=(.+)$/m)?.[1]?.trim();
    if (token) return token;
  } catch {}
  throw new Error("Configure Git credentials or GH_TOKEN with Actions write access.");
}

export function github(repo) {
  const token = repoToken(repo);
  return async (path, payload) => {
    const response = await fetch("https://api.github.com/repos/" + repo + path, {
      method: payload ? "POST" : "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2026-03-10",
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(path + " failed (HTTP " + response.status + ")");
    return response.status === 204 ? null : response.json();
  };
}
