import type { PlanDefinition, PlanTemplate, Sport } from "../types";

export const personalPlanTemplate = `week,session,sport,title,duration_min,distance_km,notes
1,1,run,My easy run,30,,Use the instructions from my own plan
1,2,run,My second run,,5,Record my route and effort afterwards
2,1,run,Next week's session,35,,Replace these example rows with my schedule
`;

// A bounded RFC 4180-style reader: quoted commas/newlines and doubled quotes are accepted.
function readCsv(text: string): string[][] {
  if (text.length > 2_000_000)
    throw new Error("This schedule is too large. Use a CSV smaller than 2 MB.");
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false,
    afterQuote = false;
  const input = text.replace(/^\uFEFF/, "");
  const finishCell = () => {
    row.push(cell.trim());
    cell = "";
    afterQuote = false;
  };
  const finishRow = () => {
    finishCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
    if (rows.length > 1501)
      throw new Error("Use at most 1,500 sessions per schedule.");
  };
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        afterQuote = true;
      } else cell += char;
    } else if (char === ",") finishCell();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      finishRow();
    } else if (char === '"' && !cell.trim() && !afterQuote) {
      quoted = true;
      cell = "";
    } else if (afterQuote && char.trim())
      throw new Error("Unexpected text after a quoted CSV field.");
    else cell += char;
  }
  if (quoted)
    throw new Error("A quoted CSV field is missing its closing quote.");
  if (cell.length || row.length) finishRow();
  return rows;
}

function optionalPositive(
  value: string,
  max: number,
  label: string,
  line: number,
): number | undefined {
  if (!value) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > max)
    throw new Error(
      `Row ${line}: ${label} must be greater than zero and at most ${max}.`,
    );
  return number;
}

export function parsePersonalPlanCsv(
  text: string,
  title: string,
  sourceUrl = "",
): PlanDefinition {
  const cleanTitle = title.trim();
  if (!cleanTitle || cleanTitle.length > 120)
    throw new Error("Give your plan a title of 1–120 characters.");
  if (sourceUrl) {
    try {
      if (new URL(sourceUrl).protocol !== "https:") throw new Error();
    } catch {
      throw new Error("The optional source link must be a full https:// URL.");
    }
  }
  const rows = readCsv(text);
  if (rows.length < 2)
    throw new Error("Add at least one workout below the CSV header.");
  const headers = rows[0].map((h) => h.toLowerCase());
  const expected = [
    "week",
    "session",
    "sport",
    "title",
    "duration_min",
    "distance_km",
    "notes",
  ];
  if (
    headers.length !== expected.length ||
    headers.some((h, i) => h !== expected[i])
  ) {
    throw new Error(
      `Use these CSV columns in order: ${expected.join(", ")}. Download the example to get started.`,
    );
  }
  let sport: Sport | undefined;
  const seen = new Set<string>();
  const sessions: PlanTemplate[] = rows.slice(1).map((r, index) => {
    const line = index + 2;
    if (r.length !== expected.length)
      throw new Error(
        `Row ${line}: expected seven columns. Put text containing commas inside double quotes.`,
      );
    const [weekText, sequenceText, sportText, name, duration, distance, notes] =
      r;
    const week = Number(weekText),
      sequence = Number(sequenceText);
    if (!Number.isInteger(week) || week < 1 || week > 104)
      throw new Error(`Row ${line}: week must be between 1 and 104.`);
    if (!Number.isInteger(sequence) || sequence < 1 || sequence > 7)
      throw new Error(
        `Row ${line}: session must be between 1 and 7 (one session per training day).`,
      );
    if (!["run", "bike", "swim"].includes(sportText))
      throw new Error(`Row ${line}: sport must be run, bike or swim.`);
    if (sport && sport !== sportText)
      throw new Error(
        "Use one sport per personal plan. Import each sport separately.",
      );
    sport = sportText as Sport;
    if (!name || name.length > 120)
      throw new Error(`Row ${line}: use a workout title of 1–120 characters.`);
    if (notes.length > 2000)
      throw new Error(`Row ${line}: keep notes under 2,000 characters.`);
    const durationMin = optionalPositive(
      duration,
      2880,
      "duration in minutes",
      line,
    );
    const distanceKm = optionalPositive(
      distance,
      1000,
      "distance in kilometres",
      line,
    );
    if (!durationMin && !distanceKm)
      throw new Error(
        `Row ${line}: include duration_min, distance_km, or both.`,
      );
    const key = `${week}-${sequence}`;
    if (seen.has(key))
      throw new Error(
        `Row ${line}: week ${week}, session ${sequence} appears twice.`,
      );
    seen.add(key);
    return {
      id: `w${week}s${sequence}`,
      week,
      sequence,
      title: name,
      durationMin,
      distanceKm,
      detail: notes || "Follow the instructions in your own plan.",
      sourceUrl,
    };
  });
  sessions.sort((a, b) => a.week - b.week || a.sequence - b.sequence);
  const counts = new Map<number, number>();
  sessions.forEach((s) => counts.set(s.week, (counts.get(s.week) ?? 0) + 1));
  for (const [week, count] of counts) {
    const weekSessions = sessions.filter((s) => s.week === week);
    if (weekSessions.some((s, i) => s.sequence !== i + 1))
      throw new Error(
        `Week ${week}: number sessions consecutively from 1 to ${count}.`,
      );
  }
  const weeks = Math.max(...sessions.map((s) => s.week));
  return {
    id: `personal-${crypto.randomUUID()}`,
    sport: sport!,
    title: cleanTitle,
    provider: "Your own schedule",
    weeks,
    sessionsPerWeek: Math.max(...counts.values()),
    summary: "A schedule you imported from your own training plan.",
    prerequisite:
      "Check the original plan’s experience and training requirements before starting.",
    sourceUrl,
    sourceNote:
      "User-provided schedule. Calendar placement follows your chosen days; Trainkit has not verified this against the author’s original plan.",
    mode: "embedded",
    sessions,
  };
}
