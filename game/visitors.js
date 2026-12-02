// A nearby visitor walks a short, checked segment of the existing outdoor surface.
const corridors=[
  [[-472,-156],[-472,-142]], [[-467,-150],[-455,-149]],
  [[-118,-84],[-90,-71]], [[-103,-78],[-93,-75]],
  [[275,693],[285,682]]
];
export function visitorPaths(w){
  return corridors.filter(([a,b])=>{
    const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.25);
    let prev=a;
    for(let i=0;i<=n;i++){
      const t=i/n,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
      if(!w.allowed(p)||w.crosses(prev,p)||Math.abs(w.surface(...p)-w.surface(...prev))>.20)return false;
      prev=p;
    }
    return true;
  });
}
export function nearbyVisitor(paths,sim,eye){
  let best=null,near=75;
  for(const [a,b] of paths){
    const d=Math.hypot(eye[0]-a[0],eye[2]-a[1]);if(d>=near)continue;
    const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),travel=sim.time*1.12+length*.28;
    const phase=travel%(length*2),dir=phase<length?1:-1,t=(dir===1?phase:2*length-phase)/length,x=a[0]+dx*t,z=a[1]+dz*t;
    best={x,z,y:sim.walker.surface(x,z),yaw:Math.atan2(dir*dx,-dir*dz),travel};near=d;
  }
  return best;
}
