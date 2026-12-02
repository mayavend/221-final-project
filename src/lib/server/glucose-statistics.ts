import { DAY_MS, makeLocalClock, summarizeCgm, type CgmReading } from "../dexcom";

export const ANALYSES = ["basic", "exercise", "sleep", "meals", "trend", "range"] as const;
export const PERIODS = ["today", "this_week", "this_month", "last_7_days", "last_30_days", "all", "dates"] as const;
export const TYPES = ["all", "Fasting", "Before Meal", "After Meal", "Bedtime"] as const;

export type AnalysisPlan = {
  analyses: (typeof ANALYSES)[number][];
  period: (typeof PERIODS)[number];
  reading_type: (typeof TYPES)[number];
  start_date: string;
  end_date: string;
  clarification: string;
};

export type AnalysisEntry = {
  glucose: number | null;
  timestamp: number;
  exerciseNote: string;
  meal: boolean;
  sleepHours: number | null;
  readingType: string;
};

type TimedValue = { timestamp: number; glucose: number };
type LocalReading = TimedValue & { readingType: string; day: string; hour: number; sleepHours: number | null };
type Config = { minReadings: number; minDays: number; sleepCutoff: number };

const round = (value: number) => Math.round(value * 100) / 100;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

function periodBounds(plan: AnalysisPlan, clock: ReturnType<typeof makeLocalClock>, now: number) {
  const { year, month, day } = clock.parts(now);
  const midnight = Date.UTC(year, month - 1, day);
  if (plan.period === "dates") {
    const start = Date.parse(plan.start_date);
    const end = Date.parse(plan.end_date);
    return [clock.instant(start), Math.min(clock.instant(end + DAY_MS) - 1, now)];
  }
  if (plan.period === "today") return [clock.instant(midnight), now];
  if (plan.period === "this_week") {
    const monday = (new Date(midnight).getUTCDay() + 6) % 7;
    return [clock.instant(midnight - monday * DAY_MS), now];
  }
  if (plan.period === "this_month") return [clock.instant(Date.UTC(year, month - 1, 1)), now];
  if (plan.period === "last_7_days") return [now - 7 * DAY_MS, now];
  if (plan.period === "last_30_days") return [now - 30 * DAY_MS, now];
  return [-Infinity, now];
}

function summary(rows: TimedValue[], dayFor: (timestamp: number) => string) {
  let sum = 0;
  let minimum = Infinity;
  let maximum = -Infinity;
  const days = new Set<string>();
  for (const row of rows) {
    sum += row.glucose;
    minimum = Math.min(minimum, row.glucose);
    maximum = Math.max(maximum, row.glucose);
    days.add(dayFor(row.timestamp));
  }
  return {
    count: rows.length, days: days.size,
    average: rows.length ? round(sum / rows.length) : null,
    minimum: rows.length ? minimum : null,
    maximum: rows.length ? maximum : null,
  };
}

function exerciseStatus(note: string) {
  if (/^(no exercise|no workout|rest day|none|did not exercise|no physical activity)[.!]?$/i.test(note)) return "rest";
  if (/\b(no|not|without|skip\w*|didn.t)\b/i.test(note)) return null;
  return /\b(walk\w*|run\w*|ran|jog\w*|swam|swim\w*|cycl\w*|bik\w*|yoga|workout\w*|exercis\w*|weights?|lift\w*|hik\w*|pilates|strength|treadmill|danc\w*|basketball|soccer|tennis)\b/i.test(note) ? "exercise" : null;
}

function activityWindows(events: AnalysisEntry[], numeric: TimedValue[], afterMinutes: number, dayFor: (time: number) => string, duration?: (entry: AnalysisEntry) => number) {
  const changes: number[] = [];
  const days = new Set<string>();
  let unpaired = 0;

  function closest(timestamp: number, minimum: number, maximum: number) {
    let left = 0;
    let right = numeric.length;
    while (left < right) {
      const middle = (left + right) >>> 1;
      if (numeric[middle].timestamp < timestamp) left = middle + 1;
      else right = middle;
    }
    return [numeric[left], numeric[left - 1]]
      .filter((row) => row && row.timestamp >= minimum && row.timestamp <= maximum)
      .sort((a, b) => Math.abs(a.timestamp - timestamp) - Math.abs(b.timestamp - timestamp))[0];
  }

  for (const event of events) {
    const start = event.timestamp;
    const end = start + (duration?.(event) ?? 0) * 60_000;
    const target = end + afterMinutes * 60_000;
    const before = closest(start, start - 20 * 60_000, start);
    const after = closest(target, target - 15 * 60_000, target + 15 * 60_000);
    if (!before || !after) {
      unpaired++;
      continue;
    }
    days.add(dayFor(start));
    changes.push(after.glucose - before.glucose);
  }
  return {
    logged_events: events.length, paired_events: changes.length, paired_days: days.size,
    unmatched_events: unpaired, after_minutes: afterMinutes,
    average_paired_change_mg_dl: changes.length ? round(changes.reduce((sum, change) => sum + change, 0) / changes.length) : null,
  };
}

function exerciseDuration(entry: AnalysisEntry) {
  const minutes = /\b(\d{1,3})\s*(?:-\s*)?(?:minutes?|mins?|m)\b/i.exec(entry.exerciseNote);
  return minutes ? Math.min(300, Number(minutes[1])) : 0;
}

export function calculateStatistics(
  entries: AnalysisEntry[],
  cgm: CgmReading[],
  plan: AnalysisPlan,
  timezone: string,
  config: Config,
  now = Date.now(),
) {
  const clock = makeLocalClock(timezone);
  const dayCache = new Map<number, ReturnType<typeof clock.parts>>();
  const local = (timestamp: number) => {
    const hour = Math.floor(timestamp / 3_600_000);
    let result = dayCache.get(hour);
    if (!result) {
      result = clock.parts(hour * 3_600_000);
      // Half-hour offsets can put two local dates or clock hours in one UTC hour.
      if (result.minute !== 0 || result.second !== 0) return clock.parts(timestamp);
      dayCache.set(hour, result);
    }
    return result;
  };
  const dayFor = (timestamp: number) => {
    const date = local(timestamp);
    return isoDay(Date.UTC(date.year, date.month - 1, date.day));
  };

  const [start, end] = periodBounds(plan, clock, now);
  const within = ({ timestamp }: { timestamp: number }) => timestamp >= start && timestamp <= end;
  const periodEntries = entries.filter(within);
  const manual: LocalReading[] = periodEntries.flatMap((entry) => {
    if (entry.glucose === null || (plan.reading_type !== "all" && entry.readingType !== plan.reading_type)) return [];
    return [{ ...entry, glucose: entry.glucose, day: dayFor(entry.timestamp), hour: local(entry.timestamp).hour }];
  });
  const sensor = plan.reading_type === "all" ? cgm.filter(within) : [];
  const numericSensor: TimedValue[] = [];
  for (const reading of sensor) {
    if (typeof reading.value === "number") numericSensor.push({ timestamp: reading.timestamp, glucose: reading.value });
  }
  const comparable = sensor.length ? numericSensor : manual;
  const exerciseLogs = periodEntries.filter((entry) => exerciseStatus(entry.exerciseNote) === "exercise");
  const mealLogs = periodEntries.filter((entry) => entry.meal);

  function compare(first: TimedValue[], second: TimedValue[]) {
    const a = summary(first, dayFor);
    const b = summary(second, dayFor);
    const enough = [a, b].every((group) => group.count >= config.minReadings && group.days >= config.minDays);
    return {
      first: a, second: b, enough_data: enough,
      difference_first_minus_second: enough && a.average !== null && b.average !== null ? round(a.average - b.average) : null,
    };
  }

  const analyses: Record<string, { enough_data: boolean } & Record<string, unknown>> = {};
  for (const name of plan.analyses) {
    if (name === "basic") {
      analyses.basic = {
        enough_data: !!(sensor.length || manual.length),
        cgm: summarizeCgm(sensor),
        manual: summary(manual, dayFor),
        fasting: summary(manual.filter((row) => row.readingType === "Fasting"), dayFor),
        after_meal: summary(manual.filter((row) => row.readingType === "After Meal"), dayFor),
        logged_meals: mealLogs.length,
        logged_exercise_events: exerciseLogs.length,
      };
    }
    if (name === "range") {
      analyses.range = {
        enough_data: sensor.length > 0,
        ...summarizeCgm(sensor),
        limitations: "Percentage of recorded sensor samples between 70 and 180 mg/dL, inclusive. Gaps in coverage are excluded; this is not a time-weighted estimate. High/Low flags count toward their respective buckets and are excluded from numeric averages.",
      };
    }
    if (name === "meals") {
      const manualComparison = compare(manual.filter((row) => row.readingType === "After Meal"), manual.filter((row) => row.readingType === "Fasting"));
      const paired = activityWindows(mealLogs, numericSensor, 60, dayFor);
      analyses.meals = {
        enough_data: manualComparison.enough_data || paired.paired_events > 0,
        manual_after_meal_vs_fasting: manualComparison,
        cgm_around_logged_meals: paired,
        limitations: "Uses a sensor reading within 20 minutes before the meal and one within 15 minutes of one hour after. Some windows can overlap. Timing is observational and cannot establish causation.",
      };
    }
    if (name === "exercise") {
      const days = new Map<string, Set<string>>();
      for (const entry of periodEntries) {
        const status = exerciseStatus(entry.exerciseNote);
        if (!status) continue;
        const day = dayFor(entry.timestamp);
        const statuses = days.get(day) ?? new Set();
        statuses.add(status);
        days.set(day, statuses);
      }
      const strata = new Map<string, { exercise: LocalReading[]; rest: LocalReading[] }>();
      for (const row of manual) {
        const statuses = days.get(row.day);
        if (!row.readingType || statuses?.size !== 1) continue;
        const block = row.hour - row.hour % 4;
        const key = `${row.readingType}, ${block}:00–${block + 4}:00`;
        const group = strata.get(key) ?? { exercise: [], rest: [] };
        group[statuses.has("exercise") ? "exercise" : "rest"].push(row);
        strata.set(key, group);
      }
      const matched = [...strata].flatMap(([reading_type_and_local_hours, rows]) => rows.exercise.length && rows.rest.length
        ? [{ reading_type_and_local_hours, ...compare(rows.exercise, rows.rest) }]
        : []);
      const paired = activityWindows(exerciseLogs, numericSensor, 30, dayFor, exerciseDuration);
      analyses.exercise = {
        enough_data: matched.some((row) => row.enough_data) || paired.paired_events > 0,
        manual_exercise_vs_explicit_rest: matched,
        cgm_around_logged_exercise: paired,
        limitations: "Sensor pairs use the period around logged exercise, 30 minutes after the end when minutes are in the note and otherwise 30 minutes after the logged timestamp. Missing exercise entries do not mark rest days. Timing is observational.",
      };
    }
    if (name === "sleep") {
      const fasting = manual.filter((row) => row.readingType === "Fasting" && row.sleepHours !== null);
      analyses.sleep = {
        ...compare(fasting.filter((row) => row.sleepHours! < config.sleepCutoff), fasting.filter((row) => row.sleepHours! >= config.sleepCutoff)),
        first_label: "shorter sleep",
        second_label: "longer sleep",
        cutoff_hours: config.sleepCutoff,
        limitations: "Uses sleep recorded with fasting readings, assumed to describe the previous night.",
      };
    }
    if (name === "trend") {
      const windowStart = Number.isFinite(start) ? start : comparable.reduce((earliest, row) => Math.min(earliest, row.timestamp), end);
      const windowEnd = Number.isFinite(start) ? end : comparable.reduce((latest, row) => Math.max(latest, row.timestamp), windowStart);
      const middle = windowStart + (windowEnd - windowStart) / 2;
      const split = (rows: TimedValue[]) => compare(rows.filter((row) => row.timestamp >= middle), rows.filter((row) => row.timestamp < middle));
      analyses.trend = {
        ...split(comparable),
        first_label: "later half", second_label: "earlier half",
        data_source: sensor.length ? "Dexcom CGM" : "manual readings",
        split_at: new Date(middle).toISOString(),
        ...(sensor.length ? {} : { by_reading_type: Object.fromEntries(TYPES.slice(1).map((type) => [type, split(manual.filter((row) => row.readingType === type))])) }),
      };
    }
  }

  const firstSensor = sensor[0]?.timestamp ?? Infinity;
  const firstEntry = periodEntries.reduce((earliest, row) => Math.min(earliest, row.timestamp), Infinity);
  const actualStart = Number.isFinite(start) ? start : Math.min(firstSensor, firstEntry);
  return {
    units: "mg/dL",
    period: { start: Number.isFinite(actualStart) ? new Date(actualStart).toISOString() : null, end: new Date(end).toISOString(), timezone },
    sample: summary(comparable, dayFor),
    source_counts: { cgm: sensor.length, manual: manual.length },
    thresholds: { minimum_readings_per_comparison_group: config.minReadings, minimum_days_per_comparison_group: config.minDays },
    analyses,
  };
}
