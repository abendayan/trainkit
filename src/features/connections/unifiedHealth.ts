import type {AppState} from "../../types";
import type {DetailPreferences} from "./detailSync";
import type {NativeHealthStatus} from "./healthRefresh";
import type {TrackStatus} from "./trackCloud";
import {healthTrackId} from "./trackCloud";

export type HealthSyncMode="summaries"|"local"|"cloud";
export type UnifiedHealthSettings={mode:HealthSyncMode;gps:boolean;historyDays:7|28|84};
/** Existing users keep their prior consent. Nothing here writes settings;
 * a new connection may select the full experience, but requires agreement. */
export function currentUnifiedSettings(native:boolean,status:NativeHealthStatus|null,local:DetailPreferences,catalog?:TrackStatus):UnifiedHealthSettings{
  const mode:HealthSyncMode=catalog?.enabled?"cloud":native&&(local.enabled||status?.detailSyncEnabled)?"local":
    native&&status?.enabled===false?"cloud":"summaries";
  const gps=mode==="cloud"?!!catalog?.includeGps:mode==="local"&&local.includeRoute;
  const historyDays=status?.detailSyncEnabled&&[7,28,84].includes(status.detailSyncHistoryDays??0)?status.detailSyncHistoryDays as 7|28|84:local.historyDays;
  return {mode,gps,historyDays};
}
export function localDetailSettings(settings:UnifiedHealthSettings):DetailPreferences{
  return {enabled:settings.mode!=="summaries",includeRoute:settings.mode!=="summaries"&&settings.gps,historyDays:settings.historyDays};
}
/** Reconstruct saved consent from acknowledged scope, not a transient UI flag. */
export function hasSavedHealthConsent(settings:UnifiedHealthSettings,native:boolean,status:NativeHealthStatus|null,local:DetailPreferences,cloud?:TrackStatus):boolean{
  if(!cloud||cloud.enabled!==(settings.mode==="cloud")||
     cloud.includeGps!==(settings.mode==="cloud"&&settings.gps))return false;
  if(!native)return settings.mode==="cloud"?!!cloud.consentId:settings.mode==="summaries"&&!!cloud.consentId;
  if(!status?.available||!status.enabled)return false;
  if(settings.mode==="summaries")return !local.enabled&&!status.detailSyncEnabled;
  if(!local.enabled||local.includeRoute!==settings.gps||local.historyDays!==settings.historyDays)return false;
  if(settings.mode==="local")return !status.detailSyncEnabled;
  if(status.detailSyncEnabled===undefined)return !!cloud.consentId;
  return !!cloud.consentId&&status.detailSyncEnabled===true&&status.detailSyncConsentId===cloud.consentId&&
    status.detailSyncRoute===settings.gps&&status.detailSyncHistoryDays===settings.historyDays;
}
export function detailSuppressedIds(state:AppState):string[]{
  const excluded=new Set(state.insights?.excludedWorkoutIds??[]);
  return [...new Set(state.workouts.filter(w=>w.nativeDetailsDisabled||excluded.has(w.id)||w.track?.format==="fit"||w.track?.format==="tcx")
    .map(healthTrackId).filter((id):id is string=>!!id))].sort();
}
export function unifiedStatus(native:boolean,status:NativeHealthStatus|null,catalog:TrackStatus|undefined,settings:DetailPreferences){
  if(native&&!status)return "Checking Apple Health connection";
  if(native&&!status?.enabled)return "Apple Health not connected on this iPhone";
  if(!native&&!catalog)return "Checking synced Apple Health records";
  if(native&&status?.status==="syncing")return "Syncing Apple Health";
  if(catalog?.enabled){
    if(!native)return "Detailed sync enabled for your account";
    if(status?.detailSyncEnabled&&status.detailSyncConsentId===catalog.consentId)return "Apple Health sync on · background details enabled";
    return settings.enabled?"Apple Health sync on · details while open":"Apple Health sync on · save settings to enable details on this iPhone";
  }
  if(native&&settings.enabled)return "Apple Health sync on · local details";
  return native?"Apple Health sync on · summaries":"Viewing synced Apple Health records";
}
