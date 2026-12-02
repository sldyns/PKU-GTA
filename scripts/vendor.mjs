import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('game/vendor/basis',{recursive:true});
await build({entryPoints:['scripts/actor-library.js'],bundle:true,minify:true,format:'esm',target:'es2022',outfile:'game/vendor/actors.js',legalComments:'eof'});
for(const file of ['basis_transcoder.js','basis_transcoder.wasm'])copyFileSync('node_modules/three/examples/jsm/libs/basis/'+file,'game/vendor/basis/'+file);
copyFileSync('node_modules/three/LICENSE','art/licences/Three.txt');
