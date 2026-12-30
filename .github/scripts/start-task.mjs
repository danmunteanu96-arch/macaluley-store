import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseStartTasks } from './project-status.mjs';

export function taskBranch(number, title) {
  const slug = title.replace(/^\[[^\]]+\]\s*/, '').normalize('NFD')
    .replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 70).replace(/-$/, '');
  return 'feat/' + [].concat(number).join('+') + '-' + (slug || 'task');
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const isTask = issue => issue.state === 'open' && !issue.pull_request && /^\[\d+\.\d+\]/.test(issue.title);

function repoToken(repo) {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  try {
    const output = execFileSync('git', ['credential', 'fill'], {
      encoding: 'utf8',
      input: 'protocol=https\nhost=github.com\npath=' + repo + '.git\n\n',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 15_000,
    });
    const token = output.match(/^password=(.+)$/m)?.[1]?.trim();
    if (token) return token;
  } catch {
    // Never print credential-helper output.
  }
  throw new Error('Configure Git credentials or GH_TOKEN with Actions write access.');
}

function github(repo) {
  const token = repoToken(repo);
  return async (path, payload) => {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      method: payload ? 'POST' : 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2026-03-10',
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(path + ' failed (HTTP ' + response.status + ')');
    return response.status === 204 ? null : response.json();
  };
}

async function selectTasks(request, log) {
  const tasks = (await request('/issues?state=open&per_page=100')).filter(isTask);
  if (!tasks.length) throw new Error('No open tasks found.');
  tasks.forEach(issue => log('#' + issue.number + ' ' + issue.title));
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const choice = await input.question('Issue number(s), separated by commas: ').finally(() => input.close());
  return parseStartTasks(choice);
}

async function confirmStart(request, path, link) {
  const deadline = Date.now() + 360_000;
  while (Date.now() < deadline) {
    const run = await request(path);
    if (run.status === 'completed') {
      const { jobs } = await request(path + '/jobs');
      if (run.conclusion === 'success' &&
          jobs.some(job => job.name === 'Move assigned tasks to In Progress' && job.conclusion === 'success')) return;
      throw new Error('In Progress not confirmed. Inspect ' + link);
    }
    await wait(3000);
  }
  throw new Error('Timed out waiting for In Progress; run may still complete. Inspect ' + link);
}

export async function start(args, { git: runGit = git, request, log = console.log } = {}) {
  if (args.length > 1) throw new Error('Usage: npm run task:start -- 24 or npm run task:start -- 13,14');
  let numbers = args.length ? parseStartTasks(args[0]) : null;
  if (runGit('status', '--porcelain')) throw new Error('Save or commit local changes before starting another task.');
  const origin = runGit('remote', 'get-url', 'origin');
  const match = origin.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+)$/);
  if (!match) throw new Error('The origin remote must be a GitHub repository.');
  const repo = match[1].replace(/\.git$/, '');
  request ??= github(repo);
  numbers ??= await selectTasks(request, log);
  numbers.sort((a, b) => a - b);
  const tasks = await Promise.all(numbers.map(number => request('/issues/' + number)));
  if (tasks.some((issue, index) => !isTask(issue) || issue.number !== numbers[index])) {
    throw new Error('All issue numbers must identify open tasks in this repo.');
  }
  const branch = taskBranch(numbers, tasks[0].title);
  if (runGit('branch', '--list', branch)) throw new Error('Branch already exists: ' + branch);
  runGit('fetch', 'origin', 'main');
  const base = runGit('rev-parse', 'FETCH_HEAD');
  const dispatch = await request('/actions/workflows/ci.yml/dispatches', {
    ref: 'main',
    inputs: { tasks: numbers.join(',') },
  });
  const runId = dispatch?.workflow_run_id;
  if (!Number.isSafeInteger(runId) || runId <= 0) {
    throw new Error('GitHub returned no workflow run ID; cannot confirm the transition.');
  }
  const link = 'https://github.com/' + repo + '/actions/runs/' + runId;
  log('Waiting for ' + link);
  await confirmStart(request, '/actions/runs/' + runId, link);
  runGit('switch', '--no-track', '-c', branch, base);
  log('In Progress: #' + numbers.join(' + #') + ' — ' + branch);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  start(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
