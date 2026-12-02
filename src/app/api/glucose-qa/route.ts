import { answerGlucoseQuestion, reserveForBrowser } from "@/lib/server/glucose-route";

export const runtime = "nodejs";
export const maxDuration = 50;
let day = "";
let count = 0;

export async function POST(request: Request) {
  return answerGlucoseQuestion(request, {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    APIKEY: process.env.APIKEY,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
    ANALYSIS_MIN_READINGS: process.env.ANALYSIS_MIN_READINGS,
    ANALYSIS_MIN_DAYS: process.env.ANALYSIS_MIN_DAYS,
    ANALYSIS_SLEEP_CUTOFF: process.env.ANALYSIS_SLEEP_CUTOFF,
    AI_DAILY_QUESTION_LIMIT: process.env.AI_DAILY_QUESTION_LIMIT,
  }, async (browser, limit) => {
    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) {
      count = 0;
      day = today;
    }
    if (count >= limit) return "daily_limit";
    if (!reserveForBrowser(browser)) return "client_limit";
    count++;
    return "allowed";
  });
}
