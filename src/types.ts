import type { CoachingJournal } from "./coaching/journal";
import type { CoachingSyncLocal } from "./features/connections/coachingState";
import type { WorkoutFeedback } from "./coaching/feedback";
import type { PlanningState } from "./features/planning";
import type { WorkoutPrescription } from "./coaching/prescriptions";
import type { WorkoutTrack } from "./coaching/tracks";
import type { SegmentReview } from "./coaching/segmentation";
import type { InsightsState } from "./features/insights";
import type { ConnectionsState } from "./features/connections";
import type { AthleteState } from "./features/athlete/model";

export type Sport = "run" | "bike" | "swim";
export type Intent = "easy" | "moderate" | "hard" | "unspecified";
export type WorkoutMetrics = Partial<Record<import("../server/workout-metrics.js").WorkoutMetricKey, number>>;
export interface Workout extends WorkoutMetrics {
  id: string;
  sport: Sport;
  date: string;
  startDate?: string;
  durationMin: number;
  distanceKm?: number;
  rpe?: number;
  intent: Intent;
  source: "manual" | "apple-health" | "demo" | "file";
  sourceName: string;
  notes?: string;
  benchmark?: string;
  track?: WorkoutTrack;
  cloudTrack?: import("./coaching/tracks").CloudTrackPointer;
  /** An explicit removal must not be silently reimported. */
  nativeDetailsDisabled?: boolean;
  segmentReview?: SegmentReview;
  feedback?: WorkoutFeedback;
}
export interface DailyMetric {
  date: string;
  restingHeartRate: number;
  source: string;
}
export interface RecoveryMetric {
  date: string;
  source: string;
  sleepMinutes?: number;
  hrvMs?: number;
}
export interface PlanTemplate {
  sport?: Sport;
  id: string;
  week: number;
  sequence: number;
  title: string;
  durationMin?: number;
  distanceKm?: number;
  detail: string;
  sourceUrl: string;
  dayOffset?: number;
  /** Original source blocks; a calendar time override is not a prescription change. */
  prescription?: WorkoutPrescription;
}
export interface PlanDefinition {
  multiSport?: boolean;
  id: string;
  sport: Sport;
  title: string;
  provider: string;
  weeks: number;
  sessionsPerWeek: number;
  summary: string;
  prerequisite: string;
  sourceUrl: string;
  sourceNote: string;
  mode: "embedded" | "guide";
  attribution?: string;
  sessions: PlanTemplate[];
  calendarMode?: "fixed";
  totalDays?: number;
  goalDayOffset?: number;
  progression?: "skills";
}
export interface RunningGuide {
  id: string;
  title: string;
  author: string;
  distances: string[];
  level: string;
  weeks?: string;
  commitment: string;
  description: string;
  sourceUrl: string;
  access: "free" | "paid" | "book";
  embeddedPlanId?: string;
}
export interface Enrollment {
  id: string;
  planId: string;
  startDate: string;
  trainingDays: number[];
  createdAt: string;
  continueFrom?: { templateId: string; date: string };
}
export interface SessionOverride {
  date?: string;
  status?: "planned" | "done" | "skipped";
  durationMin?: number;
}
export interface ScheduledSession extends PlanTemplate {
  beforeContinuation?: boolean;
  substitutionSource?: { planId: string; templateId: string };
  progression?: "skills";
  enrollmentId: string;
  templateId: string;
  sport: Sport;
  date: string;
  status: "planned" | "done" | "skipped";
  modified?: boolean;
}
export interface Profile {
  name: string;
  weeklyBudgetMin: number;
  daysAvailable: number[];
  weekStartsOn?: 0 | 1;
}
export interface CheckIn {
  date: string;
  fatigue: number;
  stress: number;
  soreness: number;
  notes?: string;
  sleepHours?: number;
  sleepQuality?: number;
  mood?: number;
  motivation?: number;
  pain?: number;
  painLocation?: string;
  illness?: boolean;
  restingHeartRate?: number;
  hrvMs?: number;
}
export interface ImportMetadata {
  importedAt: string;
  workouts: number;
  warnings: string[];
}
export interface AppState {
  planning?: PlanningState;
  insights?: InsightsState;
  connections?: ConnectionsState;
  athlete?: AthleteState;
  coaching?: CoachingJournal;
  /** Device-local consent and merge baseline; omitted from portable backups. */
  coachingSync?: CoachingSyncLocal;
  version: 1;
  profile: Profile;
  enrollments: Enrollment[];
  overrides: Record<string, SessionOverride>;
  workouts: Workout[];
  dailyMetrics: DailyMetric[];
  checkIns: CheckIn[];
  lastImport?: ImportMetadata;
  personalPlans?: PlanDefinition[];
  recoveryMetrics?: RecoveryMetric[];
}
export interface HealthImport {
  workouts: Workout[];
  dailyMetrics: DailyMetric[];
  warnings: string[];
  recordCount: number;
  recoveryMetrics?: RecoveryMetric[];
}
export interface WeeklyPoint {
  week: string;
  minutes: number;
  distanceKm: number;
  sessions: number;
}
