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

The existing chat sends questions to `/api/glucose-qa`. A server-side Python
script calculates glucose statistics; OpenAI explains those statistics in plain
language. The model does not calculate the metrics. Meal, medication, and
reflection notes are not sent to OpenAI; the question and summary statistics are.
Questions needing those notes receive an explanation of the missing context.

1. Paste your key after `OPENAI_API_KEY=` in the local `.env` file.
2. Restart `npm run dev` after changing environment variables.
3. Ask a question using the existing Glucose Q&A panel.

`.env` is ignored by Git. `.env.example` contains placeholders only.
`OPENAI_MODEL` defaults to `gpt-6-luna`, with reasoning disabled, a 400-token
output cap, no automatic retries, and a 20-second API timeout. Calls happen only
when a question is submitted, with no chat history sent. Model availability
depends on the API project's permissions.

Python 3 is required on the Next.js server (`PYTHON_BIN=python3` by default).
The Python script uses only the standard library. Hosting must support Python
and Node child processes and include `scripts/glucose_stats.py` in deployment.
The AI route currently allows localhost only; add authentication and durable
usage limits before enabling a publicly hosted endpoint. The five-requests-per-
minute process limit is a local guard, not an account spending cap.

Run offline integration checks without loading a key or making API requests:

```sh
node scripts/test-ai.cjs
npm run lint
npm run build
```

Missing/invalid keys, exhausted credits, rate limits, unavailable models,
timeouts, calculation errors, and incomplete responses produce chat error
messages. Errors never return API keys or raw provider details to the browser.
