"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useDexcom } from "@/components/dexcom-provider";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { MAX_DEXCOM_FILE_BYTES, parseDexcomCsv } from "@/lib/dexcom";

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const field = "w-full rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-500";
const button = "rounded-full bg-sky-600 px-5 py-2.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-50";

export default function ImportGlucosePage() {
  const { importReadings, readings, ready, error } = useDexcom();
  const [timezone, setTimezone] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const frame = requestAnimationFrame(() => setTimezone(deviceZone()));
    return () => cancelAnimationFrame(frame);
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("clarity-file");
    if (!(file instanceof File) || !file.name || busy) return;
    setStatus("");
    setProblem("");
    setBusy(true);
    try {
      if (file.size > MAX_DEXCOM_FILE_BYTES) throw new Error("Choose a CSV up to 12 MB.");
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
        : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
      const parsed = parseDexcomCsv(new TextDecoder(encoding).decode(buffer), timezone.trim());
      const result = await importReadings(parsed.readings);
      setStatus(`${result.added.toLocaleString()} readings added. ${(result.duplicates + parsed.duplicates).toLocaleString()} duplicates, ${parsed.invalid.toLocaleString()} invalid sensor rows, and ${parsed.ignored.toLocaleString()} metadata or other event rows skipped.${parsed.originalUnits === "mmol/L" ? " Values converted to mg/dL." : ""}`);
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : "Could not import this file. Check that your browser allows site storage.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl pb-10">
      <PageHeader title="Import glucose readings" subtitle="Upload a Dexcom Clarity CSV to see your sensor history and ask questions about it." />
      <div className="grid gap-6 md:grid-cols-[1.25fr_1fr]">
        <Panel>
          <form onSubmit={onSubmit} className="space-y-5">
            <div>
              <label htmlFor="clarity-file" className="mb-2 block font-semibold">Dexcom Clarity CSV</label>
              <input id="clarity-file" name="clarity-file" type="file" accept=".csv,text/csv" required disabled={busy} className={field}
                onChange={() => { setStatus(""); setProblem(""); }} />
              <p className="mt-2 text-sm text-slate-600">Up to 12 MB. Supports mg/dL and mmol/L.</p>
            </div>
            <div>
              <label htmlFor="export-timezone" className="mb-2 block font-semibold">Export time zone</label>
              <input id="export-timezone" list="timezones" required value={timezone} disabled={busy} className={field}
                placeholder="America/Los_Angeles" onChange={(event) => setTimezone(event.target.value)} />
              <datalist id="timezones">
                <option value="UTC" />
                {(Intl.supportedValuesOf?.("timeZone") ?? []).map((zone) => <option key={zone} value={zone} />)}
              </datalist>
              <p className="mt-2 text-sm text-slate-600">Use the time zone in which the readings were recorded. Timestamps that include an offset use the offset from the file.</p>
            </div>
            <button type="submit" disabled={!ready || !!error || busy} className={button}>{busy ? "Importing…" : "Import readings"}</button>
            {(problem || error) && <p role="alert" className="text-sm text-rose-800">{problem || error}</p>}
            {status && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{status}</p>}
            {readings.length > 0 && <Link className="block font-semibold text-sky-800 underline" href="/cgm">View {readings.length.toLocaleString()} saved sensor readings</Link>}
          </form>
        </Panel>
        <Panel>
          <h2 className="text-xl font-semibold text-slate-950">Get your Clarity export</h2>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-slate-700">
            <li>Sign in to Dexcom Clarity on the web.</li>
            <li>Open Reports and select the export icon.</li>
            <li>Choose a date range and upload the downloaded CSV here.</li>
          </ol>
          <p className="mt-4 text-sm leading-6 text-slate-600">This browser keeps the extracted sensor readings. The CSV and fields such as name and device ID are discarded during import.</p>
          <p className="mt-3 text-sm"><a className="font-semibold text-sky-800 underline" href="https://www.dexcom.com/en-us/faqs/clarity/using-clarity">Dexcom export instructions</a></p>
        </Panel>
      </div>
    </div>
  );
}
