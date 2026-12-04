/** Short explanations for EXPL workout terminology. The workout's own
 * distances, interval targets and recovery instructions take precedence.
 * Sources: Pfitzinger, Human Kinetics webinar (2013), https://www.humankinetics.com/AcuCustom/Sitename/DAM/091/Marathon_Training_webinar_2013.pdf;
 * Luke Humphrey, https://lukehumphreyrunning.com/marathon-strength-workouts/;
 * Hal Higdon, https://www.halhigdon.com/training-programs/marathon-training/advanced-1-marathon/.
 * Short hill sprints: Pfitzinger & Latter, Faster Road Racing, Elements of
 * Training; publisher https://us.humankinetics.com/products/faster-road-racing.
 */
export function getRunningGuidance(planId: string, detail: string): string[] {
  const notes: string[] = [];
  if (/pfitz/i.test(planId) && /strides|interval|tempo|\bw\/|followed by/i.test(detail)) notes.push("The faster sections are part of the total distance, not extra distance. Complete the remaining distance easily, allowing time to warm up and cool down; this daily schedule does not specify exact warm-up or cool-down distances.");
  if (/pfitz/i.test(planId) && /tune.up|time trial|goal (?:race|marathon)/i.test(detail)) notes.push("The named race or time trial is the faster portion of the day. When the daily distance is larger than the event, the remaining mileage is easy preparation and recovery, not extra racing. The schedule does not divide that remaining mileage into exact warm-up and cool-down amounts.");
  if (/general aerobic/i.test(detail)) notes.push("General aerobic: run at a comfortable, steady aerobic effort.");
  if (/\brecovery\b/i.test(detail)) notes.push("Recovery running: keep the effort easy so you can recover for the next workout.");
  if (/\b(?:medium-long|long run|endurance)\b/i.test(detail)) notes.push("Endurance or long run: run continuously at a controlled aerobic effort unless a faster section is specified.");
  if (/lactate threshold|\bLT\b/i.test(detail)) notes.push("Lactate threshold (LT): a sustained, comfortably hard effort, approximately your current one-hour race effort; follow any more specific race-pace target in the workout.");
  if (/strides/i.test(detail)) notes.push("Strides: run the specified short repetitions with relaxed, quick form; ease back to a jog between repetitions. The source may specify a separate recovery.");
  if (/pfitz/i.test(planId) && /12 sec uphill/i.test(detail)) notes.push("Short uphill sprints: after warming up, run each prescribed 12-second uphill effort fast, close to maximum effort. Walk back downhill and recover fully before repeating. These are short sprints, distinct from the longer uphill VO2max intervals.");
  if (/VO[2₂]\s*max/i.test(detail)) notes.push("VO2max repetitions: use the stated race pace or effort for each repetition and the specified recovery between efforts. Race pace means the sustainable pace for that distance, not sprinting.");
  if (/\bHMP\b/i.test(detail)) notes.push("Half-marathon pace (HMP): your goal half-marathon race pace.");
  if (/hansons/i.test(planId) && /HMP\s*-\s*10\s*s/i.test(detail)) notes.push("Hansons HMP − 10 seconds means 10 seconds per mile faster than goal half-marathon pace, about 6.2 seconds per kilometre faster.");
  if (/marathon pace|\bMP\b/i.test(detail)) notes.push("Marathon pace (MP): the pace you intend to sustain in your goal marathon.");
  if (/hansons/i.test(planId) && /\bMP\s*-\s*10\s*s/i.test(detail)) notes.push("Hansons MP − 10 seconds means 10 seconds per mile faster than goal marathon pace, about 6.2 seconds per kilometre faster.");
  if (/hansons/i.test(planId) && /\beasy\b/i.test(detail)) notes.push("Easy: run at a relaxed effort that allows conversation; keep easy days easy.");
  if (/hansons/i.test(planId) && /Easy.*3\s*[x×]\s*2\s*min.*@\s*MP/i.test(detail)) notes.push("The three 2-minute marathon-pace efforts sit within the day's easy distance. Keep the remaining mileage easy, including between efforts. This entry does not prescribe exact recovery duration or spacing; no fixed interval is added.");
  if (/\ba\.?m\.?.*\bp\.?m\.?/i.test(detail)) notes.push("AM and PM are separate morning and evening runs. The displayed daily distance combines both runs; follow each run's individual prescription rather than doing one continuous run.");
  if (/50%.*(?:interval|time)|(?:interval|time).*50%/i.test(detail)) notes.push("A recovery given as 50% of the interval time means half the time you took for that repetition: for example, a 4-minute repetition has a 2-minute recovery. Follow the stated recovery mode.");
  return notes;
}
