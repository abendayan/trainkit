import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {initialState} from "../lib/storage";
import CoachingBriefingPanel from "./CoachingBriefingPanel";
describe("coaching briefing surface",()=>{
  it("surfaces today's briefing, tomorrow, Friday review and limitations without manual generation",()=>{
    const noop=()=>{};
    const html=renderToStaticMarkup(<CoachingBriefingPanel state={initialState()} schedule={[]} today="2026-12-04" recommendations={[]} actions={{onSession:noop,onReport:noop,onStrength:noop,onFuel:noop}} onJournal={noop} onCheckin={noop} onRecovery={noop} onCalendar={noop} onSave={noop}/>);
    expect(html).toContain("coaching briefing");expect(html).toContain("Tomorrow");expect(html).toContain("Friday weekly review");expect(html).toContain("Automatic post-workout reviews");expect(html).toContain("No exact-time closed-app delivery");
  });
});
