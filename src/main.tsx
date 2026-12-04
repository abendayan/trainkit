import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AccountGate from "./features/auth";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AccountGate />
  </StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD && !window.__trainkitNative) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
