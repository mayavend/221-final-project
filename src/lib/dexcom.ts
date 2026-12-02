export type CgmValue = number | "low" | "high";
export type CgmReading = { timestamp: number; value: CgmValue };

export const MAX_DEXCOM_FILE_BYTES = 12 * 1024 * 1024;
export const MAX_CGM_READINGS = 150_000;
export const DAY_MS = 86_400_000;

function csvRows(csv: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < csv.length; index++) {
    const character = csv[index];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (csv[index + 1] === '"') {
        cell += '"';
        index++;
      } else quoted = false;
    } else if (character === '"' && cell === "") {
      quoted = true;
    } else if (character === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (character === "\r" || character === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
      if (character === "\r" && csv[index + 1] === "\n") index++;
    } else {
      cell += character;
    }
  }

  if (quoted) throw new Error("The CSV contains an unclosed quoted field. Export the file again from Dexcom Clarity.");
  if (row.length || cell) rows.push([...row, cell.trim()]);
  return rows;
}

export function makeLocalClock(timezone: string) {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  function parts(timestamp: number) {
    const fields = format.formatToParts(timestamp);
    const value = (name: string) => Number(fields.find((field) => field.type === name)?.value);
    return {
      year: value("year"), month: value("month"), day: value("day"),
      hour: value("hour"), minute: value("minute"), second: value("second"),
    };
  }

  function wallTime(timestamp: number) {
    const { year, month, day, hour, minute, second } = parts(timestamp);
    return Date.UTC(year, month - 1, day, hour, minute, second);
  }

  function instant(wall: number) {
    // Searching either side of the wall time covers both offsets at a clock change.
    const offsets = new Set([-DAY_MS, DAY_MS].map((delta) => wallTime(wall + delta) - (wall + delta)));
    const candidates = [...offsets].map((offset) => wall - offset).filter((time) => wallTime(time) === wall);
    return candidates.length ? Math.min(...candidates) : NaN;
  }

  return { parts, instant, wallTime };
}

function readTimestamp(value: string, clock: ReturnType<typeof makeLocalClock>) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})?$/i.exec(value);
  if (!match) return NaN;
  const [, y, m, d, h, min, s, fraction, offset] = match;
  const wall = Date.UTC(+y, +m - 1, +d, +h, +min, +s);
  if (new Date(wall).toISOString().slice(0, 19) !== `${y}-${m}-${d}T${h}:${min}:${s}`) return NaN;
  if (offset) return Date.parse(`${y}-${m}-${d}T${h}:${min}:${s}${fraction ?? ""}${offset.toUpperCase()}`);
  return clock.instant(wall) + Number(fraction ?? 0) * 1000;
}

export function parseDexcomCsv(input: string, timezone: string) {
  const csv = input.replace(/^\uFEFF/, "");
  const headerLine = csv.split(/\r?\n/, 30).find((line) => /timestamp.*event type|event type.*timestamp/i.test(line));
  const delimiter = headerLine?.includes(";") ? ";" : ",";
  const rows = csvRows(csv, delimiter);
  let timestampColumn = -1;
  let eventColumn = -1;
  let glucoseColumn = -1;
  let mmol = false;
  const header = rows.findIndex((cells) => {
    const names = cells.map((cell) => cell.toLowerCase());
    timestampColumn = names.findIndex((name) => /^timestamp(?:\s*\(|$)/.test(name));
    eventColumn = names.indexOf("event type");
    glucoseColumn = names.findIndex((name) => /^glucose value\s*\((mg\/dl|mmol\/l)\)$/.test(name));
    mmol = names[glucoseColumn]?.includes("mmol") ?? false;
    return timestampColumn >= 0 && eventColumn >= 0 && glucoseColumn >= 0;
  });
  if (header < 0) {
    throw new Error("Choose a Dexcom Clarity CSV with Timestamp, Event Type, and Glucose Value columns.");
  }

  let clock: ReturnType<typeof makeLocalClock>;
  try {
    clock = makeLocalClock(timezone);
  } catch {
    throw new Error("Choose a valid export time zone, such as America/Los_Angeles or UTC.");
  }
  const readings = new Map<number, CgmReading>();
  let ignored = 0;
  let invalid = 0;
  let duplicates = 0;
  for (let index = header + 1; index < rows.length; index++) {
    const cells = rows[index];
    if (cells.every((cell) => !cell)) continue;
    if (cells[eventColumn]?.toUpperCase() !== "EGV") {
      ignored++;
      continue;
    }
    const timestamp = readTimestamp(cells[timestampColumn] ?? "", clock);
    const glucose = (cells[glucoseColumn] ?? "").toLowerCase();
    const numeric = /^\d+(?:[.,]\d+)?$/.test(glucose) ? Number(glucose.replace(",", ".")) : NaN;
    const value = glucose === "low" || glucose === "high" ? glucose : mmol ? Math.round(numeric * 18.0182 * 10) / 10 : numeric;
    if (!Number.isFinite(timestamp) || timestamp < Date.UTC(1900, 0) || timestamp >= Date.UTC(2200, 0) || (typeof value === "number" && (!Number.isFinite(value) || value <= 0 || value > 2000))) {
      invalid++;
      continue;
    }
    if (readings.has(timestamp)) {
      duplicates++;
      continue;
    }
    readings.set(timestamp, { timestamp, value });
    if (readings.size > MAX_CGM_READINGS) throw new Error("This file exceeds the 150,000-reading beta limit.");
  }

  if (!readings.size) throw new Error(`No usable sensor readings were found${invalid ? ` (${invalid} invalid EGV rows)` : ""}.`);
  return { readings: [...readings.values()], ignored, invalid, duplicates, originalUnits: mmol ? "mmol/L" : "mg/dL" };
}

export function summarizeCgm(readings: CgmReading[]) {
  let numericCount = 0;
  let sum = 0;
  let minimum = Infinity;
  let maximum = -Infinity;
  let low = 0;
  let inRange = 0;
  let high = 0;
  let sensorLow = 0;
  let sensorHigh = 0;
  for (const { value } of readings) {
    if (typeof value === "number") {
      numericCount++;
      sum += value;
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
      if (value < 70) low++;
      else if (value > 180) high++;
      else inRange++;
    } else if (value === "low") {
      low++;
      sensorLow++;
    } else {
      high++;
      sensorHigh++;
    }
  }
  return {
    count: readings.length, numericCount, average: numericCount ? Math.round(sum / numericCount * 100) / 100 : null,
    minimum: numericCount ? minimum : null, maximum: numericCount ? maximum : null,
    inRange, low, high, sensorLow, sensorHigh,
    percentInRange: readings.length ? Math.round(inRange / readings.length * 1000) / 10 : null,
  };
}
