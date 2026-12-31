const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('supabase/functions/hoop-turn/index.ts','utf8');
const engine=fs.readFileSync('browser/engine.js','utf8').split('// Derive badges')[0];
assert(source.includes(engine),'Refresh the bundled engine before deploying');
const data=JSON.parse(fs.readFileSync('browser/dist/pool.json'));
const ctx={crypto:globalThis.crypto};
vm.runInNewContext(source.slice(source.indexOf('function advance'),source.indexOf('Deno.serve'))+source.slice(source.indexOf('/* Browser game state')),ctx);
const day='2026-12-31',id='daily-v1-'+day;
let row=null;
const act=input=>ctx.advance(data,row,{id,...input},day);
const spin={action:'spin',keeps:[]};
assert.throws(()=>act({action:'score',category:'points'}));
assert.throws(()=>act({...spin,keeps:['team']}));
const seen=new Set();
for(const c of data.categories){
  const next=act(spin);
  assert.equal(next.snapshot.current,act(spin).snapshot.current);
  row=next;
  if(!seen.size){
    row=act(spin);row=act(spin);
    assert.throws(()=>act(spin));
  }
  const player=data.rows.find(r=>r.entry_id===row.snapshot.current);
  assert(!seen.has(player.player_id));seen.add(player.player_id);
  row=act({action:'score',category:c.id,score:999,card:[]});
  assert.equal(row.snapshot.events.at(-1).score,player.scores[c.id]);
}
assert.equal(row.card.length,14);
assert.throws(()=>act(spin));
console.log('Ranked Daily replay, illegal actions, identity and score checks passed');
