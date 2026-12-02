// All sound is synthesized locally. One engine and one filtered air source are reused.
export class GameSound {
  constructor(){try{this.enabled=localStorage.getItem('pku-gta.sound')!=='off';}catch{this.enabled=true;}this.lastStep=0;}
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
    const motor=this.motor=c.createOscillator(),low=c.createBiquadFilter(),volume=this.volume=c.createGain();
    motor.type='sawtooth';motor.frequency.value=32;low.type='lowpass';low.frequency.value=220;volume.gain.value=0;motor.connect(low).connect(volume).connect(master);motor.start();
  }
  toggle(){this.enabled=!this.enabled;try{localStorage.setItem('pku-gta.sound',this.enabled?'on':'off');}catch{}if(this.enabled)this.unlock();else this.silence();return this.enabled;}
  silence(){if(!this.ctx)return;const t=this.ctx.currentTime;this.wind.gain.setTargetAtTime(0,t,.035);this.volume.gain.setTargetAtTime(0,t,.04);}
  update(s){
    if(!this.ctx||!this.enabled)return;const c=this.ctx,t=c.currentTime,v=s.vehicle,km=Math.abs(v?.speed||0);
    this.wind.gain.setTargetAtTime(v?Math.min(.16,km*.0025):.008,t,.12);
    this.volume.gain.setTargetAtTime(s.mode==='plane'?.075+km*.0006:0,t,.10);
    this.motor.frequency.setTargetAtTime(27+km*.98,t,.12);
    if(s.jump)this.lastStep=s.walker.travel;
    if(!s.jump&&s.mode==='foot'&&s.walker.travel-this.lastStep>.76){
      this.lastStep=s.walker.travel;const click=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();
      click.buffer=this.noise;f.type='lowpass';f.frequency.value=750;g.gain.setValueAtTime(.18,t);g.gain.exponentialRampToValueAtTime(.001,t+.080);
      click.connect(f).connect(g).connect(this.master);click.start(t,.04,.085);click.onended=()=>{click.disconnect();f.disconnect();g.disconnect();};
    }
  }
}
