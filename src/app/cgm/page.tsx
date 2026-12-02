"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDexcom } from "@/components/dexcom-provider";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { SummaryCard } from "@/components/summary-card";
import { DAY_MS, summarizeCgm, type CgmReading } from "@/lib/dexcom";
import { useClientEntries } from "@/lib/use-client-entries";

const PAGE_SIZE = 25;
const formatTime = (timestamp: number) => new Date(timestamp).toLocaleString();
const metric = (value: number | null, unit: string) => value === null ? "—" : `${value.toLocaleString()}${unit}`;
type Activity = { id: string; timestamp: number; meal: string; exercise: string };

function SensorPlot({ readings, activities }: { readings: CgmReading[]; activities: Activity[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !readings.length) return;
    const width = 960;
    const height = 300;
    const left = 50;
    const right = width - 18;
    const top = 18;
    const bottom = height - 32;
    const first = readings[0].timestamp;
    const last = readings[readings.length - 1].timestamp;
    const summary = summarizeCgm(readings);
    const minimum = Math.min(40, summary.minimum ?? 40);
    const maximum = Math.max(200, summary.maximum ?? 200);
    const x = (time: number) => left + (last === first ? (right - left) / 2 : (time - first) / (last - first) * (right - left));
    const y = (value: number) => bottom - (value - minimum) / (maximum - minimum) * (bottom - top);
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#ecfdf5";
    context.fillRect(left, y(180), right - left, y(70) - y(180));
    context.font = "15px system-ui";
    for (const value of [...new Set([minimum, 70, 180, maximum])]) {
      context.fillStyle = "#475569";
      context.fillText(String(value), 5, y(value) + 5);
      context.fillStyle = "#cbd5e1";
      context.fillRect(left, y(value), right - left, 1);
    }
    const sensors = new Map<number, { min: number; max: number }>();
    for (const { timestamp, value } of readings) {
      if (typeof value !== "number") continue;
      const column = Math.round(x(timestamp));
      const bucket = sensors.get(column);
      if (bucket) {
        bucket.min = Math.min(bucket.min, value);
        bucket.max = Math.max(bucket.max, value);
      } else {
        sensors.set(column, { min: value, max: value });
      }
    }
    context.fillStyle = "#0369a1";
    for (const [column, bucket] of sensors) {
      context.fillRect(column - 1, y(bucket.max), 2, Math.max(3, y(bucket.min) - y(bucket.max)));
    }
    for (const event of activities) {
      context.fillStyle = event.meal ? "#c2410c" : "#6d28d9";
      context.fillRect(x(event.timestamp) - 1, bottom + 2, 3, 12);
      if (event.meal && event.exercise) {
        context.fillStyle = "#6d28d9";
        context.fillRect(x(event.timestamp) - 1, bottom + 8, 3, 6);
      }
    }
  }, [readings, activities]);

  return (
    <figure className="mt-5">
      <canvas ref={canvas} width={960} height={300} role="img" aria-label="Dexcom glucose plot. Readings and activity entries are listed below." className="h-auto w-full" />
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
        <span className="text-sky-800">● Sensor readings in mg/dL</span>
        <span className="text-orange-800">● Meal</span>
        <span className="text-violet-800">● Exercise</span>
        <span>High and Low flags appear in the readings table.</span>
      </figcaption>
    </figure>
  );
}

export default function CgmPage() {
  const { readings, ready, error, clearReadings } = useDexcom();
  const { entries } = useClientEntries();
  const [days, setDays] = useState(0);
  const [page, setPage] = useState(0);
  const [problem, setProblem] = useState("");
  const [clearing, setClearing] = useState(false);
  const selected = useMemo(() => {
    if (!days || !readings.length) return readings;
    const from = readings[readings.length - 1].timestamp - days * DAY_MS;
    return readings.filter((reading) => reading.timestamp >= from);
  }, [readings, days]);
  const summary = useMemo(() => summarizeCgm(selected), [selected]);
  const activities = useMemo(() => {
    if (!selected.length) return [];
    const from = selected[0].timestamp;
    const to = selected[selected.length - 1].timestamp;
    return entries.flatMap((entry) => {
      const timestamp = Date.parse(entry.timestamp);
      return timestamp >= from && timestamp <= to && (entry.mealNote || entry.exerciseNote)
        ? [{ id: entry.id, timestamp, meal: entry.mealNote, exercise: entry.exerciseNote }]
        : [];
    }).sort((a, b) => b.timestamp - a.timestamp);
  }, [entries, selected]);

  const lastPage = Math.max(0, Math.ceil(selected.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const end = selected.length - currentPage * PAGE_SIZE;
  const visible = selected.slice(Math.max(0, end - PAGE_SIZE), end).reverse();

  async function removeReadings() {
    if (clearing || !window.confirm("Clear all imported sensor readings from this browser?")) return;
    setClearing(true);
    setProblem("");
    try {
      await clearReadings();
      setPage(0);
    } catch {
      setProblem("Could not clear sensor readings. Try again.");
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="space-y-6 pb-10">
      <PageHeader title="Sensor history" subtitle="Review Dexcom Clarity readings alongside your logged meals and exercise." />
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/import-glucose" className="rounded-full bg-sky-600 px-5 py-2.5 font-semibold text-white hover:bg-sky-700">Import CGM</Link>
        <Link href="/log-entry" className="rounded-full border border-sky-200 bg-white px-5 py-2.5 font-semibold text-sky-800 hover:bg-sky-50">Log meal or exercise</Link>
        <Link href="/dashboard#glucose-qa" className="rounded-full border border-sky-200 bg-white px-5 py-2.5 font-semibold text-sky-800 hover:bg-sky-50">Ask about your readings</Link>
      </div>
      {!ready && <Panel><p role="status">Loading sensor history…</p></Panel>}
      {(error || problem) && <Panel><p role="alert" className="text-rose-800">{error || problem}</p></Panel>}
      {ready && !error && !readings.length && <Panel><p>Import a Dexcom Clarity CSV to see your glucose here.</p></Panel>}
      {!!selected.length && <>
        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryCard label="Sensor Readings" value={summary.count.toLocaleString()} />
          <SummaryCard label="Average Sensor Glucose" value={metric(summary.average, " mg/dL")} />
          <SummaryCard label="Samples between 70–180 mg/dL" value={metric(summary.percentInRange, "%")} />
        </div>
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Glucose over time</h2>
              <p className="mt-1 text-sm text-slate-600">{formatTime(selected[0].timestamp)} – {formatTime(selected[selected.length - 1].timestamp)}</p>
            </div>
            <label className="flex items-center gap-2 font-medium">
              Date range
              <select value={days} onChange={(event) => { setDays(Number(event.target.value)); setPage(0); }} className="rounded-xl border border-sky-200 bg-white p-2">
                <option value={0}>All history</option>
                <option value={1}>Latest day</option>
                <option value={7}>Latest 7 days</option>
                <option value={30}>Latest 30 days</option>
              </select>
            </label>
          </div>
          <SensorPlot readings={selected} activities={activities} />
        </Panel>
        <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
          <Panel>
            <h2 className="text-xl font-semibold">Sensor readings</h2>
            <table className="mt-3 w-full text-left text-sm">
              <thead><tr><th scope="col" className="py-2">Timestamp</th><th scope="col" className="py-2">Glucose (mg/dL)</th></tr></thead>
              <tbody>
                {visible.map(({ timestamp, value }) => (
                  <tr key={timestamp} className="border-t border-sky-100">
                    <td className="py-2">{formatTime(timestamp)}</td>
                    <td className="py-2">{typeof value === "number" ? value : value === "high" ? "High" : "Low"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
              <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} className="rounded-full border border-sky-200 px-3 py-1.5 disabled:opacity-40">Newer</button>
              <span>Page {currentPage + 1} of {lastPage + 1}</span>
              <button type="button" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)} className="rounded-full border border-sky-200 px-3 py-1.5 disabled:opacity-40">Older</button>
            </div>
          </Panel>
          <Panel>
            <h2 className="text-xl font-semibold">Meals and exercise in this period</h2>
            {activities.length ? (
              <ul className="mt-3 max-h-96 divide-y divide-sky-100 overflow-auto text-sm">
                {activities.map((event) => <li key={event.id} className="space-y-1 py-3">
                  <time className="font-semibold" dateTime={new Date(event.timestamp).toISOString()}>{formatTime(event.timestamp)}</time>
                  {event.meal && <p className="break-words">Meal · {event.meal}</p>}
                  {event.exercise && <p className="break-words">Exercise · {event.exercise}</p>}
                </li>)}
              </ul>
            ) : <p className="mt-3 text-sm text-slate-600">No meals or exercise logged within the displayed sensor dates.</p>}
          </Panel>
        </div>
        <p className="text-sm text-slate-600">The workspace lives in this browser. Clearing site data removes saved records.</p>
        <button type="button" onClick={removeReadings} disabled={clearing} className="rounded-full border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50">
          {clearing ? "Clearing…" : "Clear imported readings"}
        </button>
      </>}
    </div>
  );
}
