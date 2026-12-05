# Plan: README and docs refresh (branch docs/readme-refresh, from origin/main)

Audience: recruiters and hiring engineers for DevOps/cloud roles. They should see a working full-stack app and a real CI/CD pipeline on GitHub Actions. Constraints the user set earlier:
- Never call it a "learning project".
- Don't label the project "DevOps-focused". Let the automation section speak for itself.
- No repo-layout section.

Plain, factual, concise. Every claim must match the code and config. Don't invent metrics.

## Facts gathered (verified)

- **Render** (from the Render API):
  - Both services auto-deploy on every commit to `main` (`autoDeployTrigger: commit`), with no PR previews.
  - Backend: Docker runtime using `./Dockerfile`, free plan, Ohio region, no health check path.
  - Frontend: static site, root `frontend/`, build `npm install && npm run build`, publish `dist`.
- **Workflows** in `.github/workflows`:
  - `CI.yaml` (pull_request) calls `Pytest.yaml`, `Pylint.yaml`, `ESlint.yaml` and `hadolint.yaml`. Each is a reusable `workflow_call` workflow that uploads its output as an artifact.
  - `CI.yaml` then runs the `claude-fix` job (`claude-ci-fix.yml`, only on failure for same-repo PRs) and the aggregate `result` job.
  - `CI-comment.yaml` (workflow_run): posts the PR comment.
  - `claude-code-review.yml`: Claude reviews PRs. Skips Dependabot PRs and allows the `bc-ferry-automation` bot.
  - `claude.yml`: `@claude` mentions in issues and PR comments run Claude Code.
  - `release-please.yml`: runs on push to main with an App token.
  - `Dependabot-auto.yaml`: auto-merge for Dependabot PRs.
  - `refresh-ferries.yaml`: manual workflow.
- **Dependabot:** Docker and Actions weekly; uv and npm daily.
- **Release Please:** versions the backend package (`backend/pyproject.toml`, currently 2.6.1) and writes `CHANGELOG.md`.
- **Repo files:** there's a `.github/pull_request_template.md`.
- **Backend endpoints:** `GET /version/`, `GET /ferries/`, `GET /ferries/history?route_code=`, `POST /ferries/refresh`.
- **Frontend:** a three-way toggle (Sailings / Calendar / Summary). The frontend README is already accurate.

## Step 1: root README.md (implementer)

Rewrite `README.md`, keeping what's accurate. Order:

1. **Title and intro.** 2–3 sentences: what the app does (live sailings, plus history and stats of how often sailings fill up or are cancelled), the live link, and one sentence that the repo is set up with an automated pipeline that tests, reviews, releases, updates and deploys it.
2. **Stack.** A short table (Layer / Technology / Hosted on):
   - Frontend: React 19 + Vite + TypeScript, on a Render static site.
   - Backend: Python FastAPI + SQLAlchemy + Alembic, uv, Docker, on a Render web service.
   - Database: Neon serverless Postgres.
   - Scheduling: cron-job.org.
   - CI/CD: GitHub Actions, Release Please, Dependabot.
   - AI automation: Claude Code GitHub Action.

   Check the versions against `frontend/package.json` and `backend/pyproject.toml`.
3. **Architecture.** A mermaid `flowchart LR` (renders on GitHub): BC Ferries API → (cron-job.org every 10 min → POST /ferries/refresh) → FastAPI on Render → Neon Postgres; browser → static site on Render → `GET /ferries/` and `/ferries/history` → FastAPI. Keep it small.
4. **CI/CD pipeline.** This is the main section. Open with a mermaid flowchart of the pull-request path: PR opened → CI (Pytest, Pylint, ESLint, Hadolint in parallel) → CI result (required check). On failure, Claude CI fix pushes a fix commit and CI re-runs. Claude Code Review runs in parallel, and a PR comment summarises the results. On merge to main, Release Please opens a release PR, and Render auto-deploys both services. Then bullets, grouped:
   - **On every pull request:**
     - the CI checks and the aggregate required check
     - PR result comments (and why `workflow_run` keeps them safe)
     - Claude Code Review
     - Claude CI fix: what triggers it, the loop guard (`[claude-ci-fix]` marker, HEAD check), the restricted tool allow-list, and the App token so CI re-runs
     - `@claude` on-demand (`claude.yml`)
     - the PR template
   - **On merge to main:**
     - Release Please (Conventional Commits, App token, squash auto-merge, versions the backend and writes `CHANGELOG.md`)
     - Render auto-deploy of both services. The backend is built from the `Dockerfile`, with the existing Dockerfile details: multi-stage, pinned base and uv, non-root uid 10001.
   - **Dependency upkeep:** Dependabot schedule per ecosystem, plus auto-merge gated on CI result.
   - **Security:** CodeQL code scanning and secret scanning. Secrets are kept in GitHub Actions secrets and Render env vars. The token-protected refresh endpoint.
   - **Operations:** data refresh via cron-job.org plus the manual fallback workflow, and Neon branch TTL (`neon.ts`).
5. **How it works.** Keep the 4 steps, adding `GET /ferries/history`. Keep the cold-start note.
6. **Run locally.** Keep as it is. Mention the backend tests command: `cd backend && DATABASE_URL=sqlite:// uv run --group test pytest`. Check it matches `Pytest.yaml`.

Keep it scannable: short paragraphs, no marketing words ("robust", "seamless", "cutting-edge"), and no claims that aren't in the repo.

## Step 2: backend/README.md (implementer, same worker)

- Rename "Endpoint" to "Endpoints".
- In the `/version/` example, replace the version with "2.6.1", or note that it's an example.
- In "Data source and storage", mention that `GET /ferries/history` also serves from the database.
- Fix anything else that's out of date. Leave the rest alone.

## Step 3: frontend/README.md

- Check it's accurate against `App.tsx`, `History.tsx` and `SailingRow.tsx`. Change only what's wrong.

## Acceptance

- The mermaid blocks are valid syntax: simple node IDs, and labels in quotes when they contain punctuation.
- All links and paths exist.
- Every workflow file is mentioned in the README.
- No line in the root README is longer than the existing style. Don't hard-wrap prose, because the root README uses long lines.

## Step 4: reviewer

Give the reviewer this file and the changed docs. Fix any real findings.
