# Broker CRM: notes for Claude

Read this first in a new session. README.md is the public write-up; this file is for continuing the work.
PRIVACY.md is the public privacy review (data flows, Anthropic retention, APPs); keep it current when
what's sent to Claude, or where data is stored, changes.

## Goal

A portfolio CRM for an Australian insurance brokerage, built to show Node.js, TypeScript, tRPC, Drizzle,
React, the Claude API and Azure. **Keep all names, data and branding fictional or generic** in code,
commits, the README, the UI and this file (e.g. `example.com` emails, "Example Insurance Brokers").

- Repo: https://github.com/IshaanHans/broker-crm (public). Live demo: https://ishaanhans.github.io/broker-crm/
- Full app: https://crm.ishaanhans.dev/ (linked in the README). The Static Web App's default
  `azurestaticapps.net` address still works too. The API's address stays out of public files.
- The live demo is **browser-only by design** (data in localStorage, rule-based summary, no AI, no
  accounts). The full app (API, Postgres, AI, sign-in) runs on Azure and is open to anyone who signs in.

## How to work here

- **Commit and push only when the user asks.** They ask per change ("commit and push it").
- **One change at a time.** Finish, check and report one feature before starting the next.
- **Before every commit:** `npx tsc -b`, `npm test` and `npm run build` must pass. Keep the README
  current (feature list, test count in two places, settings).
- **Check UI changes in a real browser** at desktop (1280 wide) and phone (about 390 wide), in light
  and dark theme. Headless Chrome driven over CDP from a scratchpad script works well. Use separate
  ports (e.g. API on 3002, Vite on 5174/5175) so the user's own servers on 3001/5173 aren't touched.
  Tips: hover before mouse-down so dnd-kit starts a drag; `Page.reload` (same-hash navigation doesn't reload).
- **Ask before anything that costs money:** real Claude API calls (state roughly how many and the
  cost) and any Azure resource (check the price first).
- **Stop only processes you started.** If ports are busy, find out whose they are before acting.
- Don't commit `.vscode/` (the user's editor settings).
- Git commits are authored as `Ishaan Hans <121124218+IshaanHans@users.noreply.github.com>` (set
  globally, so they count on the user's GitHub contribution graph). History has been rewritten
  with the user's approval: older commits' author email (2026-12-15) and the CLAUDE.md commit
  (2026-12-16), keeping all dates. Never rewrite history or force-push without being asked.
- Write user-facing text in plain Australian English. Dates in data are `YYYY-MM-DD` strings.

## Security rules

- **Never read, print or commit `.env`.** It holds `ANTHROPIC_API_KEY`. It is git-ignored and has never
  been committed. Don't ask the user for the key or have it pasted into chat.
- **`.env.api`: don't read or print it, and never put a secret in it.** It *is* committed and not
  ignored, on purpose (the user's decision, 2026-12-16): it holds only `VITE_API_URL` (the local API
  address), and `npm run dev:api` needs it in every fresh copy of the repo.
- **The API key is used only on the server** (`server/index.ts` → `server/ai/model.ts`). Never give a
  secret a `VITE_` prefix: Vite builds those into the browser bundle. After a build, grep `dist/` to
  confirm no server code, prompts or `localhost:3001` ended up in it.
- **Sign-in is required by the API** (Phase 4). Every procedure except `health` uses `signedIn` or
  `managerOnly` in `server/router.ts`, and every lead read or change passes the user's `Scope`
  (`server/users.ts`); `listLeads`/`getLead`/`changeLead`/`addNote` take it as a required argument so
  a missed call site is a compile error. New procedures must do the same. CORS is not authentication.
- **`.env.api.local` (git-ignored)** holds the app's `VITE_ENTRA_*` sign-in settings for
  `npm run dev:api`. Not secrets, but kept out of the public repo.
- **Protecting AI cost:**
  - Each person has a daily allowance by role (`USER_DAILY_LIMITS` in `server/ai/service.ts`: visitor 5,
    broker 20, manager 50; table `ai_user_usage`), under an overall daily limit (`AI_DAILY_LIMIT`,
    default 50, table `ai_usage`). Both are taken in one transaction; a request refused by the
    overall limit doesn't use up the person's allowance.
  - Caching:
    - summaries are saved per lead and reused until the lead's facts change (input hash);
    - pipeline questions are saved per question and day, so repeats are free;
    - email drafts are not cached ("Write another" makes a new one).
  - Requests use `effort: 'low'` with `max_tokens` 4000 and a 30 s timeout.
- **Privacy:** the model never gets names, emails, phone numbers or addresses.
  - `server/ai/facts.ts` scrubs notes.
  - Emails use placeholders that the server fills in.
  - Pipeline questions send only the question and the allowed filter values, never lead data.

## Architecture

```
shared/   Used by browser and server: types.ts (stages incl. Lost), leadOps.ts (the rules for changing
          a lead), csv.ts (CSV import/export + readLeadsFile), xlsx.ts (Excel reader), dates.ts
          (incl. readDate for DD/MM/YYYY), sampleLeads.ts (seeded generator), industries.ts
server/   Node API: tRPC v11 standalone server
  index.ts     startup: loads .env, checks the port BEFORE opening the DB, migrations, AI config
  app.ts       HTTP server + CORS; router.ts: procedures (leads.*, ai.*), every input checked by Zod
  leads.ts     DB reads/writes; changeLead locks the row (FOR UPDATE) in a transaction
  db/          schema.ts (Drizzle), client.ts (PGlite locally/tests, node-postgres if DATABASE_URL),
               migrations/ (generated by drizzle-kit, applied on startup)
  ai/          model.ts (the Claude call), facts.ts (what's sent + scrubbing), summary.ts, email.ts,
               questions.ts (prompts, schemas, checks), checks.ts (shared figure/contact checks),
               service.ts (daily limit, caching, error handling)
src/      React 18 + Vite 6 + Tailwind v4 app (hash router)
  store.tsx    state; local mode (localStorage) or API mode (VITE_API_URL), optimistic updates
  lib/         metrics.ts (all KPIs, pure + tested), summary.ts (rule-based summary), api.ts (typed
               tRPC client), theme.ts (light/dark/auto), format.ts, router.ts
  components/  LeadDrawer, LeadActions (stage/lost dialogs), EmailDraft, AskPipeline, ui.tsx
  views/       Dashboard, Pipeline, Leads (incl. import dialog), Brokers
scripts/  sample-file.ts (rebuilds data/leads.csv), make-xlsx-fixtures.py (Excel test files, openpyxl),
          build-server.mjs (esbuild bundle of the API -> dist-server/, plus the migrations)
Dockerfile  the API image (node:22-alpine, production packages only, port 8080, runs as `node`)
data/     leads.csv and leads.xlsx: the app's 120 sample leads with dates fixed at 14 Dec 2026
```

The browser and server change leads through the same `shared/leadOps.ts` rules. The server is the
authority, and Postgres check constraints enforce key rules again. The browser's tRPC client is typed
from `server/router.ts`, so API changes are compile errors.

## Run, test, build

```bash
npm install
npm run dev          # browser-only app, http://localhost:5173 (like the live demo)
npm run dev:all      # API (3001) + app in API mode (5173) together; Ctrl+C stops both
npm run dev:server   # API only (tsx watch); data in server/.data (PGlite, git-ignored)
npm run dev:api      # app in API mode only (--strictPort: CORS allows only port 5173)
npm test             # Vitest, 171 tests; server tests use in-memory PGlite and a fake AI model
npx tsc -b           # type-check everything
npm run build        # tsc -b && vite build -> dist/ (browser-only build, deployed to Pages)
npm run db:generate  # after editing server/db/schema.ts; rename the migration to something readable
npm run sample:file  # rebuild data/leads.csv
npm run build:server # API -> dist-server/index.js (plain JS; esbuild, npm packages external)
npm run start:server # node dist-server/index.js: needs only `npm ci --omit=dev`
```

API sign-in settings (required): `ENTRA_TENANT_ID`, `ENTRA_API_CLIENT_ID`, `AUTH_MANAGERS`
(comma-separated Entra object IDs). Without the first two the API refuses to start;
`AUTH_DISABLED=true` runs as one local manager, local development only, refused when
`NODE_ENV=production` (the Docker image sets it). The user's `.env` has all three.

Other API settings (all optional locally): `PORT`, `DATABASE_URL`, `DATABASE_SSL` (default on with the
certificate checked; `false` for a local Postgres without TLS; `sslmode`/`ssl` in the URL are removed, so this setting decides), `ALLOWED_ORIGINS`, `ANTHROPIC_API_KEY`,
`AI_DAILY_LIMIT`, `BROKERAGE_NAME` (default "Example Insurance Brokers"), `DEMO_DAILY_RESET`
(see "Nightly demo reset"; leave it off locally). Deleting `server/.data`
resets the local database to the sample leads. CI (`.github/workflows/deploy.yml`, Node 22) runs
`npm ci`, tests and build, then deploys `dist/` to GitHub Pages on every push to `main`.
`.github/workflows/web-deploy.yml` deploys the API-mode app to Azure Static Web Apps (see Phase 3).
`.github/workflows/api-image.yml` runs when server-side files change (including
`src/lib/` and `src/types.ts`, which the server shares), and on manual runs:
- tsc and the tests;
- builds the Dockerfile, starts the image (with placeholder Entra settings) and checks `/health` and
  that `leads.list` without a token gets 401;
- publishes `ghcr.io/ishaanhans/broker-crm-api` with the tags `latest` and `sha-<commit>`.

It uses only `GITHUB_TOKEN`. The package is public (it took the public repo's visibility; anonymous
pulls checked 2026-12-16), so Container Apps can pull it without credentials. It contains no secrets.

## Done

**Before Phase 1:**
- Dashboard, pipeline (drag and drop), leads table, brokers, lead drawer and rule-based summary.
- A Lost stage with reasons.
- A seeded generator of 120 sample leads, with dates relative to today.
- CSV export and import.
- Excel import: `shared/xlsx.ts`, written without a library because npm's `xlsx` is an old,
  vulnerable version. Files are recognised by content. Day-first text dates are read.
- Light, dark and auto themes: colours are tokens in `src/index.css`, and `.dark` swaps them.
- `npm run dev:all`, and an API that checks its port before opening the database.
- Housekeeping: this file, and every commit linked to the owner's GitHub account (noreply email).

**Phase 1: backend, locally (done).**
- tRPC + Drizzle on Postgres. PGlite, i.e. real Postgres compiled to WebAssembly, is used locally and
  in tests, so nothing needs installing and the tests run the real SQL and migrations.
- Shared lead rules, row locking and DB constraints.
- Optional API mode in the frontend with optimistic updates. A refused change shows the reason and
  reloads.

**Phase 2: AI features (done).** Model `claude-haiku-5-5` (the user's choice; $0.10/$0.50 per M tokens).
- `@anthropic-ai/sdk` `messages.parse` with `zodOutputFormat`.
- Refusals and cut-off answers are handled.
- Every answer is checked before it is shown, and failures fall back gracefully.
  1. **Client summary:**
     - Summary, next step and flags.
     - Amounts, days and staff counts must match the lead's own data. The days overdue
       (`daysOverdue`) pass only when worded as lateness, and are never sent for emails.
     - Saved in `ai_summaries`.
     - `PROMPT_VERSION` in summary.ts: bump it when the prompt changes.
  2. **Follow-up email draft:**
     - Suited to the lead's stage.
     - Uses `{{firstName}} {{businessName}} {{brokerName}} {{brokerageName}}`, filled in on the server
       after the checks.
     - No made-up contact details, and figures must match.
     - Not cached.
  3. **Ask about the pipeline:**
     - Claude only turns the question into a structured query. The server runs it with the
       dashboard's own `summarise()`, so the model never writes a figure.
     - Each answer shows how the question was read.
     - Answers are limited to the broker in a broker's view.
     - Queries are saved in `ai_questions`; `QUESTION_PROMPT_VERSION` controls reuse.
- All three were tested with real calls (summary 6, email 5+1, questions 6), and all passed their checks.

## Known issues and TODOs

- **Excel import:** tested against openpyxl files reshaped to Excel's layout, but not yet against a
  file saved by Excel itself. The user has Excel and was asked to try one.
- Visitors share one dataset, so one visitor sees another's changes until the nightly reset (or a
  manager's Reset demo data).
- The API image sets `TZ=Australia/Sydney` (Dockerfile; CI checks it), so the server's "today" is the
  Sydney day: days in stage, stage-change dates, the nightly sample, "this month" questions and the AI
  daily limits. Outside the image the API uses the computer's own time zone. `daysBetween` counts
  calendar days and ignores the time of day.
- No self-service account deletion; the owner deletes accounts by hand (PRIVACY.md says so).
- `userFor` upserts the user on every request (one extra query). Fine at this size.
- `dev:all` can't stop the app if the API crashes after it has started (tsx watch stays alive). The
  port-in-use case is handled: the API checks its port before opening the database.
- The production JS bundle is about 680 kB (Recharts). Code-splitting would help, but nothing breaks.
- Harmless warnings: Node's `module.register()` deprecation from tsx/Vite, and GitHub's notice that
  `deploy-pages@v4` uses Node 20.
- The earliest commits contain an older sample lead file. History is otherwise kept as it is, and
  `data/` now holds generated leads only.
- `.vscode/` (the owner's editor settings) is untracked on purpose; leave it out of commits.
- Browser test scripts live in the session scratchpad, not the repo, so there are no committed
  end-to-end tests.
- Ideas from the README's "What I'd build next": renewal tracking for signed policies.

## Phase 3: deploy to Azure (done)

**Decision (2026-12-16): the user wants to spend $0**, not even Azure credit. Their university gives
them Azure for Students (US$100 credit, 12 months, no card; the subscription is disabled rather than
billed when credit runs out). The user hasn't installed the Azure CLI yet, so the subscription type,
remaining credit and allowed regions are unconfirmed. **Ask before creating any resource**, and
check prices again then.

Prices checked 2026-12-16 (Azure retail price API, Australia East, USD):
- Container Apps (Consumption): free grant of 180,000 vCPU-s, 360,000 GiB-s and 2M requests per
  month, then $0.000034 per active vCPU-second. There's no environment fee on Consumption, but
  private endpoints add a management fee. Scaling to zero keeps a demo at $0.
- App Service Linux B1: $0.019/hr (~$13.90/month). F1 is free but limited to 60 CPU-min/day.
- Postgres Flexible Server B1MS: $0.026/hr plus $0.138/GB (32 GB minimum), ~$23.40/month. The free
  account's 750 h a month for 12 months may not apply to student subscriptions.
- Key Vault: $0.03 per 10,000 operations. Static Web Apps: free tier.
- Azure Container Registry Basic: ~$5/month, so the image goes to GitHub's registry (GHCR) instead.

**The $0 plan (approved):**
1. **Budget alert first:** US$1 a month on the subscription, emailing the user.
2. **API on Container Apps**, Consumption plan, scaling to zero, image from GHCR.
   - **Access check until Phase 4:** use Container Apps' own ingress IP restrictions (allow only the
     user's IP). Platform config, not app code; X-Forwarded-For parsing in the app would be
     spoofable.
   - Health probe: GET `/health` (a tRPC query returning `{ ok: true }`).
   - Logs: off, or Log Analytics with a daily cap, within the 5 GB a month that's free.
3. **Database:** Neon (see "Database on Neon" below). Azure Postgres B1MS was checked in the portal
   on 2026-12-16: ~US$23/month. The free 750 hours do NOT apply to Azure for Students, so it was
   declined for now. Revisit when going public.
4. **API key:** as a Container Apps secret (free), or Key Vault via a managed identity (cents).
   Never in code, CI or the image.
5. **Frontend:** keep GitHub Pages as the browser-only demo. Add an API-mode build on Static Web Apps
   (free), with `ALLOWED_ORIGINS` set to its URL.
6. **CI/CD:** GitHub Actions with OIDC (federated credential), so there are no long-lived Azure
   secrets. Tests and the build stay required.

**Code done for Phase 3 (2026-12-16, not yet committed):**
- `npm run build:server` / `start:server`, so production runs on plain `node`.
- Verified TLS for Postgres (`DATABASE_SSL`), checked against a fake server: the client sends an
  SSLRequest by default and plain startup with `DATABASE_SSL=false`.
- `Dockerfile` + `.dockerignore`. Not built locally (no Docker here); the same steps were tested by
  running the bundle with production-only packages on port 3002.
- PGlite already serves as the in-container database when there's no `DATABASE_URL`.

**Azure progress (2026-12-16, with the user's approval):**
- The user has an Azure for Students subscription: spending limit on, they're Owner.
- A policy allows only australiaeast, newzealandnorth, eastasia, koreacentral and
  indonesiacentral. Use australiaeast.
- Resource providers registered: Microsoft.App, DBforPostgreSQL, OperationalInsights, KeyVault, Web.
- Budget `monthly-1-alert` (1 a month) emails the user at 50/80/100% of actual and 100% of forecast.
- The image is published (`ghcr.io/ishaanhans/broker-crm-api:latest`).
- **Created 2026-12-16** in resource group `broker-crm` (australiaeast):
  - **Environment `broker-crm-env`:** Consumption only, logs off.
  - **Container app `broker-crm-api`:** 0.25 CPU, 0.5 GiB, 0 to 1 replicas, external HTTPS ingress
    to port 8080.
    - Startup and liveness probes on `/health`.
    - Until Phase 4, ingress allowed only the owner's IP (rule `owner-ip`). **Removed 2026-12-17**
      once the API required sign-in; the API is now public and refuses unsigned requests.
    - The app's URL stays out of this public file; `az containerapp show` gives it.
  - No API key, no Postgres, no `ALLOWED_ORIGINS` yet, so the AI is off and PGlite runs in the
    container.
  - The first cold start took ~32 s (image pull). Warm requests take ~0.1 s.
- To lock the API to one IP again (an emergency switch):
  `az containerapp ingress access-restriction set -n broker-crm-api -g broker-crm --rule-name owner-ip --ip-address <ip>/32 --action Allow`.
- **Frontend, 2026-12-16:** Static Web App `broker-crm-web`, Free tier, in eastasia (SWA isn't in
  australiaeast; the files are served from a global CDN anyway).
  - It holds the API-mode build: `VITE_API_URL=<api url> npx vite build --mode api --outDir <dir>`.
    An environment variable overrides `.env.api`.
  - **Deployed by hand** with `npx @azure/static-web-apps-cli@2 deploy <dir> --env production`.
    `SWA_CLI_DEPLOYMENT_TOKEN` comes from `az staticwebapp secrets list` and is never printed or saved.
  - The API's `ALLOWED_ORIGINS` is the SWA's default URL and `https://crm.ishaanhans.dev`, comma-separated
    (CORS checked: other origins get no header).
  - Checked in headless Chrome: 120 leads from the API, "Connected to the API".
  - The site is public; the API behind it needs sign-in.
- **AI online, 2026-12-16:** the key is the Container Apps secret `anthropic-api-key`. The app's
  `ANTHROPIC_API_KEY` refers to it with `secretref:anthropic-api-key`, so no key appears in its
  settings. Tested with one real summary (LD-0001): ready, and it passed the checks.
  - **Setting the key:** the user runs this themselves, from the project folder. It copies the key
    from `.env`, so nothing is pasted and nothing is shown:
    `E=$(grep '^ANTHROPIC_API_KEY=' .env | cut -d= -f2- | tr -d '"'"'"' \r'); [[ $E == sk-ant-* ]] && az containerapp secret set -n broker-crm-api -g broker-crm --secrets anthropic-api-key="$E" -o none && echo saved; unset E`
    - Don't use zsh `read -s` with a paste. Bracketed-paste markers end up in the key, giving a
      401. A multi-line paste also feeds the next line to `read`, and the key then ran as a command,
      ending up in `~/.zsh_history`.
    - If a 401 appears, have the user compare the stored key and `.env` with a free
      `GET /v1/models` call, printing only lengths and status codes.
  - **Picking up a changed secret:** this environment can't restart revisions (`az containerapp
    revision restart` errors), and a running container keeps the old value. Bump a dummy variable
    to start a new container: `az containerapp update -n broker-crm-api -g broker-crm
    --set-env-vars SECRET_VERSION=<n+1>` (5 on 2026-12-16).
  - `az containerapp logs show -n broker-crm-api -g broker-crm --type console --tail 30` streams
    console logs even with log storage off. AI failures appear there (e.g. `API error 401`).
- **Automatic frontend deploys (2026-12-16):** `.github/workflows/web-deploy.yml` runs on pushes to
  `main` that touch the app (src, shared, public, index.html, Vite/TS config, package files).
  - Steps: tsc and the tests, the API-mode build, a check of the bundle, then the Static Web App
    upload.
  - It signs in with OIDC as the user-assigned managed identity `broker-crm-deploy`, in the
    `broker-crm` resource group.
    - A managed identity, not an app registration, because university directories usually block
      students from creating those.
    - Federated credential `github-main`, subject
      `repo:IshaanHans@121124218/broker-crm@1493531179:ref:refs/heads/main` only.
      GitHub's OIDC subject now includes the owner's and repo's numeric IDs. The name-only form
      failed with AADSTS700213. Copy the subject from the azure/login error if it changes.
    - Role: Contributor on the Static Web App only.
  - The upload token is fetched at run time and masked. GitHub has no Azure credential: the secrets
    AZURE_CLIENT_ID, AZURE_TENANT_ID and AZURE_SUBSCRIPTION_ID are only there to hide the IDs in
    public logs. The variable API_URL is the API address.
  - The manual `swa deploy` route above still works as a fallback.
  - First run, 2026-12-16: deployed, and the public log hides the token and Azure IDs.
  - A cold start can take up to ~2.5 min (image pull plus 0.25 CPU). Meanwhile the API returns
    503 and the app shows "Couldn't load the leads" with Try again.
- **Database on Neon (2026-12-16):** one Neon project on the free plan, AWS Sydney. The project and
  org IDs are in `.neon` and in `NOTES.local.md`, both git-ignored; keep them out of public files.
  - **Two branches:**
    - `production` (the default) is used by **Azure only**.
    - `dev` is used by the **laptop only**. It was copied from production on 2026-12-16, and
      `neon.ts` exempts it from the 7-day expiry.
    - `.neon` pins `dev`, and `.env` holds dev's `DATABASE_URL` (written by
      `neon checkout dev --create`; nothing was pasted).
    - Tested: a note added locally didn't appear on Azure.
  - **Never point local work at production.** `neon checkout <branch>` rewrites `.env`, so check
    `.neon` says `dev` before running the API locally. To refresh dev from production, use Neon's
    branch reset (see the neon-postgres skill), or delete and recreate the branch.
  - **SQL from the CLI, without printing a URL:**
    `DATABASE_URL="$(npx neon@latest connection-string <branch>)" node script.mjs`.
    `psql` isn't installed. Strip `sslmode` in the script and keep `rejectUnauthorized: true`.
  - **Setup:** linked with `npx neon@latest init` (the global npm install needs sudo, so use npx).
    That added `neon.ts` and the `@neon/config` and `@neon/env` packages.
  - **Azure:** the secret `database-url` holds production's pooled URL (copied by the user from
    `.env` while it still pointed at production). The app has
    `DATABASE_URL=secretref:database-url`.
  - Verified: startup logs "(Postgres)", and a note survived a new container. Test notes were later
    deleted from production with a targeted DELETE, not a reset.
  - Free plan: 1 GB, 100 CU-hours/month, sleeps after 5 min, only 6 h of restore history.
  - Resume wording: "Drizzle ORM on Neon serverless Postgres (Sydney), with separate dev and
    production branches; API on Azure Container Apps". Don't claim Azure Database for PostgreSQL.
- **Deploying the API:** the image workflow only publishes; it doesn't deploy. Azure reused a cached
  `:latest`, so always pin the commit's tag:
  `az containerapp update -n broker-crm-api -g broker-crm --image ghcr.io/ishaanhans/broker-crm-api:sha-<full commit sha>`.
  Running on 2026-12-30: `sha-d6db10f…`, with `SECRET_VERSION=5` and `DEMO_DAILY_RESET=true`. Deploy only commits that change
  server code; the image is rebuilt when package files change too, with the same server code.
- Always check that the selected subscription is Azure for Students before creating anything; the
  user's login can also see another subscription that must not be used.

**Privacy check: done 2026-12-16 (PRIVACY.md).**
- Anthropic, checked on its own pages: API data deleted within 30 days; no training on customer
  content. `inference_geo` is "global" (default) or "us" (1.1×), with no Australian option on the
  first-party API; storage is in the US.
- The OAIC website blocks automated fetches, so the APP points in PRIVACY.md are from knowledge
  and flagged as such.
- The user chose: PRIVACY.md and in-app notices only (all data is fictional).
  - Notices: sidebar, notes, Import and New lead say "fictional data only".
  - `AiDataNote` in `src/components/ui.tsx` states what each AI feature sends.
- `inference_geo: "us"` and stronger note scrubbing are listed in PRIVACY.md under "Before real use",
  not done. Migrations run on startup,
which is fine for one replica; set max replicas to 1, or run migrations as a deploy step.

## Phase 4: sign-in and roles (done 2026-12-17)

**Identity provider: Microsoft Entra External ID** (Auth0 was the fallback; both free at this size).
- The university directory blocks app registrations (`allowedToCreateApps: false`) but allows
  creating tenants, so the app lives in its own **External ID tenant** `brokercrmdemo.onmicrosoft.com`
  ("Broker CRM Demo"), data location Australia, Go-Local off, Base tier (first 50,000 monthly users
  free), linked to the Azure for Students subscription as `Microsoft.AzureActiveDirectory/ciamDirectories`
  in resource group `broker-crm`. Tenant and client IDs are in `NOTES.local.md`.
- **Created with the CLI, not the portal:** the subscription's region policy denies `Australia`/`Asia
  Pacific` for `ciamDirectories` (it only exempts `global` and the old `b2cDirectories`). Location
  `Global` with `countryCode: AU`, `isGoLocalTenant: false` and the full `.onmicrosoft.com` name
  passed (checked first with `az deployment group validate` and the policy evaluator).
- **Admins:** the user's university account (creator) and their personal account as a guest Global
  Administrator (backup if the university account is disabled).
- **CLI:** `az login --tenant brokercrmdemo.onmicrosoft.com --allow-no-subscriptions` to manage the
  tenant (Graph). That makes it the CLI default: `az account set --subscription "Azure for Students"`
  before any Azure resource work, and check the quotaId as always.
- **Apps:** "Broker CRM API" (scope `access_as_user`, v2 tokens, identifier `api://<id>`) and "Broker CRM
  Web" (SPA, PKCE, no secret; redirects: `https://crm.ishaanhans.dev/`, the SWA default URL and `http://localhost:5173/`). Admin consent
  granted. User flow "Broker CRM sign-up and sign-in": email one-time code, collects display name.
  Created with Graph from a scratchpad script; Python here needs `cafile='/etc/ssl/cert.pem'`.
- **Gotcha:** the tenant's admin addresses (the university account and the guest admin) can't sign in to the
  app: Entra routes them to their home directory and shows a misleading `redirect_uri` error. The
  user signs in to the app with a separate address (a Gmail `+` alias, in `NOTES.local.md`), which
  is a manager via `AUTH_MANAGERS`.
  To find an account's object ID: Graph `users?$filter=identities/any(i:i/issuerAssignedId eq
  '<email, + as %2B>' and i/issuer eq 'mail')`.

**Server:**
- `server/auth.ts`: `jose` checks RS256 signature against
  `https://<tid>.ciamlogin.com/<tid>/discovery/v2.0/keys`, issuer `https://<tid>.ciamlogin.com/<tid>/v2.0`,
  audience = API client ID, `exp`, `scp` contains `access_as_user`, `oid` is a GUID.
- `server/users.ts`: table `users` (oid, display name, role manager/broker/visitor, broker name, created;
  no email). First sign-in = visitor; `AUTH_MANAGERS` are made managers on every sign-in. Managers
  see and edit roles on the Users page (`users.list`, `users.setRole`; can't change their own role).
- Scope: managers and visitors reach all leads; brokers only `leads.broker = their broker`; others'
  leads are NOT_FOUND, checked on the locked row. Reassign, import, reset and user management are
  manager-only. A broker's `create` and `ai.ask` are forced to their own broker.
- Tests (`server/auth.test.ts`, helper `server/testing.ts`) sign real tokens with a local key.

**Frontend:** `src/lib/auth.ts` (MSAL, redirect, sessionStorage; loaded lazily, so the Pages demo
never downloads it), `src/views/SignIn.tsx`, `src/views/Users.tsx`; the store has `me`, `can`
(permissions) and `signOut`. API builds without `VITE_ENTRA_*` don't sign in (for `AUTH_DISABLED`).

**Azure (2026-12-17):** the API has `ENTRA_TENANT_ID`, `ENTRA_API_CLIENT_ID`, `AUTH_MANAGERS`; GitHub
variables `ENTRA_AUTHORITY`, `ENTRA_CLIENT_ID`, `ENTRA_API_SCOPE` feed `web-deploy.yml`, which fails
without them. **Deploy order for auth changes:** API first, then the frontend; the other way round
the old API's CORS refuses the `authorization` header. Tested from a phone on mobile data: sign-up,
visitor limits and the 5-a-day AI allowance work.

## Nightly demo reset (built 2026-12-17)

- `server/demoReset.ts`, on when `DEMO_DAILY_RESET=true`. The API scales to zero, so nothing runs at
  midnight: the `signedIn` middleware calls it, and the first signed-in request of each **Sydney**
  day (`Intl`, `Australia/Sydney`, whatever the container's clock) restores a fresh sample dated from
  today before answering. `/health` and signed-out requests never trigger it.
- Table `demo_resets` (day primary key): inserting today's row (on conflict do nothing) and replacing
  the leads happen in one transaction, so concurrent requests reset once and a failed reset retries.
  The server remembers the day it checked, so later requests that day cost no query.
- Wiped: leads, their activity and AI summaries (cascades). Kept: `users`, `ai_usage`,
  `ai_user_usage`, `ai_questions`. `me` returns `dailyReset`, and the sidebar then says so.
- The first deploy with it on resets production straight away (no row for today yet).
- Tests: `server/demoReset.test.ts`. A local browser check needs a copy of `dist-server/` run from a
  scratch folder (no `.env` there), or the reset would wipe the dev branch or `server/.data`.

## Custom domain (2026-12-21)

- `ishaanhans.dev`, registered by the user at **Name.com** (GitHub Student Pack: free first year,
  then AU$36.64 a year; review before it renews in Dec 2027). DNS stays at Name.com.
- `crm.ishaanhans.dev`: a CNAME at Name.com to the SWA's default hostname. Added to `broker-crm-web`
  with `az staticwebapp hostname set --validation-method cname-delegation` (Free tier: up to 2 custom
  domains). Azure issues and renews the certificate (DigiCert/GeoTrust); nothing to buy.
- To add another address, all three must change, or sign-in or the API calls fail on it:
  1. the SWA custom domain (DNS record first);
  2. a redirect URI on "Broker CRM Web" (Graph PATCH of `spa.redirectUris`, keeping the others);
  3. the API's `ALLOWED_ORIGINS`.
- Graph changes to the tenant need an MFA sign-in with the Graph scope:
  `az login --tenant brokercrmdemo.onmicrosoft.com --allow-no-subscriptions --scope https://graph.microsoft.com//.default`
  (a plain login gave AADSTS50076). Then `az account set --subscription "Azure for Students"`.
- Tested 2026-12-21: sign-in and leads on `crm.ishaanhans.dev`; the old address still works.

## When Azure for Students ends

- It ends when the US$100 credit runs out or after 12 months. The subscription is **disabled, not
  billed**, and can be renewed each year while the user is a student.
- **Stops:** the Container Apps API and the Static Web App (and anything else in the subscription).
  Disabled subscriptions' resources are kept for a limited time, then deleted.
- **Survives:** the GitHub Pages demo, the GHCR image, the Neon data (separate account) and the code.
- **External ID tenant:** it's linked to this subscription for billing. What happens to sign-in when
  the subscription is disabled isn't documented; check then. Auth0 (no card, 25,000 users) is the
  fallback: only the issuer, key address and audience in `server/auth.ts` and the MSAL settings change.
- **Options:** upgrade to pay-as-you-go (needs a card; usage would likely stay within free grants), or
  move the API to another host and sign-in to Auth0.
- About a month before the end date, check the remaining credit (Azure portal → Subscriptions).
