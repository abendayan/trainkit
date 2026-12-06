import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Bike, Waves, Footprints, X, ArrowUpRight } from "lucide-react";
import type { Sport } from "../types";
export const sportNames: Record<Sport, string> = {
  run: "Running",
  bike: "Cycling",
  swim: "Swimming",
};
export function SportIcon({
  sport,
  size = 20,
}: {
  sport: Sport;
  size?: number;
}) {
  const Icon = sport === "run" ? Footprints : sport === "bike" ? Bike : Waves;
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}
export function SportBadge({
  sport,
  label = true,
}: {
  sport: Sport;
  label?: boolean;
}) {
  return (
    <span className={`sport-badge ${sport}`}>
      <SportIcon sport={sport} size={15} />
      {label ? sportNames[sport] : null}
    </span>
  );
}
export function SourceLink({
  href,
  children = "View original source",
}: {
  href: string;
  children?: ReactNode;
}) {
  if (!href.startsWith("https://")) return null;
  return (
    <a
      className="source-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  );
}
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode | ((guard: (action: () => void) => void) => ReactNode);
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const keepEditing = () => {
    setPendingAction(null);
    requestAnimationFrame(() => returnFocus.current?.focus());
  };
  const guard = (action: () => void) => {
    if (!dirty.current) { action(); return; }
    returnFocus.current = document.activeElement as HTMLElement | null;
    setPendingAction(() => action);
  };
  const requestClose = () => guard(onClose);
  useEffect(() => {
    const d = ref.current;
    const before = document.activeElement as HTMLElement | null;
    d?.showModal();
    return () => {
      d?.close();
      before?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "wide" : ""}`}
      aria-labelledby="dialog-title"
      onCancel={(event) => { event.preventDefault(); if (pendingAction) keepEditing(); else requestClose(); }}
      onInputCapture={() => { dirty.current = true; }}
      onChangeCapture={() => { dirty.current = true; }}
      onClickCapture={event => {
        if (event.target instanceof Element && event.target.closest('form button[aria-pressed], form button[data-draft-change]')) dirty.current = true;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pendingAction) requestClose();
      }}
    >
      <div className="modal-header">
        <div>
          <h2 id="dialog-title">{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        <button
          className="icon-button"
          aria-label="Close dialog"
          disabled={!!pendingAction}
          onClick={requestClose}
        >
          <X size={21} />
        </button>
      </div>
      <div className="modal-body" inert={!!pendingAction}>{typeof children === "function" ? children(guard) : children}</div>
      {pendingAction && <div className="discard-prompt" role="alert">
        <strong>Discard your changes?</strong>
        <p>Your entry hasn’t been saved.</p>
        <div className="button-row">
          <button className="button primary" autoFocus onClick={keepEditing}>Keep editing</button>
          <button className="button secondary" onClick={() => { dirty.current = false; setPendingAction(null); pendingAction(); }}>Discard changes</button>
        </div>
      </div>}
    </dialog>
  );
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-mark">
        <Waves size={28} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function AthleticArt() {
  return (
    <svg
      className="athletic-art"
      viewBox="0 0 420 280"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M18 263C94 224 84 144 163 129S309 156 402 42"
        stroke="#a3bc87"
        strokeWidth="1"
      />
      <path
        d="M14 240C96 207 91 117 169 108S315 134 394 19"
        stroke="#739777"
        strokeWidth="1"
      />
      <path
        d="M5 216C96 185 99 91 174 88S319 113 383 0"
        stroke="#507c66"
        strokeWidth="1"
      />
      <ellipse cx="222" cy="251" rx="125" ry="8" fill="#102f2b" opacity=".4" />
      <path
        d="m208 154 49 37-18 53M201 152l-39 49-47 17"
        stroke="#d8ee94"
        strokeWidth="19"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="m206 154 24-57-32-13-20 38"
        stroke="#f7f8f5"
        strokeWidth="23"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="m224 104 33 23 35-18M200 90l-29-20-34 13"
        stroke="#e7c8ad"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="240" cy="67" r="15" fill="#e7c8ad" />
      <path d="M225 65q-1-24 21-18l11 12-19-2-5 11" fill="#122e2a" />
      <path
        d="m238 245 23 1M111 218l-15 11"
        stroke="#f7f8f5"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <circle cx="333" cy="203" r="32" stroke="#537c63" />
      <circle cx="333" cy="203" r="24" stroke="#537c63" />
      <path d="M26 270h370" stroke="#739777" />
      <path d="M304 232h59" stroke="#739777" strokeDasharray="3 5" />
    </svg>
  );
}
