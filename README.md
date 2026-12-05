# BC Ferry Data Platform

BC Ferry Data Platform is a full-stack app (its web UI is called Coastline) for checking BC Ferries sailings. It is live at <https://bc-ferry-data-platform-frontend.onrender.com>.

- **Backend:** a Python FastAPI service pulls the BC Ferries capacity feed every 10 minutes and stores each sailing in a Neon serverless Postgres database, using SQLAlchemy for data access and Alembic for schema migrations. It runs in a Docker container on Render.
- **Frontend:** a React and TypeScript app built with Vite, hosted as a Render static site. It shows today's sailings with live car fill, plus a calendar and summary of past sailings: which days and times fill up, and how often sailings are cancelled.
- **Pipeline:** GitHub Actions tests, reviews, releases, updates and deploys the repository automatically.

## Stack

| Layer | Technology | Hosted on |
| --- | --- | --- |
| Frontend | React 19, Vite, TypeScript | Render static site |
| Backend | Python, FastAPI, SQLAlchemy, Alembic, uv, Docker | Render web service |
| Database | Postgres | [Neon](https://neon.com) |
| Scheduling | HTTP cron job | [cron-job.org](https://cron-job.org) |
| CI/CD | GitHub Actions, Release Please, Dependabot | GitHub |
| AI automation | Claude Code GitHub Action | GitHub |

## CI/CD pipeline

```mermaid
flowchart LR
    pr["Pull request"] --> ci["CI checks"]
    pr --> review["Claude Code Review"]
    ci -->|"fails"| fix["Claude CI fix"]
    fix -->|"re-runs"| ci
    ci --> merge["Merge to main"]
    merge --> release["Release Please"]
    merge --> deploy["Render deploy"]
```

**Pull requests**

- `CI.yaml` runs Pytest, Pylint, ESLint and Hadolint in parallel as reusable workflows. A single **CI result** check is required on `main`.
- `CI-comment.yaml` posts each check's output as a PR comment (via `workflow_run`, so it never runs PR code).
- `claude-code-review.yml` has Claude review each PR. `claude.yml` responds to `@claude` mentions.
- `claude-ci-fix.yml` runs when a check fails: Claude fixes the cause and pushes one `[claude-ci-fix]` commit, which re-runs CI. It runs with a restricted tool allow-list and is guarded against looping.

**On merge to `main`**

- `release-please.yml` uses Conventional Commits to version the backend and update `backend/CHANGELOG.md`.
- Render auto-deploys the frontend and the backend. The backend image comes from a multi-stage `Dockerfile` with pinned versions and a non-root user.

**Upkeep and security**

- Dependabot updates Docker, Actions, uv and npm dependencies; `Dependabot-auto.yaml` auto-merges them once CI passes.
- CodeQL code scanning runs weekly. Secrets are kept in GitHub and Render, and the refresh endpoint requires a token.
- `refresh-ferries.yaml` is a manual fallback for the data refresh, and `neon.ts` expires temporary database branches after 7 days.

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
