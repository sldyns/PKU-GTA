const towns=['北京大学西门','博雅塔','未名湖','燕南园','静园草坪','五四体育场','图书馆','百周年纪念讲堂'];
const mapColours={water:'#426b79',building:'#626d69',sport:'#4a6050',landscape:'#485a4e',precinct:'#45534a'};
export class CampusMap {
  constructor(data,campus){
    this.campus=campus;
    this.bounds=data.displayScope45.bounds;const [a,b,c,d]=this.bounds;
    this.scale=Math.min(2,3400/Math.max(c-a,d-b));
    const atlas=this.atlas=document.createElement('canvas');
    atlas.width=Math.ceil((c-a)*this.scale);atlas.height=Math.ceil((d-b)*this.scale);
    const ctx=atlas.getContext('2d');ctx.scale(this.scale,this.scale);ctx.translate(-a,-b);
    ctx.fillStyle='#3d4943';ctx.fillRect(a,b,c-a,d-b);
    const usable=data.features.filter(f=>!f.properties.supersededBy43);
    for(const kind of ['precinct','landscape','water','sport','road','building']){
      for(const f of usable){const p=f.properties;if(p.kind!==kind)continue;
        const g=f.geometry,poly=g.type==='Polygon'||g.type==='MultiPolygon';
        const lines=g.type==='MultiPolygon'?g.coordinates.flat():g.type==='Polygon'||g.type==='MultiLineString'?g.coordinates:g.type==='LineString'?[g.coordinates]:[];
        if(!lines.length)continue;
        ctx.beginPath();for(const line of lines){for(let i=0;i<line.length;i++){const [x,z]=line[i];if(i)ctx.lineTo(x,z);else ctx.moveTo(x,z);}if(poly)ctx.closePath();}
        if(poly){ctx.fillStyle=mapColours[kind]||'#b4b7a4';ctx.fill('evenodd');}
        else if(kind==='road'){
          ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle='#333e38';ctx.lineWidth=Math.max(2,p.width||3)+1.6;ctx.stroke();
          ctx.lineWidth=Math.max(2,p.width||3);ctx.strokeStyle='#d5d5bd';ctx.stroke();
        }
      }
    }
    this.zoom=1.54;this.pan=[125,30];this.pin=null;this.landmarks=usable.filter(f=>towns.includes(f.properties.name)).map(f=>f.properties);
  }
  updateRoute(sim){
    const [x,z]=sim.position;
    if(this.routePin===this.pin&&this.routeMode===sim.mode&&(!this.pin||Math.hypot(x-this.routeX,z-this.routeZ)<42))return;
    this.routePin=this.pin;this.routeMode=sim.mode;this.routeX=x;this.routeZ=z;this.route=null;
    if(this.pin&&!['heli','parachute'].includes(sim.mode)){
      const r=window.YY.WalkNetwork.plan(this.campus,[x,z],[this.pin.x,this.pin.z]);
      if(r?.points?.length>1&&!r.mapOnly)this.route=r.points;
    }
    this.lastRadar='';
  }
  draw(canvas,sim,full=false){
    this.updateRoute(sim);
    const ctx=canvas.getContext('2d'),[a,b,c,d]=this.bounds,[x,z]=sim.position;
    if(full){const rect=canvas.getBoundingClientRect(),ratio=Math.min(devicePixelRatio,2);canvas.width=Math.max(2,rect.width*ratio);canvas.height=Math.max(2,rect.height*ratio);}
    const w=canvas.width,h=canvas.height,angle=full?0:sim.cameraYaw;
    const scale=full?Math.min(w/(c-a),h/(d-b))*.94*this.zoom:w/(['heli','parachute'].includes(sim.mode)?620:152);
    const px=full?(a+c)/2+this.pan[0]:x,pz=full?(b+d)/2+this.pan[1]:z;
    const cos=Math.cos(angle),sin=Math.sin(angle);
    const point=(X,Z)=>[w/2+((X-px)*cos+(Z-pz)*sin)*scale,h/2+(-(X-px)*sin+(Z-pz)*cos)*scale];
    const ux=X=>w/2+(X-px)*scale,uz=Z=>h/2+(Z-pz)*scale;
    if(full){this.transform={w,h,px,pz,scale};}
    else{
      const pixel=metres=>Math.round(metres*scale);
      const anglePixel=radians=>Math.round(radians*w*.5);
      const key=[pixel(x),pixel(z),anglePixel(sim.cameraYaw),sim.mode,anglePixel(sim.heading),
        pixel(sim.bike.x),pixel(sim.bike.z),pixel(sim.heli.x),pixel(sim.heli.z),this.pin?.x,this.pin?.z].join(',');
      if(key===this.lastRadar)return;this.lastRadar=key;
    }
    ctx.fillStyle='#38443f';ctx.fillRect(0,0,w,h);ctx.save();ctx.translate(w/2,h/2);ctx.rotate(-angle);
    const atlas=this.atlas,ratio=scale/this.scale;
    if(full)ctx.drawImage(atlas,(a-px)*scale,(b-pz)*scale,atlas.width*ratio,atlas.height*ratio);
    else{
      // Crop in atlas pixels before rotating. Include the corners of the
      // rotated radar and a texel for filtering.
      const spanX=(Math.abs(cos)*w+Math.abs(sin)*h)/(2*ratio)+1;
      const spanZ=(Math.abs(sin)*w+Math.abs(cos)*h)/(2*ratio)+1;
      const ax=(px-a)*this.scale,az=(pz-b)*this.scale;
      const left=Math.max(0,Math.floor(ax-spanX)),top=Math.max(0,Math.floor(az-spanZ));
      const width=Math.min(atlas.width,Math.ceil(ax+spanX))-left;
      const height=Math.min(atlas.height,Math.ceil(az+spanZ))-top;
      if(width>0&&height>0)ctx.drawImage(atlas,left,top,width,height,(left-ax)*ratio,(top-az)*ratio,width*ratio,height*ratio);
    }
    ctx.restore();
    const unit=full?Math.max(.85,h/430):w/244;
    if(full){ctx.font='bold '+Math.round(10*unit)+'px sans-serif';ctx.lineWidth=3*unit;ctx.strokeStyle='#303b35';ctx.fillStyle='#f2f0dd';
      for(const p of this.landmarks){const X=ux(p.centre[0]),Z=uz(p.centre[1]);ctx.strokeText(p.name,X+4,Z-3);ctx.fillText(p.name,X+4,Z-3);}
    }
    for(const v of [sim.bike,sim.heli]){
      if(v===sim.vehicle)continue;let [X,Z]=point(v.x,v.z);
      if(!full){const dx=X-w/2,dz=Z-h/2,ratio=Math.max(Math.abs(dx)/(w*.47),Math.abs(dz)/(h*.445),1);X=w/2+dx/ratio;Z=h/2+dz/ratio;}
      ctx.save();ctx.translate(X,Z);ctx.beginPath();if(v.type==='bike')ctx.arc(0,0,4.5*unit,0,Math.PI*2);
      else{ctx.rotate(Math.PI/4);ctx.rect(-4.4*unit,-4.4*unit,8.8*unit,8.8*unit);}
      ctx.fillStyle=v.type==='bike'?'#eba85d':'#87cee0';ctx.fill();ctx.strokeStyle='#292e27';ctx.lineWidth=1.7*unit;ctx.stroke();ctx.restore();
    }
    if(this.route){
      ctx.save();ctx.beginPath();this.route.forEach(([X,Z],i)=>{const p=point(X,Z);if(i)ctx.lineTo(...p);else ctx.moveTo(...p);});
      ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#492957';ctx.lineWidth=4.3*unit;ctx.stroke();ctx.strokeStyle='#c189e1';ctx.lineWidth=2.4*unit;ctx.stroke();ctx.restore();
    }
    if(this.pin){
      let [X,Z]=point(this.pin.x,this.pin.z);
      if(!full){const dx=X-w/2,dz=Z-h/2,ratio=Math.max(Math.abs(dx)/(w*.47),Math.abs(dz)/(h*.445),1);X=w/2+dx/ratio;Z=h/2+dz/ratio;}
      ctx.save();ctx.translate(X,Z);ctx.rotate(Math.PI/4);ctx.fillStyle='#ac6ed7';ctx.strokeStyle='#38213b';ctx.lineWidth=1.4*unit;ctx.fillRect(-4.5*unit,-4.5*unit,9*unit,9*unit);ctx.strokeRect(-4.5*unit,-4.5*unit,9*unit,9*unit);ctx.restore();
    }
    ctx.save();ctx.translate(...point(x,z));ctx.rotate(sim.heading-angle);ctx.scale(unit,unit);ctx.beginPath();ctx.moveTo(0,-8.5);ctx.lineTo(6,6.5);ctx.lineTo(0,3.8);ctx.lineTo(-6,6.5);ctx.closePath();ctx.fillStyle='#fff8de';ctx.fill();ctx.lineWidth=1.8;ctx.strokeStyle='#1f2823';ctx.stroke();ctx.restore();
    if(full){
      const unitPx=50*scale,bar=unitPx<35?unitPx*2:unitPx,metres=unitPx<35?100:50;
      ctx.strokeStyle='#eff0dd';ctx.fillStyle='#f0efde';ctx.lineWidth=2;ctx.font='bold 12px Arial';
      ctx.beginPath();ctx.moveTo(15,h-17);ctx.lineTo(15,h-12);ctx.lineTo(15+bar,h-12);ctx.lineTo(15+bar,h-17);ctx.stroke();ctx.fillText(metres+' m',16,h-20);
      ctx.fillText('↑ N',14,23);
    }
  }
  district(x,z){
    let name='燕园',best=Infinity;
    for(const p of this.landmarks){const dist=Math.hypot(p.centre[0]-x,p.centre[1]-z);if(dist<best&&dist<(p.name==='未名湖'?205:125)){name=p.name==='北京大学西门'?'西校门':p.name;best=dist;}}
    return name;
  }
}
