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

// Two clients read the same revision. Simulate PostgREST's conditional update.
(async()=>{
 let stored=null,handler;
 const db={auth:{getUser:async()=>({data:{user:{id:'u',app_metadata:{providers:['google']}}}})},
   from:()=> {
     let op='read',values,filter;
     return {
       select(){return this},match(x){filter=x;return this},
       delete(){return this},eq(){return this},lt(){return this},
       insert(x){op='insert';values=x;return this},
       update(x){op='update';values=x;return this},
       async maybeSingle(){
         if(op==='read')return {data:stored};
         if(op==='insert'&&stored)return {error:{code:'23505'}};
         if(op==='update'&&filter.revision!==stored.revision)return {data:null};
         stored={...stored,...values};
         return {data:stored};
       }
     }
   }};
 const context={crypto:globalThis.crypto,Response,createClient:()=>db,
   fetch:async()=>({ok:true,json:async()=>data}),
   Deno:{env:{get:()=>''},serve:fn=>handler=fn}};
 vm.runInNewContext(source.replace(/^import .*$/m,''),context);
 const key=crypto.randomUUID();
 const call=async revision=>(await handler(new Request('https://example.org',{method:'POST',
   headers:{authorization:'Bearer test'},body:JSON.stringify({...spin,id:key,revision})}))).json();
 await call(0);
 const [left,right]=await Promise.all([call(1),call(1)]);
 assert.equal(stored.revision,2);
 assert.equal(left.snapshot.current,right.snapshot.current);
 assert.equal((await call(0)).snapshot.current,stored.snapshot.current);
 console.log('Concurrent turns and retry recovery passed');
})().catch(e=>{console.error(e);process.exitCode=1});
