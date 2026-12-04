import type { PlanDefinition } from "../types";

const sourceUrl = "https://www.usms.org/alts/alts_aprilvolunteerguide.pdf";

const stages = [
  {
    title: "Bubbles and bobs",
    detail: "Before entering, tell your instructor about your experience, concerns and goals. If needed, sit at the edge, touch the water and enter gradually when ready. Use the ladder or steps into standing-depth water, with your instructor beside you; know how to reach the exit. Hold the wall and practise blowing bubbles at the surface. When comfortable, bend your knees to briefly put your face and then head in the water, blowing out; stand up and breathe in through your mouth. Return to the surface whenever you need a breath.\nProgress when: You are comfortable entering, holding the wall and doing the breathing practice with your instructor. Go back a step whenever needed.",
  },
  {
    title: "Front float",
    detail: "Hold the wall with straight arms and lean forward. Take a normal breath, briefly place your face in the water and let your body relax toward the surface. Your instructor stays close; keep the wall within reach. Raise your face to breathe whenever needed and stand.\nProgress when: You can relax into a supported front float and return to breathing comfortably, with your instructor's guidance.",
  },
  {
    title: "Stand up from a float",
    detail: "From a supported front float, lift your head, press down with both hands and bring both knees toward your chest, then place both feet beneath you on the pool floor. Practise at the wall with your instructor until you can recover comfortably.\nProgress when: You can return from a float to a stable standing position with your instructor's guidance.",
  },
  {
    title: "Back float",
    detail: "Hold the wall in standing-depth water. Bend your knees, let your shoulders settle in the water and tilt your head back as you relax. Breathe normally. Your instructor stays beside you and helps as needed; reduce support only when comfortable. To stand, lift your head, bring your knees toward your chest and press your hands through the water as your feet find the floor.\nProgress when: You can relax and breathe in a supported back float and recover to standing with your instructor's guidance.",
  },
  {
    title: "Front glide",
    detail: "At the wall, hold on with one hand, place both feet against the wall and extend your other arm forward. Take a normal breath, briefly place your face in the water, release the wall and bring your hands together with arms straight. Push gently, staying within standing depth and your instructor's reach. Stand and breathe whenever needed.\nProgress when: You can glide comfortably and return to standing with your instructor's guidance.",
  },
  {
    title: "Back glide",
    detail: "Hold the wall with your feet against it in a crouch. Look up with your ears in the water. With your instructor close, release the wall and push off gently, lifting your hips and letting your arms rest at your sides. Breathe normally and return to standing when ready.\nProgress when: You can glide comfortably on your back and recover to standing with your instructor's guidance.",
  },
  {
    title: "Flutter kick",
    detail: "Hold the wall and practise a small, even kick with relaxed knees and loose ankles. Keep the motion controlled in the water. When comfortable, add the kick to your glide with your instructor nearby; stand and breathe whenever needed. Your instructor can suggest an alternative if the flutter kick does not move you forward.\nProgress when: You can practise the kick and add it to a comfortable glide with your instructor's guidance.",
  },
  {
    title: "Link arms and kick",
    detail: "With your instructor beside you in standing-depth water, push gently into a front glide, add your flutter kick, then alternate long arm strokes: reach forward, pull alongside the body and recover the arm. Practise briefly and comfortably; stand and breathe whenever needed. The source's breath-hold distance challenge is omitted for safety.\nProgress when: You can combine the movements comfortably and return to standing with your instructor's guidance.",
  },
  {
    title: "Freestyle with breathing",
    detail: "At the wall, hold on with the hand opposite your chosen breathing side. With your face in the water, blow bubbles while moving the free arm; as that arm reaches your side, turn your head to breathe in, keeping an ear in the water. Practise the rhythm with your instructor, then add a breath to a short, comfortable swim in standing-depth water. Stand whenever you need to breathe or rest. Return to wall practice whenever helpful.\nProgress when: You can coordinate a comfortable breath with the arm movement under your instructor's guidance. Continue practising at your own pace.",
  },
];

export const learnToSwimPlan: PlanDefinition = {
  id: "usms-learn-to-swim",
  sport: "swim",
  title: "Learn to swim: adult foundations",
  provider: "U.S. Masters Swimming",
  progression: "skills",
  weeks: 9,
  sessionsPerWeek: 1,
  summary: "A self-paced, instructor-led study companion for adults beginning in the water. Work through the skills in order and repeat each as needed.",
  prerequisite: "No swimming ability required. Practise with a qualified adult swim instructor in the water, in a supervised pool and standing-depth water. Know the exit. Never practise alone; breathe whenever needed and stop and stand immediately if uncomfortable.",
  sourceUrl,
  sourceNote: "Based on the nine skills in the U.S. Masters Swimming Adult Learn-to-Swim Volunteer Teacher Swim Lesson Guide's general teaching progression. Trainkit groups them into skill stages as a study companion, not a USMS certification course. The calendar's single preferred practice weekday books only the first uncompleted stage; it is an app choice, not a USMS frequency or deadline. Progress when your instructor sees the skill and you are comfortable; repeat or return to earlier skills as needed. Safety adaptations omit timed or increasing breath holds and breath-hold distance challenges: do not hyperventilate or test how long or far you can hold your breath; breathe whenever needed. See CDC drowning prevention: https://www.cdc.gov/drowning/prevention/index.html.",
  mode: "embedded",
  attribution: "U.S. Masters Swimming, Adult Learn-to-Swim Volunteer Teacher Swim Lesson Guide; teaching progressions credited to Bill Meier",
  sessions: stages.map((stage, index) => ({
    id: `usms-learn-to-swim-stage-${index + 1}`,
    week: index + 1,
    sequence: 1,
    title: stage.title,
    detail: stage.detail,
    sourceUrl,
  })),
};
