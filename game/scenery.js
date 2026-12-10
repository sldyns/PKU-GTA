// Thin PKU-GTA wrapper over shared YanyuanCore.SceneryPipeline + GameMirror.
import {GameMirror} from './mirror.js';
import {YanyuanCore} from './yanyuan-core.js';
const root=new URL('../assets/runtime/scenery/',import.meta.url);
export class Scenery extends YanyuanCore.SceneryPipeline{
 constructor(engine){
  super(engine);
  this.mirror=new GameMirror(engine);
 }
 loadDetails(current,regional=null){
  return super.loadDetails(root,current,regional);
 }
 dispose(){
  super.dispose();
  this.mirror.dispose();
 }
}
