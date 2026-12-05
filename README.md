# BC Ferry Data Platform

BC Ferry Data Platform is a full-stack app (its web UI is called Coastline) that shows live BC Ferries sailings and, from the history it stores, how often sailings fill up or get cancelled. It is live at <https://bc-ferry-data-platform-frontend.onrender.com>. The repository is set up with an automated pipeline on GitHub Actions that tests, reviews, releases, updates and deploys it.

## Stack

| Layer | Technology | Hosted on |
| --- | --- | --- |
| Frontend | React 19, Vite, TypeScript | Render static site |
| Backend | Python, FastAPI, SQLAlchemy, Alembic, uv, Docker | Render web service |
| Database | Postgres | [Neon](https://neon.com) |
| Scheduling | HTTP cron job | [cron-job.org](https://cron-job.org) |
| CI/CD | GitHub Actions, Release Please, Dependabot | GitHub |
| AI automation | Claude Code GitHub Action | GitHub |

## Architecture

```mermaid
flowchart LR
    upstream["BC Ferries API"]
    cron["cron-job.org"]
    api["FastAPI on Render"]
    db[("Neon Postgres")]
    site["Static site on Render"]
    browser["Browser"]

    cron -->|"POST /ferries/refresh every 10 min"| api
    api -->|"fetch capacity feed"| upstream
    api --> db
    browser --> site
    browser -->|"GET /ferries/ and /ferries/history"| api
```

## CI/CD pipeline

Everything below lives in this repository. Pull requests go through CI and an AI review; merging to `main` cuts releases and deploys.

```mermaid
flowchart TD
    pr["Pull request opened or updated"]
    ci["CI: Pytest, Pylint, ESLint, Hadolint in parallel"]
    result["CI result (required check)"]
    fix["Claude CI fix pushes a fix commit"]
    review["Claude Code Review"]
    comment["PR comment with check results"]
    merge["Merge to main"]
    release["Release Please opens a release PR"]
    deploy["Render auto-deploys frontend and backend"]

    pr --> ci
    pr --> review
    ci --> result
    ci --> comment
    ci -->|"a check fails"| fix
    fix -->|"CI re-runs"| ci
    result --> merge
    merge --> release
    merge --> deploy
```

### On every pull request

- **CI.** `CI.yaml` calls four reusable workflows in parallel: `Pytest.yaml` (SQLite in memory, with coverage), `Pylint.yaml`, `ESlint.yaml` and `hadolint.yaml` (lints the `Dockerfile`). Each uploads its output as an artifact. An aggregate **CI result** job fails unless all four succeeded, so the branch ruleset on `main` requires only that one check.
- **Result comments.** `CI-comment.yaml` runs on `workflow_run` after CI, downloads the artifacts and comments a truncated excerpt per check. Because `workflow_run` runs in the base repository's context and never checks out or executes pull request code, it can safely hold the write permission needed to comment.
- **Claude Code Review.** `claude-code-review.yml` has Claude review each pull request and leave inline comments. It skips Dependabot pull requests and allows the `bc-ferry-automation` bot.
- **Claude CI fix.** An AI job that tries to repair failing checks:
  - **Trigger.** A check fails on a same-repo, non-Dependabot pull request, and `CI.yaml` calls `claude-ci-fix.yml`.
  - **What it does.** Claude reads the uploaded check outputs, fixes the root cause, re-runs the failing check locally and pushes one commit marked `[claude-ci-fix]` with a GitHub App token, so CI re-runs. It only comments, without pushing, when the failure looks flaky, external or needs a decision.
  - **Guards.** The job skips if the branch has moved past the failed commit or the head commit is already a `[claude-ci-fix]` commit, so it doesn't loop. Claude gets a restricted tool allow-list (file edits, a few `git` commands, and the exact check commands) and is instructed not to edit `.github/workflows/`.
- **On demand.** `claude.yml` runs Claude Code when `@claude` is mentioned in an issue or pull request comment, review or new issue.
- **Pull request template.** `.github/pull_request_template.md` lists the Conventional Commit prefixes that drive versioning.

### On merge to `main`

- **Releases.** `release-please.yml` runs Release Please with a GitHub App token (so its pull requests trigger CI), driven by [Conventional Commits](https://www.conventionalcommits.org/). It versions the backend package (currently 2.6.1) and writes `backend/CHANGELOG.md`. It requests squash auto-merge on the release PR it opens; the merge waits for the required checks.
- **Deploys.** Render deploys the frontend and backend from `main`. The backend is built from the `Dockerfile`: multi-stage (a build stage with a `uv sync --locked` install, then a slim runtime stage), a pinned base image (`python:3.15.2-slim-trixie`) and uv (`0.12.15`), and a non-root user (uid 10001).

### Dependency upkeep

Dependabot (`.github/dependabot.yml`) checks Docker and GitHub Actions weekly, and uv (backend) and npm (frontend) daily. `Dependabot-auto.yaml` requests squash auto-merge on its pull requests; with **CI result** required, they merge only once CI passes.

### Security

GitHub code scanning (CodeQL default setup) analyses the Python, TypeScript and Actions code weekly, and Dependabot security updates are enabled. Secrets live in GitHub Actions secrets and Render environment variables, not in the code. `POST /ferries/refresh` requires an `X-Refresh-Token` header and rejects every request if the backend has no token configured.

### Operations

cron-job.org calls the refresh endpoint every 10 minutes. `refresh-ferries.yaml` is a manual (`workflow_dispatch`) fallback that calls the same endpoint with the same header and prevents overlapping runs. `neon.ts` gives new non-default Neon branches a 7-day TTL so they clean themselves up; the default branch is left alone.

## How it works

1. The [BC Ferries API](https://www.bcferriesapi.ca/v2/) is the upstream data source.
2. cron-job.org calls `POST /ferries/refresh` every 10 minutes, sending the `X-Refresh-Token` header.
3. The backend fetches the upstream data and stores it in a Neon Postgres database.
4. The frontend reads upcoming sailings from `GET /ferries/` and past sailings from `GET /ferries/history?route_code=`, and builds the calendar and summary views from that history.

The backend runs on Render's free tier, so it sleeps when idle and the first request after idling waits for a cold start.

## Run locally

Requirements: Python 3.11 or newer with [uv](https://docs.astral.sh/uv/) for the backend, and Node.js with npm for the frontend.

Backend, from the repository root:

```sh
cd backend
uv sync --locked
uv run fastapi dev
```

The API is available at <http://127.0.0.1:8000>, with interactive docs at <http://127.0.0.1:8000/docs>. See the [backend README](backend/README.md) for configuration and endpoints.

Frontend, from the repository root:

```sh
cd frontend
npm ci
npm run dev
```

The Vite dev server proxies `/api` requests to the hosted backend, so running the backend locally is optional. See the [frontend README](frontend/README.md) for details.

Backend tests, as CI runs them:

```sh
cd backend
uv sync --locked --group test
DATABASE_URL=sqlite:// uv run pytest --cov=bc_ferry_data_platform
```
