# Broker CRM Demo

A lead-tracking and broker-performance CRM for insurance brokers and management. It comes with 120 generated sample leads covering a year of business, and any lead file in the same CSV format can be imported.

**Live demo:** https://ishaanhans.github.io/broker-crm/

Built with React, TypeScript and Vite, with an optional Node.js backend (tRPC and Drizzle on Postgres), using Claude (Anthropic) as the agentic coding tool.

## What it does

The CRM has two audiences, and a **"Viewing as"** switch in the sidebar moves between them:

- **Management (all brokers)** sees the whole team: pipeline health, premium written and how each broker is tracking.
- **A broker** sees only their own leads, pipeline and follow-ups.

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
- In the live demo it is **rule-based**, built from the lead's own fields in `src/lib/summary.ts`, and labelled that way in the app.

### AI client summary (API mode)
- With the API running and an Anthropic API key set, **Generate AI summary** asks Claude Haiku 5.5 for the summary, a suggested next step and up to three flags. It is tagged "AI" in the card, with a link back to the rule-based version.
- **The browser sends only the lead ID.** The server loads the lead and sends Claude only the business facts: industry, size, stage, days in stage, cover, premium, and broker notes with names, emails, phone numbers, links and the address replaced by placeholders. The server works out every figure, so the model never calculates one.
- **Every answer is checked** before it is shown: a fixed structure (checked with Zod), length limits, and every dollar amount, day count and staff count must match the lead's data. If a check fails, the model declines, or the call errors, the card keeps the rule-based summary and says why.
- **Saved and limited:** a passing answer is saved in Postgres and reused until the lead changes, and a daily limit (50 by default) caps what it can cost. Haiku 5.5 costs a fraction of a cent per summary.

### AI follow-up email draft (API mode)
- **Draft follow-up email** in the lead drawer asks Claude for an email that suits the stage: an introduction for a cold lead, a request for quote details, a quote follow-up, a cross-sell check-in for a signed client, or a pre-renewal check-in for a lost one.
- **Names never reach the model.** Claude gets the same facts as the summary and writes `{{firstName}}`, `{{businessName}}`, `{{brokerName}}` and `{{brokerageName}}`; the server fills in the real names only after the draft passes its checks.
- **Checked like the summary:** only those placeholders are allowed, there must be a greeting and sign-off, no email addresses, links or phone numbers (the model was given none, so any would be made up), and every figure must match the lead.
- The broker edits the draft, then copies it or opens it in their email app, addressed to the contact. Drafts aren't saved, so **Write another** gives a fresh one; each counts towards the same daily limit.

### Ask about the pipeline (API mode)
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
- **In the browser (the live demo):** lead changes are saved in localStorage, so the demo behaves like a working CRM without a server.
- **On the server (API mode):** leads are kept in Postgres behind the API and shared by everyone using it. On Azure that's Neon serverless Postgres in Sydney, so data survives restarts. Changes show on screen straight away and are then confirmed by the server. If the server refuses a change, for example because someone else changed the lead first, the app shows why and reloads.

The app always opens in the management view. **Reset demo data** in the sidebar loads a fresh sample and returns to the management view.

### Privacy
All data in the app is fictional, and the app says so wherever data can be entered: the sidebar, notes, Import and New lead. Each AI feature states what it sends to Claude and what Anthropic does with it. [PRIVACY.md](PRIVACY.md) covers what's stored where, exactly what goes to Claude, Anthropic's retention, how the Australian Privacy Principles would apply, and what real use would need first.

## The sample data

The 120 leads are generated by `shared/sampleLeads.ts` and are fictional: names are made up, phone numbers use the 5550 range set aside for fiction, and emails use example.com. The generator is seeded, so it gives the same leads every time, and its dates are counted back from today, so the demo never goes stale.

It aims for a realistic book of business: about a quarter signed and a quarter lost, open leads spread across the three open stages, and only a minority overdue for follow-up. Premiums scale with each client's revenue and cover type.

`data/leads.csv` is an example file to try **Import** with (`data/leads.xlsx` is the same as an Excel workbook): the same 120 leads, with their dates fixed as of 14 Dec 2026, so importing it brings back that day's data. The tests use both, and check that they import identically. `npm run sample:file` rebuilds the CSV; `scripts/make-xlsx-fixtures.py` rebuilds the workbook.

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

## How it's built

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
  db/schema.ts     Drizzle tables for leads, activities, saved AI summaries and questions, and AI usage; migrations in db/migrations
  db/client.ts     Postgres connection: PGlite locally, a real Postgres server when DATABASE_URL is set
  ai/              AI features: what is sent (facts.ts), the Claude call (model.ts), the summary and email prompts
                   and checks (summary.ts, email.ts, checks.ts), pipeline questions (questions.ts), caching and the daily limit (service.ts)
  app.ts, index.ts HTTP server with CORS, and startup
src/      The React app
  store.tsx        State and actions, saved in the browser or sent to the API
  lib/api.ts       tRPC client, typed from the server's router
  lib/metrics.ts   Pure functions for every KPI, funnel and broker stat
  lib/summary.ts   Rule-based client summary for the lead drawer
  components/      Lead drawer, stage-change and lost dialogs, shared UI
  views/           Dashboard, Pipeline, Leads, Brokers
data/leads.csv     An example file for Import, made by scripts/sample-file.ts (npm run sample:file); leads.xlsx is the same as a workbook
```

- **One set of rules.** The browser and the server both change leads through `shared/leadOps.ts`. The server is the authority; the browser applies the same rule straight away so the screen doesn't wait for the network.
- **End-to-end types.** The browser's API client takes its types from the server's router, so a changed procedure or input is a compile error rather than a runtime bug.
- **The database checks the rules too.** Postgres constraints enforce, for example, that only signed leads have a signed date, even if the app were bypassed.
- **Real Postgres everywhere.** Local runs and tests use PGlite, which is Postgres compiled to WebAssembly and running inside Node, so nothing needs installing and the tests run the real migrations and SQL.

## Run it locally

```bash
npm install
npm run dev          # the app in browser-only mode: http://localhost:5173
npm test             # all 122 tests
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

The API reads these optional settings: `PORT` (default 3001), `DATABASE_URL` (a Postgres connection string; without it PGlite is used), `DATABASE_SSL` (TLS with a checked certificate is on for `DATABASE_URL`; `false` turns it off for a local Postgres without TLS), `ALLOWED_ORIGINS` (sites allowed to call it from a browser; default the dev server), `ANTHROPIC_API_KEY` (turns on the AI features), `AI_DAILY_LIMIT` (default 50) and `BROKERAGE_NAME` (the brokerage named in email drafts; default "Example Insurance Brokers"). Locally, put secrets in a `.env` file in the project root, which git ignores. Never give a secret a `VITE_` prefix: Vite builds those into the browser bundle. After changing `server/db/schema.ts`, run `npm run db:generate` to create the migration.

For production, `npm run build:server` bundles the API into plain JavaScript in `dist-server/`, and `npm run start:server` runs it with `node`, so the server needs only production packages (`npm ci --omit=dev`). The `Dockerfile` does the same in a container image, listening on port 8080, with no secrets inside it. A GitHub Actions workflow (`api-image.yml`) runs the type check and tests, builds the image, checks that it starts and answers `/health`, and publishes it to `ghcr.io/ishaanhans/broker-crm-api`. The Azure API runs that image on Container Apps, pinned to a commit's `sha-` tag, with its database on Neon (serverless Postgres, AWS Sydney). Local development uses a separate Neon `dev` branch, so testing on a laptop never touches the live data. Another workflow (`web-deploy.yml`) builds the app in API mode and deploys it to Azure Static Web Apps. It signs in to Azure with OIDC as a managed identity that can change only that site, so no Azure password or key is stored in GitHub.

The API has no sign-in yet, so anyone who can reach it can change any lead. It is for local use until Microsoft sign-in is added.

## Deploy

**GitHub Pages:** push to `main`, then in the repo go to **Settings → Pages → Source: GitHub Actions**. The included workflow tests, builds and publishes the site in browser-only mode.

**Vercel:** import the repo. It detects Vite automatically (build `npm run build`, output `dist`).

## How I built this

I built the first version with Claude in the Claude app, then continued in **Claude Code** for later changes: the insurance type filter, polish fixes, the client summary, the generated data and CSV import, the Lost stage, the backend and these README updates. Claude wrote most of the code. My role was deciding what to build, reviewing the result and directing changes.

**The first version.** I gave Claude a brief for the CRM and the lead file. The file was named leads.csv but was actually an Excel workbook, so the first step was converting it to CSV and JSON and checking data quality: all 100 Lead IDs are unique, every Signed lead has a signed date, cover type and premium, and only Quote Sent and Signed leads carry a premium. We chose React and TypeScript, and kept every metric as a pure function in metrics.ts with Vitest tests, so the numbers could be checked separately from the UI. The first version was reviewed in a browser at desktop and phone width. That review caught a CSS issue that broke the filter layout, and showed that marking every overdue card in red made the pipeline unreadable, so the stale styling was toned down. Later I decided to keep the client summary rule-based rather than calling the Claude API, because the demo is a static site and an API key in the browser would be exposed.

**How I worked after that**
- **One change at a time, with clear requirements.** For example, the client summary came with its revenue bands, cover rules, flag examples, the label it had to carry, and the tests it needed.
- **Tests and build before every commit.** There are 122 tests: the metrics, the client summary, the sample data, CSV and Excel import, saved data, the API, which is tested against a real in-memory Postgres and over real HTTP with the browser's own client, and the AI summary, email draft and pipeline questions, tested with a fake model so the tests cost nothing. One of them checks that no name, email, phone number or address reaches the model, even from a note.
- **Reviewing the diff, then a commit per change.** The git history shows each feature and fix separately.
- **Checking in a real browser, not just in code.** I took screenshots of the running app at desktop and phone width (390px) with headless Chrome, checked every page for content running off the screen, and drove the app against the API, including a change refused by the server and the API being down.

**What reviewing caught**
- **A duplicated warning.** The client summary repeated the "Next step" box's overdue warning, so I removed it from the summary. Removing it would have left an overdue quote labelled "within the follow-up window", so that line is now neutral, and a test covers it.
- **A mobile layout bug.** The phone-width check found the lower dashboard cards spilling past the screen edge. It was a CSS grid with no column size on small screens, fixed in two lines.
- **Problems that only appear in a broker's view,** which has fewer leads. These were funnel labels overflowing narrow bars, and a monthly chart that skipped empty months instead of showing zeros.
- **A confusing saved setting.** Coming back to the demo, I only saw one broker's leads, because the "Viewing as" choice was being saved with the data. It now always opens in the management view, and Reset demo data returns to it too.
- **Unrealistic data.** With no way to lose a lead, every unsigned lead had to be recent, so the first generated sample showed a spike of new leads in the last two months. Adding the Lost stage let the sample cover a full year.
- **Small polish:** "1 policies", a stray space in `Showing only <broker>'s leads`, and a lost lead's drawer showing the same date twice.

**Decisions I made**
- **The metric definitions and follow-up limits are my assumptions,** listed in the table above, so they can be challenged and tuned.
- **The live demo stays browser-only.** It runs without a server, so it can't be broken or filled with junk by visitors, while the API version runs locally until it has sign-in.

## What I'd build next

- **Deploy the API to Azure** with Azure Database for PostgreSQL and secrets in Azure Key Vault, deployed by GitHub Actions.
- **Microsoft 365 sign-in** (Entra ID) and role-based access, so brokers only see their own book and the API is safe to put online.
- **Notes on the AI features:**
  - **Why the live demo's summary is rule-based:** the live demo is a static site with no server. Calling the Claude API from the browser would expose the API key to anyone who opens the developer tools, so it uses rules instead and says so.
  - **Before the AI features go online:** the API key moves to Azure Key Vault; sign-in lets the server check the broker may see the lead, and turns the daily limit into a per-user one; and check the API provider's data retention and processing location, and the Australian Privacy Act rules on sending personal information overseas.
- **Renewal tracking** for signed policies.
