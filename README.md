# 221 Final Project: Diabetes Tracker

A diabetes tracking app for logging daily health context, reviewing glucose trends, and viewing insights.

## Included in this batch

- Dashboard with glucose summaries and recent entries
- Logging glucose, timestamp, reading type, meals, exercise, sleep, medication, and notes
- Browser localStorage persistence
- Glucose trends chart
- Provider summary report
- Analytics and rule-based insights
- Edit and delete saved entries
- Glucose Q&A grounded in saved entries
- Branded home page and responsive navigation
- Timestamp-aware trends and printable/copyable reports

- Support Now with quick glucose logging
- Guided breathing, feelings selection, and private reflection notes
- Optional inclusion of support notes in reports
- Expanded entry history with Show More / Show Less

The app is named Diabetes Tracker throughout its interface and reports.

## Run locally

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Entries are stored in the current browser.

## Checks

```sh
npm run lint
npm run build
```

## AI question pipeline

The existing Glucose Q&A uses the browser's current localStorage records. There
is no account database. New entries update the shared entries provider and are
included in the next question without reloading.

1. OpenAI receives only the question and selects predefined analyses, a reading
   type, and a period using a strict JSON schema
2. The backend validates the plan and passes record fields to Python
3. Python filters by period and browser timezone and calculates evidence,
   sample sizes, missing data, thresholds, and limitations
4. OpenAI explains those results without receiving raw records or notes
5. The existing chat displays the explanation with the same design

Analyses: basic statistics, exercise comparisons, fasting sleep comparisons,
fasting versus after-meal averages, and trends by period halves. Dashboard
insights already use local deterministic calculations without model calls;
Python reuse there is deferred. Trends and reports keep their existing behavior.

Exercise requires explicit notes such as `walked 20 minutes`, `no exercise`, or
`rest day`. Missing, ambiguous, and conflicting day notes are excluded. Matching
requires the same reading type and four-hour local time block. This conservative
free-text classification may miss valid activity descriptions. Sleep hours logged
with fasting readings are assumed to describe the preceding night. Meal pairing
and meal ranking are unavailable without verified meal identifiers and timing.
Manual readings never produce true CGM time in range.

Minimums default to three readings across three days per group. Configure with
`ANALYSIS_MIN_READINGS`, `ANALYSIS_MIN_DAYS`, and `ANALYSIS_SLEEP_CUTOFF` (seven
hours by default). These are exploratory safeguards, not clinical validation.

The existing environment is used without modification. `OPENAI_MODEL` defaults
to `gpt-6-luna`. Each supported question uses up to two model calls with 300-token
routing and 600-token explanation caps, reasoning disabled, no stored responses,
and no automatic retries. Clarifications and insufficient comparisons use one call; empty data uses none.
Model access depends on API project permissions. No calls occur on page refresh.
The question itself is sent to OpenAI, so avoid unnecessary personal identifiers.

Python 3 with standard-library timezone data must be installed on the Next.js
server (`PYTHON_BIN=python3`). Hosting must support Node child processes and
include `scripts/glucose_stats.py`. The AI route is localhost-only pending
authentication and durable usage limits. The five-question-per-minute process
limit is not a spending cap. Deployment tracing still needs hosting verification.

Offline checks with no credentials or paid API calls:

```sh
python3 -m unittest discover -s scripts -p 'test_*.py'
node scripts/test-ai.cjs
npm run lint
npm run build
```

Tests cover arithmetic, date windows, sample sizes, missing/conflicting data,
incompatible readings, sparse comparisons, mocked routing, payload privacy,
updated records, clarification, invalid keys, quota, and provider failures.
Mocked routing validates orchestration, not live model interpretation. Explanation
prompts prohibit invented numbers and medical advice; live output still needs
accuracy review. API keys and health payloads are not logged.

For a small live check, restart `npm run dev`, then ask in Glucose Q&A:

- "What is my average glucose this week?" and compare against your saved logs
- Optionally "Do I have lower glucose on days when I exercise?" and check that
  missing or unmatched data produces a cautious explanation

Each supported question makes up to two paid API requests. Automated tests make none.
The existing `.env` remains ignored by Git and does not need to be changed.
