import {test} from 'node:test';
import assert from 'node:assert/strict';
import {colorsForAppearance,contrast,defaults,normalizeAppearance,themes} from '../appearance.js';

test('normalizes invalid appearance values and selects readable colors across themes',()=>{
 assert.deepEqual(normalizeAppearance({mode:'invalid',color:'url(a)',shape:'unknown'}),defaults);
 for(const variant of [...Object.keys(themes),'#000000','#ffffff','#ff0000','#00ff00','#010203']){
  for(const dark of [false,true]){
   const custom=variant.startsWith('#');
   const colors=colorsForAppearance({...defaults,theme:custom?'custom':variant,color:variant},dark);
   for(const surface of ['--bg','--card']){
    assert.ok(contrast(colors['--ink'],colors[surface])>=4.5);
    assert.ok(contrast(colors['--muted'],colors[surface])>=4.5);
    assert.ok(contrast(colors['--accent'],colors[surface])>=4.5);
   }
   assert.ok(contrast(colors['--action-fill'],colors['--action-on'])>=4.5);
   assert.ok(contrast(colors['--header'],'#ffffff')>=4.5);
   for(let index=0;index<8;index++)assert.ok(contrast(colors['--chart-'+index],colors['--card'])>=3);
  }
 }
});
