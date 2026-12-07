import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AccountGate from "./features/auth";
import LegacyDeviceRecovery from "./features/auth/LegacyDeviceRecovery";
import "./styles.css";
import "./mobile.css";
import "./brand.css";

const originalHost = window.location.hostname === "trainkit-gamma.vercel.app";
const recoverPreviousDevice = originalHost &&
  new URLSearchParams(window.location.search).get("recover-device") === "1";

if (originalHost && !recoverPreviousDevice) {
  const destination = new URL("https://trainkit.dev/");
  destination.pathname = window.location.pathname;
  destination.search = window.location.search;
  destination.hash = window.location.hash;
  window.location.replace(destination.href);
} else {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {recoverPreviousDevice ? <LegacyDeviceRecovery /> : <AccountGate />}
    </StrictMode>,
  );
}

if ("serviceWorker" in navigator && import.meta.env.PROD && !window.__trainkitNative && !originalHost) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
