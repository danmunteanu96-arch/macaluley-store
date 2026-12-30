import { pathToFileURL } from 'node:url';

export function findTasks(pulls, repository, sha) {
  const merged = pulls.filter(pr =>
    pr.merged_at && pr.merge_commit_sha === sha && pr.base.ref === 'main' &&
    pr.base.repo.full_name === repository && pr.head.repo?.full_name === repository
  );
  if (merged.length > 1) throw new Error('Multiple merged PRs match this commit');
  if (!merged.length) return [];

  const { head, body } = merged[0];
  const branch = head.ref.match(/^[a-z]+\/([1-9]\d*(?:\+[1-9]\d*)*)-[a-z0-9][a-z0-9-]*$/)?.[1];
  const refs = [...(body ?? '').matchAll(/^Refs #([1-9]\d*)[ \t]*\r?$/gim)].map(m => m[1]);
  const ids = values => [...new Set(values.map(Number))].sort((a, b) => a - b);
  const branches = ids(branch?.split('+') ?? []);
  const references = ids(refs);
  if ((branches.length && references.length && branches.join() !== references.join()) ||
      (!branches.length && references.length > 1)) throw new Error('Conflicting PR task references');
  const numbers = branches.length ? branches : references;
  if (!numbers.every(Number.isSafeInteger)) throw new Error('Invalid PR task number');
  return numbers;
}

export async function markReady(graphql, repository, projectNumber, issueNumber) {
  const [owner, repo] = repository.split('/');
  const result = await graphql(
    'query($owner:String!,$repo:String!,$project:Int!,$issue:Int!) {' +
    ' user(login:$owner) { projectV2(number:$project) { id field(name:"Status") {' +
    ' ... on ProjectV2SingleSelectField { id options { id name } } } } }' +
    ' repository(owner:$owner,name:$repo) { issue(number:$issue) {' +
    ' state parent { id } projectItems(first:50) { nodes { id project { id }' +
    ' fieldValueByName(name:"Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } } } } }',
    { owner, repo, project: projectNumber, issue: issueNumber }
  );
  const project = result.user?.projectV2;
  const status = project?.field;
  const ready = status?.options?.find(option => option.name === 'Ready to Deploy');
  if (!ready) throw new Error('Project Status option Ready to Deploy was not found');

  const issue = result.repository?.issue;
  const item = issue?.projectItems.nodes.find(node => node?.project.id === project.id);
  if (issue?.state !== 'OPEN' || !issue.parent || !item ||
      !['To Do', 'In Progress'].includes(item.fieldValueByName?.name)) return 'unchanged';

  await graphql(
    'mutation($projectId:ID!,$itemId:ID!,$fieldId:ID!,$optionId:String!) {' +
    ' updateProjectV2ItemFieldValue(input:{projectId:$projectId,itemId:$itemId,fieldId:$fieldId,' +
    ' value:{singleSelectOptionId:$optionId}}) { projectV2Item { id } } }',
    { projectId: project.id, itemId: item.id, fieldId: status.id, optionId: ready.id }
  );
  return 'updated';
}

async function github(url, token, payload) {
  const response = await fetch(url, {
    method: payload ? 'POST' : 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error('GitHub API request failed (HTTP ' + response.status + ')');
  const result = await response.json();
  if (result.errors?.length) throw new Error(result.errors.map(err => err.message).join('; '));
  return payload ? result.data : result;
}

async function run() {
  const { GITHUB_REPOSITORY: repository, GITHUB_SHA: sha, GITHUB_TOKEN,
    PROJECTS_TOKEN, PROJECT_NUMBER, GITHUB_EVENT_NAME, GITHUB_REF } = process.env;
  if (GITHUB_EVENT_NAME !== 'push' || GITHUB_REF !== 'refs/heads/main') return;
  const pulls = await github(
    'https://api.github.com/repos/' + repository + '/commits/' + sha + '/pulls?per_page=100',
    GITHUB_TOKEN
  );
  const issues = findTasks(pulls, repository, sha);
  if (!issues.length) {
    console.log('No matching task for this main commit; no project update.');
    return;
  }
  if (!PROJECTS_TOKEN) throw new Error('Configure repository secret PROJECTS_TOKEN with Projects write access');
  const graphql = (query, variables) => github(
    'https://api.github.com/graphql', PROJECTS_TOKEN, { query, variables }
  );
  for (const issue of issues) {
    const result = await markReady(graphql, repository, Number(PROJECT_NUMBER), issue);
    console.log('Issue #' + issue + ': ' + (result === 'updated' ? 'Ready to Deploy' : 'unchanged'));
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
