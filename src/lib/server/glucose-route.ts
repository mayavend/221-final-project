import { createClient, PipelineError, publicError, runGlucosePipeline, validateInput, type GlucoseSettings } from "./glucose-ai";

const MAX_BODY = 5_500_000;
const NO_STORE = { "Cache-Control": "no-store" };

type ReserveQuestion = (client: string, limit: number) => Promise<"allowed" | "client_limit" | "daily_limit">;

async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new PipelineError("invalid_input", "Missing request body.", 400);
  const text = new TextDecoder();
  let data = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BODY) {
        await reader.cancel();
        throw new PipelineError("too_large", "This workspace's question payload is too large.", 413);
      }
      data += text.decode(value, { stream: true });
    }
    data += text.decode();
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(data);
  } catch {
    throw new PipelineError("invalid_input", "Invalid request JSON.", 400);
  }
}

export async function answerGlucoseQuestion(request: Request, settings: GlucoseSettings, reserve: ReserveQuestion) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PipelineError("invalid_origin", "Request origin is not allowed.", 403);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) {
      throw new PipelineError("invalid_input", "Send the question as JSON.", 415);
    }
    const input = validateInput(await readBody(request));
    if (!input.cgm.length && !input.entries.some((entry) => entry.glucose !== null)) {
      return Response.json({ answer: "Import a Dexcom Clarity CSV or log a glucose reading to ask about your data." }, { headers: NO_STORE });
    }

    const client = createClient(settings);
    const configuredLimit = Number(settings.AI_DAILY_QUESTION_LIMIT);
    const limit = Number.isInteger(configuredLimit) && configuredLimit >= 1 && configuredLimit <= 2000 ? configuredLimit : 100;
    const browser = request.headers.get("x-workspace") ?? "";
    const id = /^[\da-f-]{36}$/i.test(browser) ? browser : "anonymous";
    const reservation = await reserve(id, limit);
    if (reservation === "client_limit") throw new PipelineError("rate_limited", "This browser has reached five questions for this minute. Try again shortly.", 429);
    if (reservation === "daily_limit") throw new PipelineError("rate_limited", "The beta has reached its daily AI question limit. Try again after midnight UTC.", 429);
    return Response.json(await runGlucosePipeline(input, client, settings), { headers: NO_STORE });
  } catch (error) {
    const safe = publicError(error);
    return Response.json({ error: { code: safe.code, message: safe.message } }, { status: safe.status, headers: NO_STORE });
  }
}

let previousMinute = -1;
const browserCounts = new Map<string, number>();
export function reserveForBrowser(browser: string) {
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== previousMinute) {
    previousMinute = minute;
    browserCounts.clear();
  }
  const count = browserCounts.get(browser) ?? 0;
  if (count >= 5) return false;
  browserCounts.set(browser, count + 1);
  return true;
}
