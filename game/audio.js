// All sound is synthesized locally. One engine and one filtered air source are reused.
export class GameSound {
  constructor(){try{this.enabled=localStorage.getItem('pku-gta.sound')!=='off';}catch{this.enabled=true;}this.lastStep=0;this.stepSide=0;this.lastClick=0;this.wasJump=false;this.wasChute=false;this.targets=new WeakMap();}
  unlock(){
    if(!this.enabled)return;
    if(this.ctx){if(this.ctx.state==='suspended')this.ctx.resume().catch(()=>{});return;}
    const Context=window.AudioContext||window.webkitAudioContext;if(!Context)return;
    const c=this.ctx=new Context(),master=this.master=c.createGain();master.gain.value=.34;master.connect(c.destination);
    const buf=this.noise=c.createBuffer(1,c.sampleRate,c.sampleRate),samples=buf.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
    const air=c.createBufferSource();air.buffer=buf;air.loop=true;
    const filter=this.filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=530;
    const wind=this.wind=c.createGain();wind.gain.value=0;air.connect(filter).connect(wind).connect(master);air.start();
    const pulse=c.createOscillator(),depth=this.throb=c.createGain();
    pulse.type='sine';pulse.frequency.value=13;depth.gain.value=0;this.pulse=pulse;
    const motor=this.motor=c.createOscillator(),low=c.createBiquadFilter(),volume=this.volume=c.createGain();
    motor.type='sawtooth';motor.frequency.value=32;low.type='lowpass';low.frequency.value=220;volume.gain.value=0;motor.connect(low).connect(volume).connect(master);motor.start();pulse.connect(depth).connect(volume.gain);pulse.start();
  }
  toggle(){this.enabled=!this.enabled;try{localStorage.setItem('pku-gta.sound',this.enabled?'on':'off');}catch{}if(this.enabled)this.unlock();else this.silence();return this.enabled;}
  target(parameter,value,time,smoothing){
    if(this.targets.get(parameter)===value)return;
    this.targets.set(parameter,value);
    parameter.setTargetAtTime(value,time,smoothing);
  }
  burst(freq,gain,dur){
    const c=this.ctx,t=c.currentTime,src=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();
    src.buffer=this.noise;f.type='bandpass';f.frequency.value=freq;f.Q.value=1.2;
    g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);
    src.connect(f).connect(g).connect(this.master);src.start(t,.02,dur+.01);
    src.onended=()=>{src.disconnect();f.disconnect();g.disconnect();};
  }
  ringBell(){
    if(!this.enabled)return;this.unlock();if(!this.ctx)return;
    const c=this.ctx,t=c.currentTime;
    for(const [off,freq] of [[0,2480],[.095,2960]]){
      const o=c.createOscillator(),g=c.createGain();
      o.type='sine';o.frequency.value=freq;
      g.gain.setValueAtTime(.001,t+off);g.gain.linearRampToValueAtTime(.14,t+off+.008);g.gain.exponentialRampToValueAtTime(.001,t+off+.32);
      o.connect(g).connect(this.master);o.start(t+off);o.stop(t+off+.34);
      o.onended=()=>{o.disconnect();g.disconnect();};
    }
  }
  silence(){
    if(!this.ctx)return;
    const t=this.ctx.currentTime;
    this.target(this.wind.gain,0,t,.035);this.target(this.volume.gain,0,t,.04);this.target(this.throb.gain,0,t,.04);
  }
  update(s){
    if(!this.ctx||!this.enabled)return;const c=this.ctx,t=c.currentTime,v=s.vehicle,km=Math.abs(v?.speed||0);
    const chuteWind=s.descent?(.055+.025*(1-(s.descent.flare||0))):0;
    this.target(this.wind.gain,chuteWind||(v?Math.min(.16,km*.0032):s.groundSpeed>4?.022:.008),t,.12);
    const rotor=s.mode==='heli'?v.rotor:(s.heli?.rotor||0)*.25;
    this.target(this.volume.gain,.085*rotor,t,.10);
    this.target(this.throb.gain,rotor*.059,t,.10);
    this.target(this.motor.frequency,28+rotor*44,t,.12);this.target(this.pulse.frequency,4+rotor*9,t,.12);
    if(s.jump&&!this.wasJump)this.burst(420,.10,.13);
    this.wasJump=!!s.jump;
    if(s.descent&&!this.wasChute)this.burst(340,.22,.28);
    this.wasChute=!!s.descent;
    if(s.justLanded>.2&&(this.landMark||0)<s.time-.2){this.landMark=s.time;this.burst(220,.16*s.justLanded,.11);}
    if(s.mode==='bike'&&v){
      if(v.coasting&&s.time-this.lastClick>Math.max(.038,.18/Math.max(1,km))){this.lastClick=s.time;this.burst(3100,.025,.018);}
      if(v.braking&&s.time-this.lastClick>.09){this.lastClick=s.time;this.burst(1350,.035,.06);}
    }
    if(s.jump)this.lastStep=s.walker.travel;
    if(!s.jump&&s.mode==='foot'&&s.walker.travel-this.lastStep>.76){
      this.lastStep=s.walker.travel;this.stepSide^=1;
      const run=s.groundSpeed>4.5;
      this.burst((this.stepSide?720:790)+(run?120:0),run?.22:.16,run?.065:.080);
    }
  }
}
