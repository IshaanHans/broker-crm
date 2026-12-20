# Broker CRM

A lead-tracking and broker-performance CRM for Australian insurance brokerages. Managers see pipeline health, premium written and how each broker is tracking; brokers see their own leads and follow-ups. It runs on a typed Node.js API with Postgres, adds AI features built on the Claude API whose answers are checked before they are shown, and is deployed to Azure with GitHub Actions.

**Full app on Azure:** https://crm.ishaanhans.dev/ (sign up with an email one-time code; AI features included, 5 AI requests a day as a visitor; fictional data, reset nightly)

**Quick demo:** https://ishaanhans.github.io/broker-crm/ (browser-only, 120 fictional sample leads, no sign-up, no AI)

The full version, with the API, Postgres and the AI features, runs on Azure behind Microsoft Entra sign-in. Anyone can create an account and explore it as a visitor; managers and brokers get their own access, enforced by the server. The first visit after a quiet spell can take a minute or two while the API starts up.

![Broker CRM demo: the dashboard, an AI answer about the pipeline, dragging a lead to Quote Sent, an AI client summary, and dark mode](docs/demo.gif)

## Tech stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS v4
- **API:** Node.js, tRPC v11, Zod, Drizzle ORM
- **Sign-in:** Microsoft Entra External ID (MSAL in the browser, tokens checked on the server with `jose`)
- **Database:** Neon serverless Postgres (AWS Sydney), with PGlite (Postgres in WebAssembly) for local runs and tests
- **AI:** Claude API (Claude Haiku 5.5) through the Anthropic TypeScript SDK, server-side only
- **Hosting:** Azure Container Apps (API), Azure Static Web Apps (frontend), GitHub Pages (public demo)
- **CI/CD:** GitHub Actions, with OIDC sign-in to Azure and container images on GitHub's registry
- **Testing:** Vitest (160 tests)

## Highlights

- **AI features with guardrails.** A client summary, a follow-up email draft and plain-English questions about the pipeline. Every answer is checked before it's shown (structure, length, and every dollar amount and day count must match the lead's data), with a fallback when a check fails. The model never receives names, emails, phone numbers or addresses, and a test proves it.
- **Sign-in and roles enforced on the server.** Every API call carries an Entra access token whose signature, issuer, audience, expiry and scope are checked. Brokers can only reach their own leads (another broker's lead is simply "not found"), only managers can import, reset, reassign or change roles, and every rule is tested on every route.
- **End-to-end types.** The browser's API client is typed from the server's tRPC router, so a changed procedure or input is a compile error, not a runtime bug. Every input is validated with Zod.
- **One set of business rules.** Browser and server change leads through the same `shared/leadOps.ts`. The server is the authority, rows are locked in a transaction, and Postgres check constraints enforce key rules again.
- **160 tests** cover the metrics, CSV and Excel import, sign-in and role checks (with real signed test tokens), the API (against real in-memory Postgres and over real HTTP) and the AI features (with a fake model, so tests cost nothing).
- **Secure CI/CD.** GitHub Actions signs in to Azure with OIDC as a managed identity that can change only the frontend site, so no Azure password or key is stored in GitHub. The API image contains no secrets; the Claude API key is an encrypted Container Apps secret.
- **Cost controls.** The API scales to zero, hosting and sign-in run on free tiers, and a budget alert watches the subscription. Each person has a daily AI allowance by role, under an overall daily cap, both taken in one Postgres transaction. AI calls use low effort with token and time limits, and summaries and pipeline questions are cached so repeats are free.

## Architecture

```mermaid
flowchart LR
    U["User's browser"] -->|"loads the app"| SWA["Azure Static Web Apps<br/>React app"]
    U -->|"signs in (email code)"| ENTRA["Microsoft Entra<br/>External ID"]
    U -->|"tRPC over HTTPS<br/>with access token"| API["Azure Container Apps<br/>Node.js API"]
    API -.->|"checks token signature"| ENTRA
    API -->|"Drizzle, TLS"| DB[("Neon Postgres<br/>Sydney")]
    API -->|"facts only, no contact details"| AI["Claude API<br/>Haiku 5.5"]
    GH["GitHub Actions"] -->|"build and deploy (OIDC)"| SWA
    GH -->|"publish image"| GHCR["GitHub Container Registry"]
    GHCR -->|"commit-pinned image"| API
```

The browser loads the app from Static Web Apps, signs in with Entra, then calls the API directly with an access token. The API checks the token against Entra's published keys and decides what the user may do from its own users table. It runs a container image built and tested by GitHub Actions, pinned to the commit it was built from.

There are three versions of the app:

| | Public demo | Azure | Local |
| --- | --- | --- | --- |
| Where | GitHub Pages | Static Web Apps + Container Apps | Your machine (`npm run dev:all`) |
| Data | Your browser (localStorage) | Neon Postgres, `production` branch | PGlite on disk, or a separate Neon `dev` branch |
| Client summary | Rule-based | AI (Claude), with a rule-based fallback | AI if an API key is set, otherwise rule-based |
| Who can use it | Anyone, no account | Anyone who signs in (new accounts are visitors) | You |

## What it does

The CRM has two audiences, and a **"Viewing as"** switch in the sidebar moves between them:

- **Management (all brokers)** sees the whole team: pipeline health, premium written and how each broker is tracking.
- **A broker** sees only their own leads, pipeline and follow-ups.

### Sign-in and roles (Azure version)
- **Sign in or create an account** with an email address and a one-time code (Microsoft Entra External ID); there's no password. The sidebar shows who's signed in, their role and **Sign out**.
- **Visitors** (every new account) can explore and change the demo leads and try 5 AI requests a day, but can't import, reset, reassign or manage users.
- **Brokers** are locked to their own leads, in the screens and on the server: lists, stage changes, notes, new leads, AI summaries, email drafts and pipeline answers all cover only their book. 20 AI requests a day.
- **Managers** see everything, and a **Users** page lets them make someone a broker (linked to a broker name), a manager or a visitor. 50 AI requests a day.
- **The demo leads reset every night** (Sydney time), so one visitor's changes don't stay for the next. Accounts and AI allowances are kept.
- All of this is enforced by the API on every request; the screens only hide what the server would refuse. The public demo has no accounts and works as before.

### Dashboard
- KPIs: total leads, signed, bound premium, open quoted premium, average days to sign, and leads needing follow-up.
- **Pipeline funnel**: how many leads reached each stage, the conversion between stages, and how many were lost at each stage.
- **Leads created vs signed** by month.
- **Broker performance** table: leads, signed, conversion, bound premium, open quotes, days to sign and overdue follow-ups.
- **Follow up first**: overdue leads, with open quotes (premium at risk) listed first.
- Bound premium by cover type, and top industries by premium.

### Pipeline
- Kanban board across the four stages (Cold → Outbound Sent → Quote Sent → Signed).
- **Drag and drop** to move a lead. Moving to *Quote Sent* asks for the cover type and quoted premium. Moving to *Signed* asks you to confirm the bound premium, pre-filled from the quote.
- While you drag an open lead, a drop zone appears for marking it **lost**.
- Column totals for quoted and bound premium, days in stage on every card, search, broker filter, a "Needs follow-up" toggle and a link to the lost leads.

### Leads
- A searchable, sortable table with filters for stage, broker, state, industry, insurance type and follow-up status.
- Filters live in the URL, so dashboard tiles and rows link straight to a filtered list.
- **Lead detail drawer**: contact details (click to email or call), business and policy details, a stage stepper, a suggested next step, broker reassignment, and notes with an activity log.
- **New lead** form, **Export CSV** of the current filtered view, and **Import** from a CSV or an Excel workbook (.xlsx). The import shows how many leads the file holds and lists any rows it will skip, with the reason, before replacing the data.
- **Excel files are converted in the browser** (`shared/xlsx.ts`, no library): the first visible sheet becomes CSV, with dates as YYYY-MM-DD whatever their display format, and numbers without Excel's floating-point noise. Files are recognised by their contents, so an Excel file named .csv still works. An old .xls, a password-protected workbook or an Apple Numbers file gets a message saying how to save it instead.
- **Dates typed as text** are read day first, as in Australia: `15/01/2026`, `5/1/2026` (5 January), `15-01-2026` or `15.01.2026`, as well as `2026-01-15`, in CSV and Excel files alike. A time after the date is ignored. Two-digit years and dates that don't exist are reported rather than guessed.

### Lost leads
- An open lead can be marked **Lost** from its drawer or by dragging it to the drop zone, with a reason: no response, price, went with another broker, already covered, or not a fit.
- A lost lead keeps the stage it was lost at, so the funnel counts it up to that stage and a lost quote counts against the quote win rate.
- Lost leads leave the pipeline board but stay in the data, filterable on the Leads page. Picking a stage in the drawer reopens one.
- Signed leads can't be marked lost: a client who leaves after signing is a cancellation, not a lost lead.

### Client summary
- At the top of every lead's drawer: a two-sentence summary of the client and where the lead stands, the revenue band (Micro under $250k, Small $250k–$2M, Medium $2M–$10M, Large $10M+), the covers that suit the industry (marked as held, quoted or suggested), and short flags such as "High-value prospect", "Cross-sell" or, for a client lost to existing cover, "Win-back". Overdue follow-ups are left to the drawer's "Next step" box, so the warning isn't shown twice.
- In the public demo it is **rule-based**, built from the lead's own fields in `src/lib/summary.ts`, and labelled that way in the app. The demo is a static site, and calling the Claude API from the browser would expose the API key.

### AI client summary (with the API)
- With the API running and an Anthropic API key set, **Generate AI summary** asks Claude Haiku 5.5 for the summary, a suggested next step and up to three flags. It is tagged "AI" in the card, with a link back to the rule-based version.
- **The browser sends only the lead ID.** The server loads the lead and sends Claude only the business facts: industry, size, stage, days in stage, cover, premium, and broker notes with names, emails, phone numbers, links and the address replaced by placeholders. The server works out every figure, so the model never calculates one.
- **Every answer is checked** before it is shown: a fixed structure (checked with Zod), length limits, and every dollar amount, day count and staff count must match the lead's data. If a check fails, the model declines, or the call errors, the card keeps the rule-based summary and says why.
- **Saved and limited:** a passing answer is saved in Postgres and reused until the lead changes. Each person's daily allowance (by role) and an overall daily limit (50 by default) cap what it can cost. Haiku 5.5 costs a fraction of a cent per summary.

### AI follow-up email draft (with the API)
- **Draft follow-up email** in the lead drawer asks Claude for an email that suits the stage: an introduction for a cold lead, a request for quote details, a quote follow-up, a cross-sell check-in for a signed client, or a pre-renewal check-in for a lost one.
- **Names never reach the model.** Claude gets the same facts as the summary and writes `{{firstName}}`, `{{businessName}}`, `{{brokerName}}` and `{{brokerageName}}`; the server fills in the real names only after the draft passes its checks.
- **Checked like the summary:** only those placeholders are allowed, there must be a greeting and sign-off, no email addresses, links or phone numbers (the model was given none, so any would be made up), and every figure must match the lead.
- The broker edits the draft, then copies it or opens it in their email app, addressed to the contact. Drafts aren't saved, so **Write another** gives a fresh one; each counts towards the same daily limit.

### Ask about the pipeline (with the API)
- A question box on the dashboard answers things like "Which broker has the best quote win rate?", "Why are we losing leads?" or "Biggest open quotes that are overdue", as a single figure, a ranked breakdown, or a list of leads that open in the drawer.
- **Claude never sees a lead or writes a figure.** It gets only the question, today's date and the allowed filter values, and turns the question into a structured query (metric, filters, grouping). The server checks the query and runs it on the current data with the same calculations as the dashboard.
- **The answer shows how the question was read** ("Stage: Quote Sent", "Overdue for follow-up", "Signed since 1 Jan 2026"), written by the server from the query, so a misreading is easy to spot. Questions the data can't answer, such as claims, get a plain "can't answer that".
- In a broker's view, answers cover only that broker's leads. The same question asked again on the same day reuses the saved query, so it doesn't count towards the daily limit.

### Brokers
- A card per broker, ranked by bound premium: stage mix, conversion versus the team average, open quotes, average premium, days to sign, quote win rate and follow-ups.
- Jump to a broker's leads, or switch into their view.

### Light and dark mode
- A **Theme** switch in the sidebar: Light, Dark, or Auto, which follows the device's setting and changes with it. The choice is remembered in the browser.
- Every colour is a theme token in `src/index.css`, and dark mode swaps the token values, so components need no dark-specific styles. A small script in `index.html` applies the saved theme before the app loads, so a dark page doesn't flash white.

### Where the data is kept
- **In the browser (the public demo):** lead changes are saved in localStorage, so the demo behaves like a working CRM without a server.
- **On the server (with the API):** leads are kept in Postgres behind the API and shared by everyone using it. On Azure that's Neon serverless Postgres in Sydney, so data survives restarts. Changes show on screen straight away and are then confirmed by the server. If the server refuses a change, for example because someone else changed the lead first, the app shows why and reloads.

The app always opens in the management view. **Reset demo data** in the sidebar loads a fresh sample and returns to the management view (on Azure, only managers have it). On Azure the leads are also reset every night (Sydney time), keeping accounts and AI allowances.

### Privacy
All data in the app is fictional, and the app says so wherever data can be entered: the sidebar, notes, Import and New lead. Each AI feature states what it sends to Claude and what Anthropic does with it. [PRIVACY.md](PRIVACY.md) covers what's stored where, exactly what goes to Claude, Anthropic's retention, how the Australian Privacy Principles would apply, and what real use would need first.

## Definitions and assumptions

| Metric | Definition |
| --- | --- |
| Bound premium | Sum of premium on **Signed** leads |
| Open quotes | Sum of premium on **Quote Sent** leads (quoted, not yet won) |
| Conversion | Signed ÷ all leads |
| Quote win rate | Signed ÷ every lead that got a quote (Signed + Quote Sent + lost after a quote) |
| Days to sign | Signed Date − Date Created |
| Funnel | Assumes leads move through the stages in order, so a signed lead has also been contacted and quoted. A lost lead counts up to the stage it was lost at |
| Open leads | Cold, Outbound Sent and Quote Sent (not Signed or Lost) |
| Needs follow-up | An open lead whose days since the last status change exceed a stage limit: Cold 30, Outbound Sent 21, Quote Sent 14 (quotes go stale fastest because premium is at risk) |

These definitions and follow-up limits are my assumptions, listed here so they can be challenged and tuned.

## The sample data

The 120 leads are generated by `shared/sampleLeads.ts` and are fictional: names are made up, phone numbers use the 5550 range set aside for fiction, and emails use example.com. The generator is seeded, so it gives the same leads every time, and its dates are counted back from today, so the demo never goes stale.

It aims for a realistic book of business: about a quarter signed and a quarter lost, open leads spread across the three open stages, and only a minority overdue for follow-up. Premiums scale with each client's revenue and cover type.

`data/leads.csv` is an example file to try **Import** with (`data/leads.xlsx` is the same as an Excel workbook): the same 120 leads, with their dates fixed as of 14 Dec 2026, so importing it brings back that day's data. The tests use both, and check that they import identically. `npm run sample:file` rebuilds the CSV; `scripts/make-xlsx-fixtures.py` rebuilds the workbook.

## Run it locally

```bash
npm install
npm run dev          # the app in browser-only mode: http://localhost:5173
npm test             # all 160 tests
npm run build        # production build in dist/
```

With the API:

```bash
npm run dev:all      # the API and the app together: open http://localhost:5173 (Ctrl+C stops both)
```

If port 3001 or 5173 is already in use, for example by a copy you started in another terminal, it says so and stops, without touching the database. Stop the other copy and run it again.

Or run them separately, in two terminals:

```bash
npm run dev:server   # the API on http://localhost:3001, data kept in server/.data
npm run dev:api      # the app, connected to the API: http://localhost:5173
```

The API needs sign-in settings: `ENTRA_TENANT_ID` and `ENTRA_API_CLIENT_ID` (the External ID tenant and the API's app registration), and `AUTH_MANAGERS` (comma-separated Entra object IDs of managers). Without them it refuses to start; `AUTH_DISABLED=true` runs without sign-in as a single local manager, for local development only, and is refused in production. The app's sign-in settings (`VITE_ENTRA_AUTHORITY`, `VITE_ENTRA_CLIENT_ID`, `VITE_ENTRA_API_SCOPE`) go in a git-ignored `.env.api.local`; none of these are secrets.

It also reads these optional settings: `PORT` (default 3001), `DATABASE_URL` (a Postgres connection string; without it PGlite is used), `DATABASE_SSL` (TLS with a checked certificate is on for `DATABASE_URL`; `false` turns it off for a local Postgres without TLS), `ALLOWED_ORIGINS` (sites allowed to call it from a browser; default the dev server), `ANTHROPIC_API_KEY` (turns on the AI features), `AI_DAILY_LIMIT` (the overall daily limit, default 50), `DEMO_DAILY_RESET` (`true` puts the leads back to the sample on the first signed-in request of each Sydney day; off by default, so local data is kept) and `BROKERAGE_NAME` (the brokerage named in email drafts; default "Example Insurance Brokers"). Locally, put secrets in a `.env` file in the project root, which git ignores. Never give a secret a `VITE_` prefix: Vite builds those into the browser bundle. After changing `server/db/schema.ts`, run `npm run db:generate` to create the migration.

## Deployment

Three GitHub Actions workflows run on pushes to `main`:

- **`deploy.yml`** runs the tests and build, then publishes the browser-only demo to GitHub Pages.
- **`api-image.yml`** runs when server code changes. It type-checks and tests, builds the `Dockerfile`, starts the image and checks that it answers `/health` and refuses a request without a token, then publishes it to GitHub Container Registry tagged with the commit. The image runs plain JavaScript bundled by esbuild (`npm run build:server`), has only production packages, runs as a non-root user and contains no secrets.
- **`web-deploy.yml`** runs when the app changes. It tests, builds the app in API mode with the sign-in settings from repository variables, checks that no server code or secrets ended up in the bundle, then deploys to Azure Static Web Apps. It signs in to Azure with OIDC as a managed identity that can change only that site, so GitHub stores no Azure password or key.

On Azure, the API runs on Container Apps (Consumption plan, scaling to zero) using an image pinned to a commit's `sha-` tag, so what runs is exactly what was tested. The frontend is served at `crm.ishaanhans.dev`, a custom domain on Static Web Apps with a free, automatically renewed HTTPS certificate. Every request except the health check needs a valid sign-in token, and CORS allows only the app's own site. The Claude API key and the database URL are encrypted Container Apps secrets, never in code, the image or CI. Data is on Neon serverless Postgres in Sydney; local development uses a separate Neon `dev` branch, so testing on a laptop never touches the live data.

## Project structure

```
shared/   Code used by both the browser and the server
  types.ts, dates.ts, industries.ts   Lead types, stages, date helpers, covers by industry
  leadOps.ts       The rules for changing a lead: moving stages, losing, reassigning, creating
  csv.ts           CSV import and export
  xlsx.ts          Reads an Excel workbook's first sheet, for import
  sampleLeads.ts   The sample data generator
server/   The API (Node.js)
  router.ts        tRPC procedures, with every input checked by Zod
  leads.ts         Reading and saving leads in a transaction, with the activity log
  db/schema.ts     Drizzle tables for leads, activities, users and roles, saved AI summaries and questions, AI usage and demo resets; migrations in db/migrations
  db/client.ts     Postgres connection: PGlite locally, a real Postgres server when DATABASE_URL is set
  ai/              AI features: what is sent (facts.ts), the Claude call (model.ts), the summary and email prompts
                   and checks (summary.ts, email.ts, checks.ts), pipeline questions (questions.ts), caching and the daily limit (service.ts)
  auth.ts          Checks access tokens: signature against Entra's keys, issuer, audience, expiry, scope
  users.ts         Users and roles, and which leads each role may reach
  demoReset.ts     The nightly demo reset: the first signed-in request of each Sydney day restores the sample
  app.ts, index.ts HTTP server with sign-in and CORS, and startup
src/      The React app
  store.tsx        State and actions, saved in the browser or sent to the API
  lib/api.ts       tRPC client, typed from the server's router, sending the access token
  lib/auth.ts      Sign-in with MSAL (API builds only)
  lib/metrics.ts   Pure functions for every KPI, funnel and broker stat
  lib/summary.ts   Rule-based client summary for the lead drawer
  components/      Lead drawer, stage-change and lost dialogs, shared UI
  views/           Dashboard, Pipeline, Leads, Brokers, Users (managers), SignIn
scripts/  Sample file generator, Excel test fixtures, the API bundler
Dockerfile         The API's container image
data/leads.csv     An example file for Import, made by scripts/sample-file.ts (npm run sample:file); leads.xlsx is the same as a workbook
```

- **Real Postgres everywhere.** Local runs and tests use PGlite, which is Postgres compiled to WebAssembly and running inside Node, so nothing needs installing and the tests run the real migrations and SQL. Azure uses Neon.
- **The database checks the rules too.** Postgres constraints enforce, for example, that only signed leads have a signed date, even if the app were bypassed.

## How I built this

I built this with Claude as my coding partner, first in the Claude app and then in **Claude Code**. Claude wrote most of the code. My role was deciding what to build, setting the requirements, reviewing the result and directing changes. I kept every metric as a pure function in `metrics.ts` with tests, so the numbers could be checked separately from the UI.

**How I worked**
- **One change at a time, with clear requirements.** For example, the client summary came with its revenue bands, cover rules, flag examples, the label it had to carry, and the tests it needed.
- **Tests and build before every commit.** There are 160 tests: the metrics, the client summary, the sample data, CSV and Excel import, saved data, sign-in and every role on every route (with real signed test tokens: expired, forged, wrong audience, wrong scope), the nightly reset (once a day even with requests at once; accounts and AI usage kept), the API, which is tested against a real in-memory Postgres and over real HTTP with the browser's own client, and the AI summary, email draft and pipeline questions, tested with a fake model so the tests cost nothing. One of them checks that no name, email, phone number or address reaches the model, even from a note.
- **Reviewing the diff, then a commit per change.** The git history shows each feature and fix separately.
- **Checking in a real browser, not just in code.** I took screenshots of the running app at desktop and phone width (390px), in light and dark mode, with headless Chrome, checked every page for content running off the screen, and drove the app against the API, including a change refused by the server and the API being down.
- **Checking costs before spending.** Every Azure service was priced before it was created, and real AI calls were counted and approved before they ran.

**What reviewing caught**
- **Overdue styling that hid the pipeline.** Marking every overdue card in red made the board unreadable, so the styling was toned down.
- **A duplicated warning.** The client summary repeated the "Next step" box's overdue warning, so I removed it from the summary. Removing it would have left an overdue quote labelled "within the follow-up window", so that line is now neutral, and a test covers it.
- **Layout bugs.** The browser check found a CSS issue that broke the filter layout, and at phone width the lower dashboard cards spilled past the screen edge (a CSS grid with no column size on small screens, fixed in two lines).
- **Problems that only appear in a broker's view,** which has fewer leads. These were funnel labels overflowing narrow bars, and a monthly chart that skipped empty months instead of showing zeros.
- **A confusing saved setting.** Coming back to the demo, I only saw one broker's leads, because the "Viewing as" choice was being saved with the data. It now always opens in the management view, and Reset demo data returns to it too.
- **Unrealistic data.** With no way to lose a lead, every unsigned lead had to be recent, so the first generated sample showed a spike of new leads in the last two months. Adding the Lost stage let the sample cover a full year.
- **Tests that passed for the wrong reason.** The first "wrong audience" and "wrong issuer" token tests passed tokens that were actually valid, because the test helper set the right values after the overrides. They failed to fail, which is how it was caught; the helper was fixed before the checks were trusted.
- **A stale container image.** Azure kept running a cached `latest` image after an update, so deployments now pin the exact commit's image tag.
- **Small polish:** "1 policies", a stray space in `Showing only <broker>'s leads`, and a lost lead's drawer showing the same date twice.

**Decisions I made**
- **The public demo stays browser-only.** It runs without a server, so visitors can't break it or fill it with junk, and no API key is exposed.
- **Neon instead of Azure Database for PostgreSQL, for now.** Azure's smallest Postgres server would cost about US$23 a month on a student subscription; Neon's free plan in Sydney costs nothing and has separate dev and production branches.
- **Entra External ID over Auth0.** Both are free at this size. Entra fits the rest of the Azure stack, and a university directory that blocks app registrations was worked around with a separate External ID tenant. Roles live in the app's own database either way, so the provider only proves who someone is.
- **An IP restriction until sign-in existed.** Before sign-in was added, Azure's ingress rules let only the owner reach the API, because CORS alone is not authentication. It was removed only after the API refused unsigned requests.
- **Open sign-up as visitors, not a shared demo password.** A password printed on a resume gets passed around and mixes everyone under one identity; separate accounts keep per-person AI limits meaningful.

## What I'd build next

- **Self-service account deletion** and automatic removal of inactive visitor accounts.
- **Moving the API key to Azure Key Vault,** read by the container app through a managed identity.
- **Azure Database for PostgreSQL** for real use, for backups and support beyond Neon's free plan.
- **Renewal tracking** for signed policies.
