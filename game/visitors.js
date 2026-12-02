// Extra walking routes at the west gate and field complement PKU-3D's mapped promenades.
const locations=[
  [[[-472,-156],[-472,-142]],[[-467,-150],[-455,-149]]],
  [[[275,693],[285,682]]]
];
export function visitorPaths(w){
  return locations.flatMap(choices=>{
    const path=choices.find(([a,b])=>{
      const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.25);let prev=a;
      for(let i=0;i<=n;i++){
        const t=i/n,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
        if(!w.allowed(p)||w.crosses(prev,p)||Math.abs(w.surface(...p)-w.surface(...prev))>.20)return false;
        prev=p;
      }
      return true;
    });
    return path?[path]:[];
  });
}
export function localVisitors(paths,time,walker){
  return paths.map(([a,b])=>{
    const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),duration=length/1.12,turn=.95;
    const cycle=2*(duration+turn),t=(time+duration*.28)%cycle,back=t>=duration+turn;
    const leg=back?t-duration-turn:t,dist=Math.min(1,leg/duration),at=back?1-dist:dist;
    const u=Math.max(0,(leg-duration)/turn),heading=Math.atan2(dx,-dz)+(Number(back)+u*u*(3-2*u))*Math.PI;
    const x=a[0]+at*dx,z=a[1]+at*dz,travel=(Math.floor((time+duration*.28)/cycle)*2+Number(back)+dist)*length;
    return {x,z,y:walker.surface(x,z),fx:Math.sin(heading),fz:-Math.cos(heading),travel};
  });
}
