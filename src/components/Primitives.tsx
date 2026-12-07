import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Bike, Waves, Footprints, X, ArrowUpRight } from "lucide-react";
import type { Sport } from "../types";
export const sportNames: Record<Sport, string> = {
  run: "Running",
  bike: "Cycling",
  swim: "Swimming",
};
/** One versioned artwork shared by web, installed web app and iOS web bundle.
 * Decorative when paired with the Trainkit wordmark or a page title. */
export function BrandMark({className=""}:{className?:string}){
  return <img className={["brand-mark",className].filter(Boolean).join(" ")} src="/trainkit-flow-192.png" width={192} height={192} alt="" aria-hidden="true" draggable={false}/>;
}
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
export function AthleticArt(){
  return <img className="athletic-art brand-hero-art" src="/trainkit-flow-512.png" width={512} height={512} alt="" aria-hidden="true" draggable={false}/>;
}
