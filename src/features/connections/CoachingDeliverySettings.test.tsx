import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import CoachingDeliverySettings from "./CoachingDeliverySettings";
import type {DeliveryController} from "./useCoachingDelivery";
import type {DeliverySettings} from "./coachingDelivery";

const settings:DeliverySettings={timezone:"Asia/Jerusalem",morning:"05:00",evening:"18:00",weekly:"16:00",postWorkout:true,includeHealth:false};
const noop=()=>undefined;
function render(settings:DeliverySettings|null){
  const controller:DeliveryController={
    view:{version:1,cloudEnabled:true,generation:"generation",revision:settings?"revision":null,settings,entries:[],schedulerConfigured:true},
    busy:false,error:"",refresh:noop,save:noop,remove:noop,
    push:{native:false,view:undefined,device:undefined,busy:false,message:"",enable:noop,disable:noop,refresh:noop},
  };
  return renderToStaticMarkup(<CoachingDeliverySettings controller={controller}/>);
}
describe("server-side coaching consent",()=>{
  it("shows server-confirmed consent as saved after reopening",()=>{
    const html=render(settings);
    expect(html).toContain("Consent saved.");
    expect(html).toMatch(/<input(?=[^>]*type="checkbox")(?=[^>]*checked="")(?=[^>]*disabled="")[^>]*\/> I consent to scheduled server-side coaching/);
    expect(html).toContain("Schedule saved");
    expect(html).toContain("Disable &amp; delete inbox");
  });
  it("never grants consent when no schedule has been saved",()=>{
    const html=render(null);
    expect(html).not.toContain("Consent saved.");
    expect(html).toMatch(/<input(?=[^>]*type="checkbox")(?![^>]*checked="")[^>]*\/> I consent to scheduled server-side coaching/);
    expect(html).toContain("Enable scheduled coaching");
  });
});
