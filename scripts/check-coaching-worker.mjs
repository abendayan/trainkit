import assert from "node:assert/strict";
import {buildScheduledReviews} from "../server/generated/coaching-review.mjs";
const rev="00000000-0000-4000-8000-000000000001",stamp="2026-12-04T08:00:00.000Z";
const snapshot={version:1,plan:{profile:{name:"",weeklyBudgetMin:300,daysAvailable:[0,1,2,3,4,5,6],weekStartsOn:0},enrollments:[],overrides:{},personalPlans:[]},athlete:{events:[],equipment:[],strength:[],fuel:[],context:[]},journal:{version:1,observations:[],decisions:[]},insights:{matches:[],excludedWorkoutIds:[],perWorkout:{},ftpHistory:[]},checkIns:[],workouts:[],healthAnnotations:[]};
const d={version:1,revision:rev,settings:{timezone:"Asia/Jerusalem",morning:"05:00",evening:null,weekly:null,postWorkout:false,includeHealth:false},enabledAt:stamp,lastSlots:{},seenWorkouts:[],entries:[]};
assert.equal(buildScheduledReviews({snapshot,revision:rev,updatedAt:stamp},d,undefined,new Date(stamp)).entries[0]?.id,"morning:2026-12-04");
console.log("Node ESM scheduled coaching worker smoke passed.");
