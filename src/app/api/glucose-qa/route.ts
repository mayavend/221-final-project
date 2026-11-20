import { calculateStats, explainGlucose, PipelineError, publicError, validateInput } from "@/lib/server/glucose-ai";

export const runtime = "nodejs";
const MAX_BODY = 512_000;
let windowStart = Date.now();
let requests = 0;
let inFlight = false;

export async function POST(request: Request) {
  try {
    // This prototype endpoint is local-only until authentication and durable limits are added.
    if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(request.url).hostname)) {
      throw new PipelineError("local_only", "AI requests are enabled only on localhost for now.", 403);
    }
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PipelineError("invalid_origin", "Request origin is not allowed.", 403);
    const reader = request.body?.getReader();
    if (!reader) throw new PipelineError("invalid_input", "Missing request body.", 400);
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BODY) { await reader.cancel(); throw new PipelineError("too_large", "Request is too large.", 413); }
      chunks.push(value);
    }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new PipelineError("invalid_input", "Invalid JSON.", 400); }
    const input = validateInput(body);
    if (!input.entries.some((entry) => entry.glucose !== null)) return Response.json({ answer: "Add a glucose reading first so I can explain your data." });
    if (Date.now() - windowStart >= 60_000) { windowStart = Date.now(); requests = 0; }
    if (inFlight || requests >= 5) throw new PipelineError("rate_limited", "Please wait before asking another question.", 429);
    requests += 1;
    inFlight = true;
    try {
      const statistics = await calculateStats(input.entries);
      return Response.json({ answer: await explainGlucose(input.question, statistics) }, { headers: { "Cache-Control": "no-store" } });
    } finally { inFlight = false; }
  } catch (error) {
    const safe = publicError(error);
    return Response.json({ error: { code: safe.code, message: safe.message } }, { status: safe.status });
  }
}
