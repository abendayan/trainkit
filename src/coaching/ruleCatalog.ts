/** Curated reference registry. These references support monitoring principles,
 * not validation of Trainkit's rule thresholds or its decisions. */
export const RULE_SOURCES={
  subjective:{title:"Saw, Main & Gastin (2016) — athlete self-report monitoring",url:"https://pubmed.ncbi.nlm.nih.gov/26423706/",strength:"Systematic review of 56 studies",limit:"Supports separate subjective monitoring; does not validate this app's diary scale or a readiness cutoff."},
  load:{title:"IOC consensus on load and injury (2016)",url:"https://doi.org/10.1136/bjsports-2016-096581",strength:"Expert consensus informed by research",limit:"Individual responses vary; does not prescribe a universal change in training."},
  illness:{title:"IOC consensus on load and illness (2016)",url:"https://doi.org/10.1136/bjsports-2016-096572",strength:"Expert consensus informed by research",limit:"Monitoring cannot diagnose illness or establish clearance to exercise."},
  rpe:{title:"Foster et al. (2001) — session RPE",url:"https://pubmed.ncbi.nlm.nih.gov/11708692/",strength:"Original comparative study",limit:"Supports duration and perceived effort as a practical load estimate, not a readiness or injury-risk score."},
  distance:{title:"How much running is too much? (2025)",url:"https://doi.org/10.1136/bjsports-2024-109380",strength:"Prospective observational cohort of 5,205 runners",limit:"A single-session distance association; not a causal or personalized safe-distance threshold. Mostly male, experienced runners."},
  concurrent:{title:"Schumann et al. (2022) — concurrent aerobic and strength training",url:"https://pubmed.ncbi.nlm.nih.gov/34757594/",strength:"Systematic review and meta-analysis of 43 studies",limit:"Concurrent training did not reduce average maximal strength or hypertrophy gains; explosive-strength gains may be attenuated, especially in same-session training. Does not validate a calendar-day cutoff."},
  runningStrength:{title:"Llanos-Lagos et al. (2024) — strength methods and distance-running performance",url:"https://pubmed.ncbi.nlm.nih.gov/38627351/",strength:"Systematic review and meta-analysis; very low to moderate certainty",limit:"Strength training may improve running performance. It does not establish the optimal individual scheduling interval or volume."},
  reliability:{title:"Hopkins (2000) — reliability in sports medicine and science",url:"https://pubmed.ncbi.nlm.nih.gov/10907753/",strength:"Measurement-methodology review",limit:"Supports interpreting observed changes in the context of measurement error; does not validate these sensor flags."},
} as const;
export type RuleSourceId=keyof typeof RULE_SOURCES;
export const RULE_CATALOG={
  symptoms:{version:1,topic:"recovery",priority:0,action:"checkin",sources:["illness","load"],basis:"Current athlete-reported symptoms; a review prompt, not medical clearance."},
  recovery:{version:1,topic:"recovery",priority:1,action:"recovery",sources:["subjective","load"],basis:"At least two distinct recovery measures outside their earlier observed central ranges, including a subjective measure; or a current high-fatigue check-in alongside a demanding session. Product review convention."},
  execution:{version:1,topic:"training",priority:2,action:"workout",sources:["subjective","load"],basis:"Recent explicit stopped-early feedback or an accepted link that conflicts with execution feedback."},
  concurrent:{version:1,topic:"schedule",priority:3,action:"recovery",sources:["concurrent","runningStrength","load"],basis:"At least one planned session in a same/adjacent civil-day demanding pairing. Strength focus is explicitly authored/reported; unknown focus is a review prompt, not a measured conflict. The day window is a product convention."},
  distance:{version:1,topic:"schedule",priority:3,action:"planning",sources:["distance","load"],basis:"Upcoming planned running distance more than 10% above the longest recorded run in the previous 30 calendar days; minimum history coverage is an engineering convention."},
  fueling:{version:1,topic:"fueling",priority:4,action:"workout",sources:["subjective"],basis:"Explicit energy dip, low energy or gastrointestinal-tolerance feedback. This flags reported experience, not a nutrition diagnosis."},
  sensor:{version:1,topic:"training",priority:5,action:"workout",sources:["reliability"],basis:"Athlete-reported sensor distrust or existing recording-quality heuristic flags; raw readings stay unchanged."},
  loadCoverage:{version:1,topic:"training",priority:6,action:"progress",sources:["rpe"],basis:"Possible duplicate records or missing session RPE in the previous seven complete days. Missing effort is not estimated."},
  checkin:{version:1,topic:"recovery",priority:7,action:"checkin",sources:["subjective"],basis:"A demanding planned session in the next 24 calendar-hour window and no check-in for today. An unknown check-in is not a negative signal."},
} as const;
export type RuleId=keyof typeof RULE_CATALOG;
export type RuleAction=typeof RULE_CATALOG[RuleId]["action"];
