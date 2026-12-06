// All attachment coordinates use the unscaled vehicle's local metre frame.
export const brakeGrip={x:.35,y:1.68,z:.21,halfWidth:.066,loopHeight:.115,travel:.235};
export const brakeGuideY=2.51;
export function brakePull(descent,side){
  const turn=Math.min(1,Math.max(0,-side*descent.bank/.25));
  return brakeGrip.travel*Math.min(1,turn+(descent.flare||0));
}
