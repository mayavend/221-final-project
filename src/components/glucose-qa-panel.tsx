"use client";

import { FormEvent, useState } from "react";
import { useClientEntries } from "@/lib/use-client-entries";
import { useDexcom } from "@/components/dexcom-provider";

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  text: string;
};

const SUGGESTED_QUESTIONS = [
  "What was my average sensor glucose?",
  "How many of my sensor readings were between 70 and 180 mg/dL?",
  "How did glucose change after my logged meals?",
  "How did glucose change around my exercise entries?",
];

type GlucoseQAPanelProps = {
  className?: string;
};

export function GlucoseQAPanel({ className = "" }: GlucoseQAPanelProps) {
  const { entries, isClientReady } = useClientEntries();
  const { readings, ready } = useDexcom();
  const [question, setQuestion] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const canAsk = isClientReady && ready && !isAsking;
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "assistant-welcome",
      role: "assistant",
      text: "Ask about your glucose history and how readings changed around logged meals or exercise.",
    },
  ]);

  async function submitQuestion(nextQuestion: string) {
    const trimmedQuestion = nextQuestion.trim();
    if (!trimmedQuestion || !canAsk) return;
    setIsAsking(true);

    setMessages((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role: "user",
        text: trimmedQuestion,
      },
    ]);
    setQuestion("");
    let answer: string;
    try {
      const workspaceKey = "diabetes-tracker-qa-workspace";
      let workspace = localStorage.getItem(workspaceKey);
      if (!workspace) {
        workspace = crypto.randomUUID();
        localStorage.setItem(workspaceKey, workspace);
      }
      const observations = entries.map(({ timestamp, glucose, readingType, sleepHours, exerciseNote, mealNote }) =>
        ({ timestamp, glucose, readingType, sleepHours, exerciseNote: exerciseNote.slice(0, 500), meal: !!mealNote.trim() }));
      const response = await fetch("/api/glucose-qa", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Workspace": workspace },
        body: JSON.stringify({ question: trimmedQuestion, entries: observations, cgm: readings.map(({ timestamp, value }) => [timestamp, value]), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        signal: AbortSignal.timeout(55000),
      });
      const result = await response.json();
      answer = response.ok ? result.answer : result.error?.message || "The AI service is unavailable.";
    } catch {
      answer = "Could not reach the AI service. Please try again later.";
    } finally {
      setIsAsking(false);
    }
    setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: answer }]);
  }

  function handleQuestionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitQuestion(question);
  }

  return (
    <section id="glucose-qa" className={`scroll-mt-28 ${className}`}>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
        Glucose Q&amp;A
      </h2>

      <div className="mt-5 flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => submitQuestion(suggestion)}
            disabled={!canAsk}
            className="rounded-full border border-sky-100 bg-sky-50/80 px-4 py-2 text-sm font-medium text-sky-800 transition-colors duration-200 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {suggestion}
          </button>
        ))}
      </div>

      <div role="log" aria-live="polite" className="mt-5 space-y-3 rounded-[26px] border border-sky-100 bg-sky-50/50 p-5">
        {messages.map((message) => (
          <div
            key={message.id}
            className={
              message.role === "user"
                ? "ml-auto max-w-[88%] rounded-[22px] bg-gradient-to-r from-sky-500 to-blue-500 px-4 py-3 text-sm leading-6 text-white shadow-[0_16px_32px_rgba(14,165,233,0.22)]"
                : "max-w-[88%] rounded-[22px] bg-white px-4 py-3 whitespace-pre-wrap text-sm leading-6 text-slate-700 shadow-[0_14px_30px_rgba(148,163,184,0.14)]"
            }
          >
            {message.text}
          </div>
        ))}
      </div>

      <form onSubmit={handleQuestionSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
        <input
          type="text"
          aria-label="Ask a glucose question"
          maxLength={1000}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask about spikes, patterns, or this week..."
          className="flex-1 rounded-2xl border border-sky-100 bg-sky-50/50 px-4 py-3 text-base text-slate-900 outline-none transition focus:border-sky-300 focus:bg-white focus:ring-4 focus:ring-sky-100"
        />
        <button
          type="submit"
          disabled={!canAsk || question.trim().length === 0}
          className="rounded-full bg-sky-500 px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_36px_rgba(14,165,233,0.24)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isAsking ? "Thinking..." : "Ask"}
        </button>
      </form>

      <details className="mt-4 text-sm leading-6 text-slate-600">
        <summary className="w-fit cursor-pointer font-medium">How questions use your data</summary>
        <p className="mt-2 max-w-xl">
          The app calculates summaries from your readings and logs. OpenAI receives your question and those summaries to generate an answer.
        </p>
      </details>
    </section>
  );
}
