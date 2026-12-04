import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Download,
  ExternalLink,
  LoaderCircle,
  Search,
} from "lucide-react";
import type { Enrollment, PlanDefinition } from "../types";
import { fetchExplCatalog, importExplPlan } from "../lib/expl";

interface Props {
  onImport: (plan: PlanDefinition, enrollment: Enrollment) => void;
  onCancel: () => void;
}
function defaultRaceDate() {
  const d = new Date();
  d.setDate(d.getDate() + 140);
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function ExplImport({ onImport, onCancel }: Props) {
  const [catalog, setCatalog] = useState<{ name: string; file: string }[]>([]);
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [raceDate, setRaceDate] = useState(defaultRaceDate);
  const [dateAnchor, setDateAnchor] = useState<"race" | "final">("race");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const filtered = useMemo(
    () =>
      catalog.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())),
    [catalog, query],
  );
  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError("");
    fetchExplCatalog(controller.signal)
      .then((plans) => {
        if (controller.signal.aborted) return;
        setCatalog(plans);
        setSelected(
          plans.find((p) => /pfitz.*55.*18-week/i.test(p.name))?.file ??
            plans[0]?.file ??
            "",
        );
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error
              ? e.message
              : "Could not load the source catalog.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [retry]);

  async function importSelected() {
    const choice = catalog.find((p) => p.file === selected);
    if (!choice) {
      setError("Choose a plan from the source catalog.");
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError("");
    try {
      const result = await importExplPlan(
        choice.file,
        choice.name,
        raceDate,
        controller.signal,
        dateAnchor,
      );
      if (!controller.signal.aborted) onImport(result.plan, result.enrollment);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error ? e.message : "Could not import this plan.",
        );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void importSelected();
      }}
    >
      <p>
        Choose a real schedule from EXPL.SPACE and your target date. Trainkit
        preserves the source’s day-by-day order, including rest days and any
        recovery after the race.
      </p>
      <a
        className="text-button"
        href="https://www.expl.space/plan"
        target="_blank"
        rel="noopener noreferrer"
      >
        View EXPL.SPACE <ExternalLink size={15} />
      </a>
      {catalog.length > 0 ? (
        <>
          <label>
            Find a plan by coach, distance or mileage
            <div style={{ position: "relative" }}>
              <Search
                size={16}
                aria-hidden="true"
                style={{
                  position: "absolute",
                  left: 12,
                  top: 16,
                  pointerEvents: "none",
                }}
              />
              <input
                type="search"
                placeholder="e.g. Pfitzinger, Hansons, 5K…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ paddingLeft: 36 }}
              />
            </div>
          </label>
          <label>
            Source plan
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              required
              disabled={busy}
            >
              {!filtered.some((p) => p.file === selected) && selected ? (
                <option value={selected}>
                  {catalog.find((p) => p.file === selected)?.name}
                </option>
              ) : null}
              {filtered.map((p) => (
                <option key={p.file} value={p.file}>
                  {p.name}
                </option>
              ))}
            </select>
            <small>
              {filtered.length} of {catalog.length} source schedules match. The
              catalog is loaded from EXPL.SPACE.
            </small>
          </label>
          <label>
            Align my date to
            <select
              value={dateAnchor}
              onChange={(e) =>
                setDateAnchor(e.target.value as "race" | "final")
              }
              disabled={busy}
            >
              <option value="race">
                Goal race (final day for a base plan)
              </option>
              <option value="final">
                Final source day, including post-race recovery
              </option>
            </select>
          </label>
          <label>
            <span>
              <CalendarDays
                size={15}
                style={{ verticalAlign: "middle", marginRight: 6 }}
              />
              {dateAnchor === "race"
                ? "Goal race / base-plan end date"
                : "Final source day"}
            </span>
            <input
              type="date"
              value={raceDate}
              onChange={(e) => setRaceDate(e.target.value)}
              min="2000-01-01"
              max="2199-12-31"
              required
              disabled={busy}
            />
          </label>
          <p className="tiny muted">
            Choose a goal date far enough ahead for the full programme. Dates
            before today remain in the calendar; the app never silently
            compresses a plan. Distances are converted from the source’s miles
            to kilometres.
          </p>
        </>
      ) : busy ? (
        <p role="status">
          <LoaderCircle size={18} className="spin" /> Loading the original plan
          catalog…
        </p>
      ) : null}
      <div className="info-strip">
        <ExternalLink size={18} />
        <p>
          EXPL.SPACE is a community transcription. Use the original book for the
          workout methods, preparation and prerequisites, and check imported
          entries against it. This app does not claim author endorsement.
        </p>
      </div>
      {error ? (
        <div className="alert error" role="alert">
          <span>{error}</span>
          {!catalog.length ? (
            <button
              className="text-button"
              type="button"
              onClick={() => setRetry((n) => n + 1)}
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="form-actions">
        <button
          className="button secondary"
          type="button"
          onClick={() => {
            abort.current?.abort();
            onCancel();
          }}
        >
          Cancel
        </button>
        <button
          className="button primary"
          disabled={busy || !selected}
          type="submit"
        >
          {busy ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Download size={16} />
          )}{" "}
          {busy && catalog.length ? "Importing…" : "Import to my calendar"}
        </button>
      </div>
    </form>
  );
}
