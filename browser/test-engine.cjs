const assert=require('node:assert/strict');const fs=require('node:fs');const Engine=require('./engine.js');
const data=JSON.parse(fs.readFileSync(process.argv[2]||'browser/dist/pool.json'));const fixtures=JSON.parse(fs.readFileSync('browser/parity-fixtures.json'));
const e=new Engine(data);const byId=new Map(data.rows.map(r=>[r.entry_id,r]));
for(const f of fixtures)assert.deepEqual(e.outcomes(byId.get(f.entry_id),f.keeps).map(r=>r.entry_id).sort(),f.expected);
let seed=718;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
let seen=new Set(),bonus=0;
for(let game=0;game<100;game++){
 const e=new Engine(data,rng);const picks=new Set();
 for(let turn=0;turn<14;turn++){
  let state=e.spin();
  for(let spin=0;spin<2;spin++){
   const keeps=[[],['season'],['team'],['player'],['season','team'],['team','player'],['season','player']][Math.floor(rng()*7)];const legal=e.current.pool==='normal'?keeps:[];const prev=e.current;const valid=prev.pool==='normal'?e.outcomes(prev,legal):null;
   state=e.spin(legal);if(state.player.pool==='normal'&&valid)assert(valid.some(r=>r.entry_id===state.player.entry_id));seen.add(state.player.season);
  }
  assert(!picks.has(state.player.player_id));picks.add(state.player.player_id);const category=state.categories.find(c=>!c.used);const expected=e.current.scores[category.id];state=e.score(category.id);assert.equal(state.categories.find(c=>c.id===category.id).score,expected);
  const restored=new Engine(data,rng);restored.restore(JSON.parse(JSON.stringify(e.snapshot())));assert.equal(restored.state().total_score,state.total_score);
 }
 const result=e.state();assert(result.complete);assert.equal(picks.size,14);assert.equal(result.total_score,result.categories.reduce((s,c)=>s+c.score,result.bonus));if(result.bonus)bonus++;
 assert.throws(()=>e.spin(),/complete/);
}
// GOAT activation and identity exclusion, without exposing a force-pool control in the UI.
let draws=[0,0,0];const goat=new Engine(data,()=>draws.length?draws.shift():.5);assert.equal(goat.spin().player.pool,'award');assert.throws(()=>goat.spin(['team']),/cannot be kept/);const id=goat.current.player_id;goat.score('major_award');assert(!goat.pool().some(r=>r.player_id===id));
console.log(`Passed ${fixtures.length} exact Python legal-outcome fixtures, 100 complete games, save restore, GOAT and draft checks (${seen.size} seasons).`);

{
 const progress={ids:[],earned:[],best:0};
 const check=run=>Engine.achievements(progress,run);
 const spin=(season,keeps=[],pool='normal')=>({event:'spin',keeps,result:{player_id:'p',season,pool}});
 const score={event:'score',category:'champion',spins_used:2,score:25,result:{player_id:'p'}};
 check({events:[spin('a'),spin('a',['player','team']),score]});
 assert(!progress.earned.includes('year'));
 check({events:[spin('a'),spin('b',['team','player']),score]});
 assert(progress.earned.includes('year'));assert(!progress.earned.includes('called'));
 check({events:[spin('a',[],'award'),spin('b')]});
 check({events:[spin('b',[],'prehistoric')]});
 assert(progress.earned.includes('both'));
 check({events:[{...score,spins_used:1}]});assert(progress.earned.includes('called'));
 const run={id:'first',complete:true,total:412,bonus:35,categories:Array.from({length:14},(_,i)=>({score:i}))};
 check(run);assert.deepEqual(check(run),[]);assert.equal(progress.ids.length,1);
 assert(progress.earned.includes('score400'));assert(!progress.earned.includes('score500'));assert(!progress.earned.includes('clean'));
 for(let i=2;i<=100;i++)check({...run,id:String(i),total:761,categories:run.categories.map(()=>({score:1}))});
 assert.equal(progress.earned.length,18);
}

{
 const career=Engine.newCareer();
 const game=new Engine(data,rng);
 for(const category of data.categories) { game.spin(); game.score(category.id); }
 const log=game.log(), state=game.state();
 assert(Engine.recordCareer(career,log,data.categories));
 const card={id:log.game_id,total:log.final_score,categories:state.categories};
 assert(!Engine.recordCareer(career,card,data.categories));
 assert(!Engine.recordCareer(career,{...log,game_id:'partial',events:log.events.slice(0,-1)},data.categories));
 assert.equal(career.spins,14);assert.equal(career.bonuses,Number(state.bonus>0));
 assert.equal(Object.keys(career.records).length,14);
 assert.equal(career.records.points.name,state.categories.find(c=>c.id==='points').selection.player);
 for(let i=0;i<105;i++)assert(Engine.recordCareer(career,{...card,id:'old'+i},data.categories));
 assert.equal(career.ids.length,106);assert.equal(career.last.length,10);
 assert.equal(career.logged,1);assert.equal(career.total,106*state.total_score);
 const restored=JSON.parse(JSON.stringify(career));
 assert(!Engine.recordCareer(restored,log,data.categories));
 const extra={...log,game_id:'jackpot',events:[...log.events,{event:'spin',result:{pool:'award'}},{event:'spin',result:{pool:'prehistoric'}},{event:'spin',keeps:['player'],result:{pool:'normal'}}]};
 assert(Engine.recordCareer(restored,extra,data.categories));
 assert.equal(restored.award,career.award+1);assert.equal(restored.prehistoric,career.prehistoric+1);assert.equal(restored.kept,1);
}

if (!process.argv[2]) require('./test-startup.cjs');
