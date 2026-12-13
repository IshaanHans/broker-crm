# Broker CRM Demo

A lead-tracking and broker-performance CRM built from the 100-lead sample file for the SRG Australia Full-Stack AI Developer Intern take-home task.

**Live demo:** https://ishaanhans.github.io/broker-crm/

Built with React, TypeScript and Vite, using Claude (Anthropic) as the agentic coding tool.

## What it does

The CRM has two audiences, and a **"Viewing as"** switch in the sidebar moves between them:

- **Management (all brokers)** sees the whole team: pipeline health, premium written and how each broker is tracking.
- **A broker** sees only their own leads, pipeline and follow-ups.

### Dashboard
- KPIs: total leads, signed, bound premium, open quoted premium, average days to sign, and leads needing follow-up.
- **Pipeline funnel**: how many leads reached each stage and the conversion between stages.
- **Leads created vs signed** by month.
- **Broker performance** table: leads, signed, conversion, bound premium, open quotes, days to sign and overdue follow-ups.
- **Follow up first**: overdue leads, with open quotes (premium at risk) listed first.
- Bound premium by cover type, and top industries by premium.

### Pipeline
- Kanban board across the four stages (Cold → Outbound Sent → Quote Sent → Signed).
- **Drag and drop** to move a lead. Moving to *Quote Sent* asks for the cover type and quoted premium. Moving to *Signed* asks you to confirm the bound premium, pre-filled from the quote.
- Column totals for quoted and bound premium, days in stage on every card, search, broker filter and a "Needs follow-up" toggle.

### Leads
- A searchable, sortable table with filters for stage, broker, state, industry, insurance type and follow-up status.
- Filters live in the URL, so dashboard tiles and rows link straight to a filtered list.
- **Lead detail drawer**: contact details (click to email or call), business and policy details, a stage stepper, a suggested next step, broker reassignment, and notes with an activity log.
- **New lead** form and **Export CSV** of the current filtered view.

### Client summary
- At the top of every lead's drawer: a two-sentence summary of the client and where the lead stands, the revenue band (Micro under $250k, Small $250k–$2M, Medium $2M–$10M, Large $10M+), the covers that suit the industry (marked as held, quoted or suggested), and short flags such as "High-value prospect" or "Cross-sell". Overdue follow-ups are left to the drawer's "Next step" box, so the warning isn't shown twice.
- It is **rule-based**, built from the lead's own fields in `src/lib/summary.ts`, and labelled that way in the app. No AI or API calls are made.

### Brokers
- A card per broker, ranked by bound premium: stage mix, conversion versus the team average, open quotes, average premium, days to sign, quote win rate and follow-ups.
- Jump to a broker's leads, or switch into their view.

Lead changes (moves, notes, new leads, reassignments) are saved in the browser (localStorage), so the demo behaves like a working CRM. The app always opens in the management view. **Reset demo data** in the sidebar restores the original file and returns to the management view.

## Definitions and assumptions

| Metric | Definition |
| --- | --- |
| Bound premium | Sum of premium on **Signed** leads |
| Open quotes | Sum of premium on **Quote Sent** leads (quoted, not yet won) |
| Conversion | Signed ÷ all leads |
| Quote win rate | Signed ÷ (Signed + Quote Sent) |
| Days to sign | Signed Date − Date Created |
| Funnel | Assumes leads move through the stages in order, so a signed lead has also been contacted and quoted |
| Needs follow-up | Days since the last status change exceed a stage limit: Cold 30, Outbound Sent 21, Quote Sent 14 (quotes go stale fastest because premium is at risk) |

Data notes from reviewing the file: all 100 Lead IDs are unique, every Signed lead has a signed date, cover type and premium, and the 16 Quote Sent leads carry a quoted premium. Cold and Outbound Sent leads have no premium yet.

## Project structure

```
src/
  data/leads.json        Lead data converted from data/leads.csv
  types.ts               Lead and stage types
  store.tsx              State (useReducer), actions and localStorage persistence
  store.test.ts          Vitest tests for saving, loading and reset
  lib/metrics.ts         Pure functions for every KPI, funnel and broker stat
  lib/metrics.test.ts    Vitest tests for the metrics
  lib/summary.ts         Rule-based client summary for the lead drawer
  lib/summary.test.ts    Vitest tests for the client summary
  components/            Lead drawer, stage-change dialog, shared UI
  views/                 Dashboard, Pipeline, Leads, Brokers
```

Metrics are pure functions kept separate from the UI, so they are easy to test and could move to an API later.

## Run it locally

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # all tests (metrics, client summary and saved data)
npm run build    # production build in dist/
```

## Deploy

**GitHub Pages:** push to `main`, then in the repo go to **Settings → Pages → Source: GitHub Actions**. The included workflow tests, builds and publishes the site.

**Vercel:** import the repo. It detects Vite automatically (build `npm run build`, output `dist`).

## How I built this

I built the first version with Claude in the Claude app, then continued in **Claude Code** for later changes: the insurance type filter, polish fixes, the client summary and these README updates. Claude wrote most of the code. My role was deciding what to build, reviewing the result and directing changes.

**The first version.** I gave Claude the task brief and the lead file. The file was named leads.csv but was actually an Excel workbook, so the first step was converting it to CSV and JSON and checking data quality: all 100 Lead IDs are unique, every Signed lead has a signed date, cover type and premium, and only Quote Sent and Signed leads carry a premium. We chose React and TypeScript to match the stack SRG uses for LUMOS, and kept every metric as a pure function in metrics.ts with Vitest tests, so the numbers could be checked separately from the UI. The first version was reviewed in a browser at desktop and phone width. That review caught a CSS issue that broke the filter layout, and showed that marking every overdue card in red made the pipeline unreadable, so the stale styling was toned down. Later I decided to keep the client summary rule-based rather than calling the Claude API, because the demo is a static site and an API key in the browser would be exposed.

**How I worked after that**
- **One change at a time, with clear requirements.** For example, the client summary came with its revenue bands, cover rules, flag examples, the label it had to carry, and the tests it needed.
- **Tests and build before every commit.** The metrics and the client summary are pure functions with Vitest tests, including revenue band boundaries and every lead in the sample data. There are 30 tests in total.
- **Reviewing the diff, then a commit per change.** The git history shows each feature and fix separately.
- **Checking in a real browser, not just in code.** I took screenshots of the running app at desktop and phone width (390px) with headless Chrome, and checked every page for content running off the screen.

**What reviewing caught**
- **A duplicated warning.** The client summary repeated the "Next step" box's overdue warning, so I removed it from the summary. Removing it would have left an overdue quote labelled "within the follow-up window", so that line is now neutral, and a test covers it.
- **A mobile layout bug.** The phone-width check found the lower dashboard cards spilling past the screen edge. It was a CSS grid with no column size on small screens, fixed in two lines.
- **Problems that only appear in a broker's view,** which has fewer leads. These were funnel labels overflowing narrow bars, and a monthly chart that skipped empty months instead of showing zeros.
- **A confusing saved setting.** Coming back to the demo, I only saw Daniel Costa's leads, because the "Viewing as" choice was being saved with the data. It now always opens in the management view, and Reset demo data returns to it too.
- **Small polish:** "1 policies", and a stray space in `Showing only <broker>'s leads`.

**Decisions I made**
- **The metric definitions and follow-up limits are my assumptions,** listed in the table above, so they can be challenged and tuned.

## What I'd build next

- A backend (Node.js, tRPC and Drizzle on Postgres) with Microsoft 365 sign-in and role-based access, so brokers only see their own book.
- **AI broker tools:** a client summary and suggested next step generated from the lead's details and notes, and a first-draft quote email, using the Claude API.
  - **Why the demo's summary is rule-based:** the demo is a static site with no server. Calling the Claude API from the browser would expose the API key to anyone who opens the developer tools, so the demo uses rules instead and says so.
  - **Production approach:** a server-side tRPC endpoint hosted on Azure calls the Claude API.
    - **API key:** kept in a secret store such as Azure Key Vault, never in the browser or the code.
    - **Access:** the browser sends only the lead ID. The server loads the lead itself and checks the signed-in broker is allowed to see it, so changing the ID can't expose another broker's client.
    - **Minimal data:** only the fields the summary needs are sent (industry, size, stage, dates, cover, premium and notes). Names, emails, phone numbers and addresses are not sent, and personal details are removed from notes first.
    - **Output checks:** the response must match the expected structure, and any figures it quotes must match the lead's data. If a check fails, the app falls back to the rule-based summary.
    - **Privacy:** check the API provider's data retention and processing location, and the Australian Privacy Act rules on sending personal information overseas, before going live.
- Renewal tracking for signed policies, and a "Lost" stage so dead quotes stop counting as open pipeline.
