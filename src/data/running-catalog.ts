import type { RunningGuide } from "../types";

// Discovery metadata only. A free source link is not a redistribution licence.
// Plan schedules remain with their publishers except the separately OGL-derived
// NHS plan. This is a curated, expandable catalogue, not every plan in existence.
const AM =
  "https://us.humankinetics.com/products/advanced-marathoning-4th-edition";
const FRR = "https://us.humankinetics.com/products/faster-road-racing";
const FRR10K =
  "https://www.human-kinetics.co.uk/9781450470452/faster-road-racing/";
const HIGDON = "https://www.halhigdon.com";
const HANSONS = "https://hansons-running.com/content/training-plans";
const NIKE = "https://www.nike.com/running/training-plans";
const SWAP = "https://swaprunning.com/training-plans";

const pfitzMarathon: RunningGuide[] = [12, 18].flatMap((weeks) =>
  [
    { slug: "55", band: "up to 55 mi/week" },
    { slug: "70", band: "55–70 mi/week" },
    { slug: "85", band: "70–85 mi/week" },
    { slug: "85plus", band: "over 85 mi/week" },
  ].map(({ slug, band }) => ({
    id: `pfitz-am-${weeks}-${slug}`,
    title: `Advanced Marathoning · ${weeks} weeks · ${band}`,
    author: "Pete Pfitzinger & Scott Douglas",
    distances: ["Marathon"],
    level: "Experienced",
    weeks: String(weeks),
    commitment: band,
    description:
      "Fourth-edition book schedule. Match your established base to the book’s entry requirements.",
    sourceUrl: AM,
    access: "book" as const,
  })),
);

const fasterRoad10K: RunningGuide[] = [
  { band: "30–42", base: "25–35", slug: "42" },
  { band: "45–57", base: "40–50", slug: "57" },
  { band: "60–76", base: "55–65", slug: "76" },
].map(({ band, base, slug }) => ({
  id: `pfitz-frr-10k-${slug}`,
  title: `Faster Road Racing · 8K–10K · ${band} mi/week`,
  author: "Pete Pfitzinger & Philip Latter",
  distances: ["8K", "10K"],
  level: "Experienced",
  weeks: "12",
  commitment: `Existing base: ${base} mi/week`,
  description:
    "Book schedule; mileage bands and entry base confirmed in the publisher excerpt.",
  sourceUrl: FRR10K,
  access: "book",
}));

const hansons: RunningGuide[] = [
  [
    "beginner-marathon",
    "Beginner Marathon",
    "Marathon",
    "First marathon with an established running base",
  ],
  ["advanced-marathon", "Advanced Marathon", "Marathon", "Experienced"],
  ["beginner-half", "Beginner Half Marathon", "Half", "Developing"],
  ["advanced-half", "Advanced Half Marathon", "Half", "Experienced"],
  ["couch-10k", "Couch Potato 10K", "10K", "Beginner"],
].map(([id, title, distance, level]) => ({
  id: `hansons-${id}`,
  title: `Hansons · ${title}`,
  author: "Hansons Running",
  distances: [distance],
  level,
  commitment: "See the selected official PDF for frequency and starting load.",
  description:
    "Free publisher download. Read the complete programme before adding your own calendar.",
  sourceUrl: HANSONS,
  access: "free",
}));

const nike: RunningGuide[] = [
  { id: "5k", title: "5K", weeks: "8" },
  { id: "10k", title: "10K", weeks: "8" },
  { id: "half", title: "Half marathon", weeks: "14" },
  { id: "marathon", title: "Marathon", weeks: "18" },
].map(({ id, title, weeks }) => ({
  id: `nike-${id}`,
  title: `Nike Run Club · ${title}`,
  author: "Nike Running",
  distances: [id === "half" ? "Half" : title],
  level: "Multiple levels",
  weeks,
  commitment:
    "Select the programme in Nike’s guide; check its starting requirements.",
  description:
    "Official running plan with guided-run resources. Country and app availability can vary.",
  sourceUrl: NIKE,
  access: "free",
}));

const swap: RunningGuide[] = [
  { id: "50k", title: "50K plans", distance: "50K" },
  { id: "50mi", title: "50-mile plans", distance: "50mi" },
  { id: "100k", title: "100K plans", distance: "100K" },
  { id: "100mi", title: "100-mile plans", distance: "100mi" },
].map(({ id, title, distance }) => ({
  id: `swap-${id}`,
  title: `SWAP · ${title}`,
  author: "David & Megan Roche",
  distances: [distance],
  level: "Established ultra training base",
  commitment:
    "Multiple plans; check the selected programme’s base, terrain and time demands.",
  description:
    "The official catalogue directs plan access to SWAP’s paid Patreon. Duration varies by selected plan.",
  sourceUrl: SWAP,
  access: "paid",
}));

export const runningCatalog: RunningGuide[] = [
  {
    id: "nhs-c25k-guide",
    title: "Couch to 5K",
    author: "NHS",
    distances: ["C25K", "5K"],
    level: "Beginner",
    weeks: "9",
    commitment: "3 run/walk sessions weekly; rest days between.",
    description:
      "Progresses toward 30 minutes of running. Available in TrainKit with original-source attribution.",
    sourceUrl:
      "https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/",
    access: "free",
    embeddedPlanId: "nhs-c25k",
  },
  {
    id: "higdon-5k-novice",
    title: "5K Novice",
    author: "Hal Higdon",
    distances: ["5K"],
    level: "Beginner",
    weeks: "8",
    commitment: "Check the guide’s starting ability and weekly schedule.",
    description: "Free beginner race plan from the author’s official site.",
    sourceUrl: `${HIGDON}/training-programs/5k-training/novice-5k/`,
    access: "free",
  },
  {
    id: "higdon-10k-novice",
    title: "10K Novice",
    author: "Hal Higdon",
    distances: ["10K"],
    level: "Beginner",
    weeks: "8",
    commitment: "Typically 3 runs and 2 cross-training sessions weekly.",
    description:
      "Read the source for its full progression and entry requirements.",
    sourceUrl: `${HIGDON}/training-programs/10k-training/novice-10k/`,
    access: "free",
  },
  {
    id: "higdon-half-novice1",
    title: "Half Marathon Novice 1",
    author: "Hal Higdon",
    distances: ["Half"],
    level: "First half marathon",
    weeks: "12",
    commitment: "Typically 4 runs weekly, plus cross-training.",
    description:
      "First-half programme for runners ready for its starting workload.",
    sourceUrl: `${HIGDON}/training-programs/half-marathon-training/novice-1-half-marathon/`,
    access: "free",
  },
  {
    id: "higdon-marathon-novice1",
    title: "Marathon Novice 1",
    author: "Hal Higdon",
    distances: ["Marathon"],
    level: "First marathon",
    weeks: "18",
    commitment: "Typically 4 runs and 1 cross-training session weekly.",
    description:
      "Free official schedule; assess the first week before starting.",
    sourceUrl: `${HIGDON}/training-programs/marathon-training/novice-1-marathon/`,
    access: "free",
  },
  {
    id: "higdon-marathon-collection",
    title: "Marathon plan collection",
    author: "Hal Higdon",
    distances: ["Marathon"],
    level: "Novice through advanced",
    commitment: "Frequency and duration depend on the selected variant.",
    description:
      "Official collection includes Novice, Intermediate and Advanced choices and additional marathon programmes.",
    sourceUrl: `${HIGDON}/training/marathon-training/`,
    access: "free",
  },
  {
    id: "higdon-ultra50k",
    title: "Ultramarathon 50K",
    author: "Hal Higdon",
    distances: ["50K"],
    level: "Established distance runner",
    weeks: "26",
    commitment: "Typically 5 runs weekly; longest workout 5 hours.",
    description:
      "Published bridge beyond the marathon; not a couch-to-ultra programme.",
    sourceUrl: `${HIGDON}/training-programs/more-training/ultramarathon-50k/`,
    access: "free",
  },
  ...pfitzMarathon,
  ...fasterRoad10K,
  {
    id: "pfitz-frr-5k",
    title: "Faster Road Racing · 5K",
    author: "Pete Pfitzinger & Philip Latter",
    distances: ["5K"],
    level: "Intermediate to advanced",
    commitment: "Select a book schedule matching current mileage.",
    description:
      "Race-specific book programmes; base preparation and recovery guidance included.",
    sourceUrl: FRR,
    access: "book",
  },
  {
    id: "pfitz-frr-half",
    title: "Faster Road Racing · Half Marathon",
    author: "Pete Pfitzinger & Philip Latter",
    distances: ["Half"],
    level: "Intermediate to advanced",
    commitment: "Select the appropriate mileage tier in the book.",
    description:
      "Half-marathon schedules in the original book, distinct from newer online plans.",
    sourceUrl: FRR,
    access: "book",
  },
  {
    id: "pfitz-frr-15k",
    title: "Faster Road Racing · 15K & 10 miles",
    author: "Pete Pfitzinger & Philip Latter",
    distances: ["15K", "10 miles"],
    level: "Intermediate to advanced",
    commitment: "Book-specific mileage tiers; established base required.",
    description:
      "Original race-specific schedules; exact plan details remain in the book.",
    sourceUrl: FRR,
    access: "book",
  },
  {
    id: "pfitz-online",
    title: "Pfitzinger Coaching · online plans",
    author: "Pete Pfitzinger",
    distances: ["5K", "10K", "Half", "Marathon"],
    level: "Multiple levels",
    commitment:
      "Choose by current mileage and training history; online options differ from the books.",
    description:
      "Official paid digital-plan catalogue. Consult its plan listings and FAQ for exact availability.",
    sourceUrl: "https://www.pfitzingercoaching.com/about-the-plans",
    access: "paid",
  },
  {
    id: "daniels-formula",
    title: "Daniels’ Running Formula · fourth edition",
    author: "Jack Daniels",
    distances: ["5K", "10K", "Half", "Marathon", "Ultradistance"],
    level: "Novice fitness to experienced racing",
    commitment:
      "Choose the event and volume-specific programme in the book; no single duration.",
    description:
      "VDOT-based training, fitness plans and event-specific programmes. Schedules are not reproduced here.",
    sourceUrl:
      "https://us.humankinetics.com/products/daniels-running-formula-4th-edition",
    access: "book",
  },
  ...hansons,
  ...nike,
  {
    id: "baa-marathon",
    title: "Boston Marathon · four training levels",
    author: "Boston Athletic Association",
    distances: ["Marathon"],
    level: "Novice through advanced",
    commitment:
      "Four published levels; choose by established mileage and training availability.",
    description:
      "Boston-specific official guidance. Free to read; B.A.A. requires written consent for republication.",
    sourceUrl:
      "https://www.baa.org/races/boston-marathon/info-for-athletes/boston-marathon-training/",
    access: "free",
  },
  {
    id: "galloway-10k",
    title: "Run Walk Run · 10K Training to Finish",
    author: "Jeff Galloway",
    distances: ["10K"],
    level: "Beginner",
    weeks: "12",
    commitment: "See the official purchased plan for the complete schedule.",
    description:
      "Paid finish-focused plan listed by Galloway’s official Final Surge coaching account.",
    sourceUrl: "https://www.finalsurge.com/coach/JeffGalloway",
    access: "paid",
  },
  {
    id: "galloway-half",
    title: "Run Walk Run · Half Marathon Training to Finish",
    author: "Jeff Galloway",
    distances: ["Half"],
    level: "Beginner",
    weeks: "16",
    commitment: "Review the purchased plan’s starting requirements.",
    description:
      "Paid official plan with run/walk training; availability follows the linked catalogue.",
    sourceUrl: "https://www.finalsurge.com/coach/JeffGalloway",
    access: "paid",
  },
  {
    id: "galloway-marathon",
    title: "Run Walk Run · Marathon to Finish",
    author: "Jeff Galloway",
    distances: ["Marathon"],
    level: "First marathon",
    weeks: "30",
    commitment: "Full schedule is currently offered through Galloway 360.",
    description:
      "Official marathon guide explains the approach and directs access to its full plan.",
    sourceUrl: "https://www.jeffgalloway.com/training/marathon-training/",
    access: "paid",
  },
  ...swap,
  {
    id: "relentless-forward-progress",
    title: "Relentless Forward Progress",
    author: "Bryon Powell",
    distances: ["Ultradistance"],
    level: "Aspiring and established ultrarunner",
    commitment:
      "Book-based plans; verify the selected distance, base and duration in your copy.",
    description:
      "The author’s ultramarathon training and racing guide. This listing does not reproduce its plans.",
    sourceUrl:
      "https://www.irunfar.com/relentless-forward-progress-launch-week",
    access: "book",
  },
];
