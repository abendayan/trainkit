import type { NativeHealthResult } from "./model";
declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        trainkit?: { postMessage: (message: unknown) => void };
      };
    };
    __trainkitNative?: boolean;
    __trainkitResolve?: (id: string, result: unknown, error?: string) => void;
  }
}
const pending = new Map<
  string,
  {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();
export const nativeHealthAvailable = () =>
  typeof window !== "undefined" &&
  window.__trainkitNative === true &&
  !!window.webkit?.messageHandlers?.trainkit;
export function nativeCall<T>(
  action:
    | "authorize"
    | "readHealth"
    | "readWorkoutTrack"
    | "authorizeWorkoutDetails"
    | "configureHealthDetails"
    | "updateHealthDetailSuppression"
    | "shareBackup"
    | "listCalendars"
    | "readBusyCalendar"
    | "exportPlannedCalendar"
    | "getNativeSession"
    | "presentNativeSignIn"
    | "nativeSignOut"
    | "healthSyncStatus"
    | "enableHealthSync"
    | "disableHealthSync"
    | "syncHealthNow"
    | "updateHealthWorkoutAccess"
    | "deleteCloudHealth"
    | "coachingPushStatus"
    | "coachingPushToken"
    | "confirmCoachingPush"
    | "consumeCoachingPushOpen"
    | "disableCoachingPush",
  payload?: unknown,
): Promise<T> {
  if (!nativeHealthAvailable())
    return Promise.reject(
      new Error(
        "Apple Health automatic refresh requires the native iPhone companion.",
      ),
    );
  window.__trainkitResolve = (id, result, error) => {
    const call = pending.get(id);
    if (!call) return;
    clearTimeout(call.timer);
    pending.delete(id);
    if (error) call.reject(new Error(error));
    else call.resolve(result);
  };
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(
        new Error("The native request timed out. Reopen the app and retry."),
      );
    }, 120000);
    pending.set(id, { resolve: (value) => resolve(value as T), reject, timer });
    window.webkit!.messageHandlers!.trainkit!.postMessage({
      id,
      action,
      payload,
    });
  });
}
export const readNativeHealth = () =>
  nativeCall<NativeHealthResult>("readHealth");
