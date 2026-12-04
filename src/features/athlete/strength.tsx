import { useState } from "react";
import { SourceLink } from "../../components/Primitives";

export const strengthExercises = [
  {
    id: "sit",
    name: "Sit-to-stand",
    dose: "5 slow repetitions",
    equipment: "Stable chair",
    cue: "Feet apart; lean forward. Rise using your legs, then sit slowly.",
  },
  {
    id: "squat",
    name: "Mini-squat",
    dose: "5 repetitions",
    equipment: "Stable chair for support",
    cue: "Hold the chair. Bend your knees comfortably, back straight; return to standing.",
  },
  {
    id: "calf",
    name: "Calf raise",
    dose: "5 repetitions",
    equipment: "Stable chair for support",
    cue: "Hold the chair. Slowly raise both heels, then lower with control.",
  },
  {
    id: "wall",
    name: "Wall press-up",
    dose: "3 sets of 5–10 repetitions",
    equipment: "Clear wall",
    cue: "Hands at chest height. Bend your elbows beside you, then press away; keep your back straight.",
  },
  {
    id: "curl",
    name: "Biceps curl",
    dose: "3 sets of 5 per arm",
    equipment: "Light weights or water bottles",
    cue: "Keep elbows by your sides. Lift toward your shoulders, then lower slowly.",
  },
] as const;

/** Original schematic, controlled by the learner; it is not a timed workout. */
function Movement({ id, name }: { id: string; name: string }) {
  const [end, setEnd] = useState(false);
  const seated = id === "sit" && !end;
  const squat = id === "squat" && end;
  const bodyX = id === "wall" ? (end ? 84 : 70) : 70;
  const y = seated || squat ? 15 : id === "calf" && end ? -8 : 0;
  return (
    <div className="movement-demo">
      <svg
        viewBox="0 0 160 145"
        role="img"
        aria-label={`${name}, ${end ? "second" : "starting"} position schematic`}
      >
        <path d="M20 130h120" stroke="#9eac99" strokeWidth="2" />
        {id === "wall" ? (
          <path d="M121 15v115" stroke="#9eac99" strokeWidth="5" />
        ) : id !== "curl" ? (
          <path
            d="M96 55v75M96 85h28v45"
            stroke="#9eac99"
            strokeWidth="4"
            fill="none"
          />
        ) : null}
        <g stroke="#153d37" strokeWidth="6" strokeLinecap="round" fill="none">
          <circle cx={bodyX} cy={26 + y} r="10" />
          <path
            d={`M${bodyX} ${40 + y} L${id === "wall" ? 61 : 70} ${82 + y}`}
          />
          <path
            d={
              seated
                ? "M70 97h-24l-2 28m26-28h24l-2 28"
                : squat
                  ? "M70 97l-17 10 5 20m12-30 17 10-5 20"
                  : `M${id === "wall" ? 61 : 70} ${82 + y}l-15 ${43 - y}m15-${43 - y} 15 ${43 - y}`
            }
          />
          <path
            d={
              id === "curl"
                ? end
                  ? "M70 50L53 72 48 49M70 50L87 72 92 49"
                  : "M70 50L53 72 48 93M70 50L87 72 92 93"
                : id === "wall"
                  ? `M${bodyX} ${50 + y}L103 68 119 52`
                  : `M${bodyX} ${50 + y}L89 ${68 + y} 96 60`
            }
          />
        </g>
        {id === "curl" ? (
          <g fill="#729561">
            <rect x="41" y={end ? 40 : 89} width="14" height="10" rx="2" />
            <rect x="85" y={end ? 40 : 89} width="14" height="10" rx="2" />
          </g>
        ) : null}
      </svg>
      <button
        className="button secondary"
        type="button"
        aria-pressed={end}
        onClick={() => setEnd(!end)}
      >
        {end ? "Show start position" : "Show next position"}
      </button>
    </div>
  );
}
export default function StrengthGuide() {
  return (
    <div className="strength-guide">
      <p>
        A gentle starting routine, adapted from NHS strength exercises. Use a
        stable, non-wheeled chair; build gradually. The NHS suggests twice
        weekly. These are foundations, not a complete endurance performance
        programme.
      </p>
      <p>
        <strong>Rest:</strong> the source gives no timed rest prescription.
        Pause between sets until comfortable and ready; choose your own total
        calendar time. Stop a movement if it causes pain.
      </p>
      {strengthExercises.map((e) => (
        <details key={e.id}>
          <summary>
            {e.name} · {e.dose}
          </summary>
          <p>{e.cue}</p>
          <p>
            <strong>Equipment:</strong> {e.equipment}
          </p>
          <Movement id={e.id} name={e.name} />
        </details>
      ))}
      <SourceLink href="https://www.nhs.uk/live-well/exercise/strength-exercises/">
        NHS source · adapted under the Open Government Licence
      </SourceLink>
      <p className="tiny muted">
        Illustrations are original Trainkit schematics. The written cues above
        describe the movement; the drawings do not assess technique.
      </p>
    </div>
  );
}
