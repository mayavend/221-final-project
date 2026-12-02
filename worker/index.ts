import { answerGlucoseQuestion, reserveForBrowser } from "../src/lib/server/glucose-route";
import { PipelineError, type GlucoseSettings } from "../src/lib/server/glucose-ai";

declare const STATIC_FILES: Record<string, [contentType: string, gzipBase64: string]>;

type Runtime = GlucoseSettings & {
  DB: {
    prepare(query: string): {
      bind(...values: (string | number)[]): { first(): Promise<{ used: number } | null> };
    };
  };
};

async function reserveQuestion(env: Runtime, browser: string, limit: number) {
  if (!reserveForBrowser(browser)) return "client_limit";
  try {
    const day = new Date().toISOString().slice(0, 10);
    const row = await env.DB.prepare(`
      INSERT INTO ai_question_budget (day, used) VALUES (?, 1)
      ON CONFLICT (day) DO UPDATE SET used = used + 1
      WHERE used < ?
      RETURNING used
    `).bind(day, limit).first();
    return row ? "allowed" : "daily_limit";
  } catch {
    throw new PipelineError("budget_unavailable", "The beta's AI usage limit is temporarily unavailable.");
  }
}

function servePage(request: Request, path: string) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  const canonical = path === "/" ? "/index.html" : path.replace(/\/$/, "");
  const file = STATIC_FILES[canonical] ?? STATIC_FILES[`${canonical}.html`];
  const entry = file ?? STATIC_FILES["/404.html"];
  if (!entry) return new Response("Page not found", { status: 404 });
  const [contentType, gzip] = entry;
  const headers = {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Cache-Control": file && path.startsWith("/_next/static/") ? "public, max-age=31536000, immutable" : "no-cache",
  };
  const bytes = request.method === "HEAD" ? null : Uint8Array.from(atob(gzip), (character) => character.charCodeAt(0));
  const body = bytes && new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(body, { headers, status: file ? 200 : 404 });
}

const worker = {
  fetch(request: Request, env: Runtime) {
    const path = new URL(request.url).pathname;
    if (path === "/api/glucose-qa") {
      if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
      return answerGlucoseQuestion(request, env, (browser, limit) => reserveQuestion(env, browser, limit));
    }
    return servePage(request, path);
  },
};

export default worker;
