# Privacy

How Broker CRM handles client data, what it sends to the Claude API, and how that lines up with
Australia's Privacy Act 1988 and the Australian Privacy Principles (APPs).

**This is a portfolio project. All of its lead data is generated and fictional**: names, businesses,
`example.com` emails and phone numbers. Don't enter real personal information into the demo. The
app says so wherever data can be added. The one exception is **accounts**: people who sign in to
the Azure version are real, so their sign-in details are real personal information (see
[Accounts](#accounts-azure-version)). This document is an engineering review, not legal advice.

## Where data lives

| Version | Lead data is stored | Who can reach it |
|---|---|---|
| Live demo (GitHub Pages) | In your own browser (localStorage). Nothing is sent anywhere, and there's no AI. | Only you, in that browser |
| Local API mode | PGlite (Postgres) in `server/.data` on your machine | Only you |
| Azure | Neon serverless Postgres on AWS in Sydney (free plan), reached over TLS with the certificate checked. The API runs on Azure Container Apps, Australia East. The frontend on Azure Static Web Apps holds only the app's files, no lead data. | Anyone who signs in. Every request except a health check needs a valid Microsoft Entra token, and what each person reaches depends on their role (below) |

The Claude API key exists only on the server: in a git-ignored `.env` locally, or as an encrypted
Container Apps secret on Azure. It is never in the browser bundle, the repo or CI.

## Accounts (Azure version)

Signing in uses **Microsoft Entra External ID**, in a tenant whose data location is **Australia**.
An account is created with an email address and a one-time code; there are no passwords.

| What | Where | Why | Who can see it |
|---|---|---|---|
| Email address and display name | Microsoft Entra (Australia) | To send the one-time code and identify the account | The tenant's administrators |
| Entra object ID, display name, role, linked broker name (brokers only), date joined | The app's database (Neon, Sydney) | To decide what the person may do | Managers, on the Users page |
| AI requests per day | The app's database | Each person's daily AI allowance | Not shown to anyone |

- **The app's database never stores email addresses.** The browser keeps its sign-in tokens in
  the tab's session storage, which is cleared when the tab closes.
- **Account details are never sent to Claude.** The AI features receive the same lead facts as
  before, whoever asks.
- **Roles are enforced on the server.** A broker can only reach their own leads; only managers can
  import, reset, reassign or see other users. New accounts are visitors.
- **Retention and deletion:** accounts are kept until deleted. To have yours removed, contact the
  owner through the GitHub profile linked from the repository; the owner deletes the Entra account
  and the app's record. Self-service deletion and removing inactive accounts are planned, not built.
- **The owner's own admin accounts** for the tenant are separate from app accounts and can't sign
  in to the app.

## What is sent to Claude

The browser never talks to Claude. It sends a lead ID to the API, and the server decides what
leaves, in [server/ai/facts.ts](server/ai/facts.ts).

| AI feature | Sent to Claude | Never sent |
|---|---|---|
| Client summary | Industry, entity type, state, staff count, revenue, stage, days in stage, days overdue for follow-up, insurance type, premium, Lost reason, typical covers for the industry, and the 10 most recent broker notes after scrubbing | Client and contact names, emails, phone numbers, street address |
| Follow-up email draft | The same facts, except days overdue. The model writes `{{firstName}}`, `{{businessName}}`, `{{brokerName}}` and `{{brokerageName}}`, and the server fills them in after checking the draft | As above |
| Ask about the pipeline | Only the question typed and the list of allowed filter values (stages, brokers, states, industries) | Any lead data. Claude turns the question into a query, and the server works out the figures itself |

**Scrubbing notes:** before a note is sent, the lead's client name, contact name (in full and each
part), street address, email addresses, links and any run of 8 or more digits (phone, ABN, TFN) are
replaced with labels such as `[contact]` or `[phone]`. A test checks that none of these reach the
model.

**What scrubbing doesn't catch:** people other than the lead's contact, dates of birth, and
health or other sensitive details written in words. See "Before real use" below.

**Other safeguards:**
- Every answer is checked before it's shown. Amounts, days and staff counts must match the lead's
  data, and email drafts can't invent contact details.
- AI use is capped per person per day by role (visitor 5, broker 20, manager 50) and across
  everyone (`AI_DAILY_LIMIT`).
- Summaries and pipeline questions are cached, so repeats don't send data again.
- On failure, the server logs only the error code or which check failed, never the content.

## What Anthropic does with it

Checked against Anthropic's own pages in December 2026, for the first-party API under Anthropic's
Commercial Terms:

- **Retention:** inputs and outputs are deleted from Anthropic's backend within 30 days. Exceptions:
  - a zero data retention agreement (shorter);
  - Usage Policy enforcement (flagged content is kept up to 2 years);
  - where the law requires it.

  ([Anthropic: data retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data))
- **Training:** "Anthropic may not train models on Customer Content from Services."
  ([Commercial Terms](https://www.anthropic.com/legal/commercial-terms))
- **Location:**
  - By default (`inference_geo: "global"`), requests may be processed in any country where
    Anthropic runs inference.
  - `inference_geo: "us"` keeps processing in the US, at 1.1× the price.
  - Data stored at rest is in the US.
  - The first-party API has no Australian option. Claude on AWS Bedrock offers processing in
    Sydney and Melbourne.

  ([Anthropic: data residency](https://platform.claude.com/docs/en/build-with-claude/data-residency))

## How the Australian Privacy Principles apply

This is how the APPs would apply to a brokerage using this app with real client data. It relies on
the OAIC's guidance on [commercially available AI products](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/guidance-on-privacy-and-the-use-of-commercially-available-ai-products).
Check the current OAIC guidance before relying on it.

- **Is it personal information?** Details about a company usually aren't. Details about a sole
  trader, or anything about the people involved, usually are. Free-text notes are the main risk.
- **APP 1 (privacy policy):** say that client details are processed by an AI provider overseas.
  - Since 10 December 2026, the policy must also explain automated decisions that could
    significantly affect people.
  - Here the AI only suggests (a summary, a next step, a draft) and the broker decides, but that
    should still be stated.
- **APP 3 and sensitive information:** health information, criminal records and similar are
  sensitive. The OAIC recommends not entering sensitive information into AI tools, so brokers
  shouldn't record it in notes, and the app reminds them where notes are written.
- **APP 5 (notice when collecting):** clients should be told their information may go to an
  overseas AI provider, and to which countries. With `"global"` processing you can't list those
  countries, which is one reason to use `"us"` or an Australian region (below).
- **APP 6 (use and disclosure):** summarising a lead and drafting follow-ups fits the purpose the
  information was collected for: arranging the client's insurance. Anthropic doesn't train on it.
- **APP 8 (cross-border disclosure):**
  - Sending information to an overseas provider is generally a disclosure.
  - The brokerage must take reasonable steps (usually by contract) to make sure the provider
    handles it consistently with the APPs.
  - The brokerage stays accountable for the provider's handling.
  - Anthropic's Commercial Terms and Data Processing Addendum are the contract to review.
  - The database itself stays in Australia (Neon on AWS Sydney). Neon is a US company, so its
    terms would also need the same review.
- **APP 11 (security):**
  - The key stays on the server, and connections use TLS: HTTPS, plus a checked certificate for
    Postgres.
  - Every request needs a Microsoft Entra sign-in token, checked on the server, and roles limit
    brokers to their own leads.
  - Retention of the app's own data, including accounts, still needs a policy (below).
- **Small business exemption:** businesses with annual turnover of $3 million or less are mostly
  exempt from the Act, with exceptions (for example, those holding health information). Check
  this for the brokerage concerned, but following the APPs is good practice either way.

## Before real use

The demo doesn't need these, because its data is fictional. A brokerage using it with real clients
would:

1. **Keep processing in a known country:** set `inference_geo: "us"`, or run Claude through AWS
   Bedrock in Sydney/Melbourne if data must stay in Australia. Name the country in the privacy
   policy and collection notices.
2. **Strengthen or limit what notes send:** catch other people's names and dates of birth, or let
   the brokerage turn off sending notes. Add a review step or a warning for health-related
   wording.
3. **Do a privacy impact assessment**, and update the privacy policy and client notices (APPs 1,
   5 and 8). Accept Anthropic's Data Processing Addendum and keep it on file.
4. **Harden accounts:** sign-in, per-broker access and per-user AI limits are in place. Real use
   would add multi-factor authentication for staff, invite-only accounts instead of open sign-up,
   and prompt removal of people who leave.
5. **Database on a paid plan, with a data policy.** The database is already managed Postgres in
   Australia (Neon, Sydney). The free plan keeps only 6 hours of restore history, so real use needs
   a paid plan with backups, or Azure Database for PostgreSQL. It also needs a retention period for
   old leads and a way to delete a client's data on request.
6. **Keep an access log** of who viewed or changed a lead, without logging lead content.
