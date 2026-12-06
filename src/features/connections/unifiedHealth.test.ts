import {describe,it,expect} from "vitest";
import {currentUnifiedSettings,localDetailSettings,detailSuppressedIds,unifiedStatus,hasSavedHealthConsent} from "./unifiedHealth";
import type {NativeHealthStatus} from "./healthRefresh";
import type {TrackStatus} from "./trackCloud";
import type {AppState,Workout} from "../../types";
import {initialState} from "../../lib/storage";
const status:NativeHealthStatus={available:true,enabled:true,status:"ready",pending:false,backgroundDeliveryEnabled:true,lastSyncedAt:null,lastError:null,message:""};
const catalog:TrackStatus={generation:"g",epoch:"e",revision:"r",consentId:"c",enabled:true,includeGps:false};
const local={enabled:false,includeRoute:false,historyDays:28 as const};
describe("unified Apple Health configuration",()=>{
  it("keeps older summary-only or local-only permissions distinct, without assuming GPS consent",()=>{
    expect(currentUnifiedSettings(true,status,local,{...catalog,enabled:false})).toEqual({mode:"summaries",gps:false,historyDays:28});
    expect(currentUnifiedSettings(true,status,{...local,enabled:true,includeRoute:true},{...catalog,enabled:false})).toMatchObject({mode:"local",gps:true});
    expect(currentUnifiedSettings(true,{...status,enabled:false},local,undefined)).toMatchObject({mode:"cloud",gps:false});
    expect(localDetailSettings({mode:"summaries",gps:true,historyDays:84})).toEqual({enabled:false,includeRoute:false,historyDays:84});
    expect(currentUnifiedSettings(false,null,local,catalog)).toMatchObject({mode:"cloud",gps:false});
  });
  it("keeps saved consent checked across remounts, requiring a new confirmation for changed scope",()=>{
    const saved={mode:"cloud" as const,gps:false,historyDays:28 as const};
    const prefs={...local,enabled:true};
    const native={...status,detailSyncEnabled:true,detailSyncConsentId:"c",detailSyncRoute:false,detailSyncHistoryDays:28};
    expect(hasSavedHealthConsent(saved,true,native,prefs,catalog)).toBe(true);
    expect(hasSavedHealthConsent(currentUnifiedSettings(true,native,prefs,catalog),true,native,prefs,catalog)).toBe(true);
    expect(hasSavedHealthConsent({...saved,gps:true},true,native,prefs,catalog)).toBe(false);
    expect(hasSavedHealthConsent({...saved,historyDays:84},true,native,prefs,catalog)).toBe(false);
    expect(hasSavedHealthConsent(saved,true,{...native,detailSyncConsentId:"different"},prefs,catalog)).toBe(false);
    expect(hasSavedHealthConsent(saved,true,native,prefs,undefined)).toBe(false);
    expect(hasSavedHealthConsent(saved,true,native,local,catalog)).toBe(false);
    expect(hasSavedHealthConsent(saved,true,status,prefs,catalog)).toBe(true);
    expect(hasSavedHealthConsent(saved,false,null,local,catalog)).toBe(true);
    expect(hasSavedHealthConsent({mode:"local",gps:false,historyDays:28},true,{...status,detailSyncEnabled:false},prefs,{...catalog,enabled:false})).toBe(true);
    expect(hasSavedHealthConsent({mode:"summaries",gps:false,historyDays:28},true,{...status,detailSyncEnabled:false},local,{...catalog,enabled:false})).toBe(true);
  });
  it("distinguishes foreground detail availability from authorized native delivery",()=>{
    expect(unifiedStatus(true,status,catalog,{...local,enabled:true})).toContain("while open");
    expect(unifiedStatus(true,{...status,detailSyncEnabled:true,detailSyncConsentId:"different"},catalog,local)).toContain("save settings");
    expect(unifiedStatus(true,{...status,detailSyncEnabled:true,detailSyncConsentId:"c"},catalog,local)).toContain("background details enabled");
  });
  it("does not select removed, excluded or independently retained local tracks for native background creation",()=>{
    const w:Workout={id:"healthkit-00000000-0000-4000-8000-000000000001",source:"apple-health",sourceName:"Watch",sport:"run",date:"2026-12-06",durationMin:20,intent:"easy",nativeDetailsDisabled:true};
    const other={...w,id:"healthkit-00000000-0000-4000-8000-000000000002",nativeDetailsDisabled:false};
    const state:AppState={...initialState(),workouts:[w,other],insights:{matches:[],excludedWorkoutIds:[other.id],perWorkout:{},ftpHistory:[]}};
    expect(detailSuppressedIds(state)).toEqual([w.id.slice(10),other.id.slice(10)]);
  });
});
