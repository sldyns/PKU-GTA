// All sound is synthesized locally. One engine and one filtered air source are reused.
export class GameSound {
  constructor(){try{this.enabled=localStorage.getItem('pku-gta.sound')!=='off';}catch{this.enabled=true;}this.lastStep=0;this.targets=new WeakMap();}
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
  silence(){
    if(!this.ctx)return;
    const t=this.ctx.currentTime;
    this.target(this.wind.gain,0,t,.035);this.target(this.volume.gain,0,t,.04);this.target(this.throb.gain,0,t,.04);
  }
  update(s){
    if(!this.ctx||!this.enabled)return;const c=this.ctx,t=c.currentTime,v=s.vehicle,km=Math.abs(v?.speed||0);
    this.target(this.wind.gain,s.descent?.065:v?Math.min(.16,km*.0025):.008,t,.12);
    const rotor=s.mode==='heli'?v.rotor:0;
    this.target(this.volume.gain,.085*rotor,t,.10);
    this.target(this.throb.gain,rotor*.059,t,.10);
    this.target(this.motor.frequency,28+rotor*44,t,.12);this.target(this.pulse.frequency,4+rotor*9,t,.12);
    if(s.jump)this.lastStep=s.walker.travel;
    if(!s.jump&&s.mode==='foot'&&s.walker.travel-this.lastStep>.76){
      this.lastStep=s.walker.travel;const click=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();
      click.buffer=this.noise;f.type='lowpass';f.frequency.value=750;g.gain.setValueAtTime(.18,t);g.gain.exponentialRampToValueAtTime(.001,t+.080);
      click.connect(f).connect(g).connect(this.master);click.start(t,.04,.085);click.onended=()=>{click.disconnect();f.disconnect();g.disconnect();};
    }
  }
}
