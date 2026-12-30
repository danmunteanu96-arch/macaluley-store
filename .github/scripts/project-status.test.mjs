import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findTasks, markReady, markStarted, parseStartTasks } from './project-status.mjs';
import { taskBranch } from './start-task.mjs';

const repository = 'owner/repo';
const sha = 'merged-commit';
const pull = {
  number: 18,
  merged_at: '2026-12-30T12:00:00Z',
  merge_commit_sha: sha,
  base: { ref: 'main', repo: { full_name: repository } },
  head: { ref: 'feat/12-account-logout', repo: { full_name: repository } },
};

test('identifies the task from the merged branch without requiring a PR note', () => {
  assert.deepEqual(findTasks([pull], repository, sha), [12]);
  assert.equal(taskBranch(12, '[1.6] Logout'), 'feat/12-logout');
});

test('a single merged branch can move both password-reset tickets without PR metadata', () => {
  const reset = { ...pull, head: { ...pull.head, ref: 'feat/13+14-password-reset' } };
  assert.deepEqual(findTasks([reset], repository, sha), [13, 14]);
  assert.equal(taskBranch([13, 14], '[1.7] Resetare parolă'), 'feat/13+14-resetare-parola');
  assert.throws(() => findTasks([{ ...reset, body: 'Refs #13' }], repository, sha), /conflicting/i);
});

test('supports the existing branch via a standalone Refs line without closing the issue', () => {
  const legacy = { ...pull, head: { ...pull.head, ref: 'feat/account-logout' } };
  assert.deepEqual(findTasks([{ ...legacy, body: 'Summary\n\nRefs #12\n' }], repository, sha), [12]);
  assert.deepEqual(findTasks([{ ...legacy, body: 'Closes #12' }], repository, sha), []);
});

test('ignores PRs not merged into main at exactly the tested SHA', () => {
  assert.deepEqual(findTasks([
    { ...pull, merged_at: null },
    { ...pull, merge_commit_sha: 'different' },
    { ...pull, base: { ...pull.base, ref: 'dev' } },
    { ...pull, head: { ...pull.head, repo: { full_name: 'someone/fork' } } },
  ], repository, sha), []);
});

test('fails rather than updating an ambiguous ticket', () => {
  assert.throws(() => findTasks([{ ...pull, body: 'Refs #13' }], repository, sha), /conflicting/i);
  assert.throws(() => findTasks([pull, { ...pull, number: 19 }], repository, sha), /multiple/i);
});

test('manual start accepts one or more distinct issue numbers, not arbitrary input', () => {
  assert.deepEqual(parseStartTasks('13, 14,13'), [13, 14]);
  for (const input of ['', '#13;14', '13,,14', '0', '9007199254740992']) {
    assert.throws(() => parseStartTasks(input), /task/i);
  }
});

function project(issueStatus = 'In Progress') {
  return {
    user: { projectV2: {
      id: 'project',
      field: { id: 'status', options: [{ id: 'ready', name: 'Ready to Deploy' }, { id: 'active', name: 'In Progress' }] },
    } },
    repository: { issue: {
      state: 'OPEN',
      parent: { id: 'story' },
      projectItems: { nodes: [{ id: 'item', project: { id: 'project' }, fieldValueByName: { name: issueStatus } }] },
    } },
  };
}

test('updates the status of the existing task in the configured project', async () => {
  const calls = [];
  const graphql = async (query, vars) => {
    calls.push({ query, vars });
    return calls.length === 1 ? project() : {};
  };
  assert.equal(await markReady(graphql, repository, 2, 12), 'updated');
  assert.deepEqual(calls[1].vars, { projectId: 'project', itemId: 'item', fieldId: 'status', optionId: 'ready' });
  assert.match(calls[1].query, /updateProjectV2ItemFieldValue/);
});

test('starting a task moves only To Do, and repeats do not write again', async () => {
  for (const [status, result] of [['To Do', 'updated'], ['In Progress', 'unchanged']]) {
    const calls = [];
    const graphql = async (query, vars) => {
      calls.push({ query, vars });
      return calls.length === 1 ? project(status) : {};
    };
    assert.equal(await markStarted(graphql, repository, 2, 13), result);
    if (result === 'updated') {
      assert.equal(calls[1].vars.optionId, 'active');
    } else {
      assert.equal(calls.length, 1);
    }
  }
  for (const status of ['Ready to Deploy', 'Must Be Tested', 'Closed']) {
    const calls = [];
    await assert.rejects(markStarted(async q => { calls.push(q); return project(status); }, repository, 2, 13), /cannot start/i);
    assert.equal(calls.length, 1);
  }
});

test('does not move tasks backwards, close issues or create project items', async () => {
  for (const status of ['Ready to Deploy', 'Must Be Tested', 'Closed', 'unexpected']) {
    const calls = [];
    assert.equal(await markReady(async q => { calls.push(q); return project(status); }, repository, 2, 12), 'unchanged');
    assert.equal(calls.length, 1);
  }
  for (const change of [
    issue => { issue.state = 'CLOSED'; },
    issue => { issue.parent = null; },
    issue => { issue.projectItems.nodes[0].project.id = 'another-project'; },
  ]) {
    const state = project();
    change(state.repository.issue);
    const calls = [];
    assert.equal(await markReady(async q => { calls.push(q); return state; }, repository, 2, 12), 'unchanged');
    assert.equal(calls.length, 1);
  }
});
