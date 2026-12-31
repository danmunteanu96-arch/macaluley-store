# AWS dev release and task-start scripts

The arrows show calls or the handoff to GitHub Actions. Importing a script does not run its CLI entry point.

```mermaid
flowchart TD
  ReleaseCLI["npm run release:dev → release-dev.mjs"] --> ReleaseRun["run(args)"]
  ReleaseRun --> ParseRelease["parseRelease"]
  ReleaseRun --> CheckCandidate["checkCandidate"]
  ReleaseRun --> Git
  ReleaseRun --> Repo
  ReleaseRun --> FetchMain
  ReleaseRun --> Request
  ReleaseRun -->|"--execute: dispatch main"| Deploy["deploy-aws-dev.yml"]
  Deploy -->|"--verify-dispatch: verify only"| ReleaseRun
  Deploy -->|"preview, after build"| Seal["seal-dev-assembly.mjs"]

  StartCLI["npm run task:start → start-task.mjs"] --> Start["start(args, options)"]
  Start --> Select["selectTasks"]
  Start --> IsTask["isTask"]
  Start --> Branch["taskBranch"]
  Start --> Confirm["confirmStart"]
  Start --> ParseTasks
  Start --> Repo
  Start --> Git
  Start --> FetchMain
  Start --> Request
  Select --> IsTask
  Select --> ParseTasks
  Start -->|"dispatch main with tasks"| CI["ci.yml"]
  CI -->|"dispatch or successful main push"| ProjectRun["project-status.mjs → run()"]
  Confirm -. checks job result .-> CI
  ProjectRun --> ParseTasks
  ProjectRun --> Find["findTasks"]
  ProjectRun --> MarkStarted["markStarted"]
  ProjectRun --> MarkReady["markReady"]
  ProjectRun --> ProjectRequest["project-status.mjs: github / graphql"]
  MarkStarted --> Move["moveTask"]
  MarkReady --> Move
  Move --> ProjectRequest

  subgraph Shared["github.mjs"]
    Git["git(...args)"]
    Repo["githubRepo(origin)"]
    FetchMain["fetchMain(runGit)"] --> Git
    Request["github(repo)"] --> Token["repoToken(repo)"]
    Request -->|returns| Send["request(path, payload?)"]
  end

  ParseTasks["project-status.mjs: parseStartTasks"]
```

## `release-dev.mjs`

| Function | Arguments → result | Responsibility and effects |
| --- | --- | --- |
| `parseRelease` | CLI argument array → `{ story, version, sha, branch, execute }` | Validates one story identifier, a numeric `major.minor.patch` version and a full lowercase SHA. It derives a stable release branch name and defaults to preview. Invalid or repeated flags fail before Git or GitHub work. |
| `checkCandidate` | Repository `request` callback, `sha` → `Promise<void>` | Requires the newest matching `main` push run for the exact SHA to have succeeded. This prevents a green PR check, a green run for another SHA, or an incomplete run from authorizing release. Throws if the check fails. |
| `run` | CLI argument array → `Promise<void>` | Checks that the SHA belongs to `main`, has green CI, and does not conflict with the release branch. Local preview prints the target and history without GitHub writes. With `--execute`, it creates the branch if absent and dispatches the dev workflow on `main`; it prints the run URL, not a deployment result. If the run ID is missing, inspect Actions before retrying. Internal `--verify-dispatch` checks `GITHUB_REF`, `GITHUB_SHA`, CI and the existing release branch, then exits without dispatching again. |

## `seal-dev-assembly.mjs`

Runs after the build, with the deployable Lambda files already in `.release/lambda`. It reads the AWS account and region from `STORE_DEV_AWS_ACCOUNT` and `STORE_DEV_AWS_REGION`, synthesizes `MainStack` into a clean `cdk.out` directory, and archives the result. It writes the archive digest to `.release/SHA256SUMS` and publishes the digest and target through `GITHUB_OUTPUT` when running in Actions. It does not call AWS. The deploy job verifies and unpacks the archive; it does not run this script again.

## `start-task.mjs`

| Function | Arguments → result | Responsibility and effects |
| --- | --- | --- |
| `taskBranch` | Issue number or array of numbers, issue title → branch name | Uses issue numbers for the later PR-to-task link. Removes the title prefix and accents, normalizes and shortens the slug, and falls back to `task` when the slug is empty. |
| `isTask` | GitHub issue record → boolean | Allows only open issues with a numbered task prefix such as `[1.3]`; excludes PRs and story issues. Used both when listing choices and when validating explicit IDs. |
| `selectTasks` | Repository `request` callback, `log` callback → `Promise<number[]>` | Lists open tasks, prompts for comma-separated issue numbers, parses them and closes the prompt even on failure. Throws if no tasks match or the input is invalid. |
| `confirmStart` | Repository `request` callback, run API `path`, run `link` → `Promise<void>` | Polls every three seconds for up to six minutes. Succeeds only if the run and the named **Move assigned tasks to In Progress** job both succeed. Otherwise throws with the link; a timeout does not cancel the run. |
| `start` | CLI argument array, optional `{ git, request, log }` → `Promise<void>` | Refuses a dirty checkout, invalid tasks or an existing local branch. Fetches the branch base from `main`, dispatches `ci.yml` with the sorted task numbers, and creates the local branch from the fetched SHA only after the run confirms the status. No direct Projects write. A missing run ID or failed confirmation stops the branch creation. |

## `github.mjs`: shared helpers

| Function | Arguments → result | Responsibility and effects |
| --- | --- | --- |
| `git` | Variadic Git arguments → trimmed stdout | Runs Git synchronously without a shell. The actual Git subcommand determines the side effects; execution failures propagate. |
| `githubRepo` | Origin URL → `owner/repo` | Accepts HTTPS and scp-style SSH GitHub URLs, strips `.git`, and rejects unsupported origins before API use. |
| `fetchMain` | Optional `runGit` callback (defaults to `git`) → fetched SHA | Fetches `origin main` and reads `FETCH_HEAD`, so callers can work with the fetched commit without changing checkout. Git failures propagate. |
| `repoToken` | `owner/repo` → token | Uses `GH_TOKEN`, then `GITHUB_TOKEN`, or a non-interactive repository Git credential lookup with a 15-second timeout. Does not print helper output. Throws setup guidance if no token is available. |
| `github` | `owner/repo` → async `request` callback | Resolves credentials once and binds them and the repository to the REST helper. Token lookup can fail before any API request. |
| `request` | Repository-relative `path`, optional JSON `payload` → `Promise<JSON \| null>` | Uses GET without a payload and POST with one, with a 15-second timeout. Returns `null` for HTTP 204. Throws on HTTP or transport failure; HTTP errors identify the path and status without including credentials. |

## `project-status.mjs`: task-state handoff

| Function | Arguments → result | Responsibility and effects |
| --- | --- | --- |
| `parseStartTasks` | Optional comma-separated input string → unique issue numbers | Shared validator for the CLI and the workflow. Requires positive safe integers; rejects missing or invalid input. |
| `findTasks` | Associated PRs, `repository`, exact merged `sha` → issue numbers | Matches only a same-repository PR merged into `main` at this SHA. Its local `ids` helper turns captured values into sorted, deduplicated numbers; the branch name and `Refs #…` lines must not disagree. No GitHub effects; ambiguous or invalid references throw. |
| `markStarted` | GraphQL callback, repository, project number, issue number → `Promise<"updated" \| "unchanged">` | Requires an open project subtask. Moves `To Do` to `In Progress`, accepts an already-started task without writing, and rejects other starting states. |
| `markReady` | Same arguments and result as `markStarted` | Moves an eligible task from `To Do` or `In Progress` to `Ready to Deploy` after CI on `main`; skips ineligible tasks. It does not close issues. |
| `moveTask` | GraphQL callback, repository, project and issue numbers, target, allowed source statuses, optional strict flag → `Promise<"updated" \| "unchanged">` | Reads the project field and existing issue item. Writes only the new status when allowed; it never adds an item. Throws if the target option is missing or a strict transition is invalid. |
| `github` | Full API URL, token, optional JSON payload → promise of response JSON or GraphQL `data` | Private bridge for this workflow, separate from the repository REST helper. Uses GET or POST with a 20-second timeout, checks HTTP errors and GraphQL errors. The local `graphql(query, variables)` callback binds the Projects token to the GraphQL endpoint. |
| `run` | No arguments; reads GitHub Actions environment → `Promise<void>` | Ignores other refs and events. On dispatch, parses assigned IDs and calls `markStarted`; on a qualifying push, finds the exactly merged PR and calls `markReady`. Uses `PROJECTS_TOKEN` only inside Actions and logs each result. Missing credentials or a failed transition fail the job. |

When executed directly, each CLI guard calls its entry function. An unhandled error prints its message to stderr and sets a non-zero exit code.
