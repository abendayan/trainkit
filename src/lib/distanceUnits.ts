/** International statute mile, exactly 1609.344 m. Round only for display. */
export const METRES_PER_MILE=1609.344;
export const KM_PER_MILE=METRES_PER_MILE/1000;
export const milesToKm=(miles:number)=>miles*KM_PER_MILE;
export const metricKm=(km:number)=>Number(km.toFixed(2))+" km";
