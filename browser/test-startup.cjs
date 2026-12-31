const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const get=f=>fs.readFileSync('browser/dist/'+f,'utf8');
async function boot(mode, saved, map=new Map(), html=get('index.html')){
const box={},requests=[];
if(saved)map.set('hooproulette.active.web.v1',JSON.stringify(saved));
function el(sel){
 if(sel.startsWith('#')&&!html.includes('id="'+sel.slice(1)+'"'))return null;
 return box[sel]??={style:{setProperty(){}},dataset:{},hidden:sel==="#retry-load",classList:{contains(n){return !!this[n]},add(n){this[n]=true},toggle(){},remove(){}},setAttribute(){},querySelector:el,addEventListener(){},showModal(){},close(){},append(){},replaceChildren(){}};
}
const tabs=[...html.matchAll(/data-career="(.*?)"/g)].map(m=>Object.assign(el("tab-"+m[1]),{dataset:{career:m[1]}}));
const ctx=vm.createContext({console:['bad','hang'].includes(mode)?{...console,error:()=>{}}:console,scrollTo(){},window:null,document:{querySelector:el,querySelectorAll:s=>s==='[data-career]'?tabs:[],body:el('body'),createElement:el,getElementById:id=>el('#'+id)},innerWidth:mode==='fresh'?1280:390,matchMedia:()=>({matches:true}),addEventListener(){},localStorage:{removeItem:k=>map.delete(k),getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)},setTimeout:(f,t)=>setTimeout(f,t===30000?(mode==='hang'?200:30000):t===15000?(mode==='hang'?100:15000):t).unref(),clearTimeout,AbortController,Response,DecompressionStream,fetch:async(url,opts)=>{
requests.push(url);
if(mode==='hang')return new Promise((_,reject)=>opts?.signal?.addEventListener('abort',()=>reject(Error('timeout'))));
if(mode==='bad')return new Response('bad',{status:503});
return new Response(fs.readFileSync('browser/dist'+url.split('?')[0]));
}});
ctx.window=ctx;for(const m of html.matchAll(/<script>([^]*?)<\/script>/g))vm.runInContext(m[1],ctx);
vm.runInContext(get('engine.js'),ctx);
vm.runInContext(get('app.js'),ctx);
ctx.navigator={};vm.runInContext(get('boards.js'),ctx);
for(let i=0;i<100&&!el('#loading-status').classList.hidden&&el('#retry-load').hidden;i++)await new Promise(r=>setTimeout(r,10));
assert.deepEqual(requests,['/pool.json']);
return {ctx,box,map,requests,tabs};
}

(async()=>{
 const first=await boot('fresh');
 assert(first.box['#loading-status'].classList.hidden);
 assert.equal(first.tabs.length,3);
 first.box['#show-career'].onclick();
 for(const tab of first.tabs)tab.onclick();
 const run=await vm.runInContext("request('/api/spin', {})",first.ctx);
 const snapshot=JSON.parse(first.map.get('hooproulette.active.web.v1'));
 const second=await boot('restore',snapshot);
 assert(second.box['#loading-status'].classList.hidden);
 assert.equal(vm.runInContext('state.game.player.entry_id',second.ctx),run.player.entry_id);
 const exec=(tab,code)=>vm.runInContext(code,tab.ctx);
 assert.equal(exec(first,"badgeNames.games1"),'First Game');
 assert.equal(exec(first,"badgeNames.clean"),'No Empty Boxes');
 const progress={earned:[],ids:[],best:0};
 const complete=(id,values)=>first.ctx.HoopEngine.achievements(progress,{
   id,complete:true,bonus:35,categories:values.map(score=>({score}))
 });
 complete('reported',[41,31,22,8,21,82,42,0,0,40,25,0,40,50]);
 assert(progress.earned.includes('games1'));
 assert(!progress.earned.includes('clean'));
 complete('one-zero',[...Array(13).fill(1),0]);
 assert(!progress.earned.includes('clean'));
 complete('all-positive',Array(14).fill(1));
 assert(progress.earned.includes('clean'));
 const dailyKey='hooproulette.daily.web.v1';
 const spin="request('/api/spin',{})";
 const start="switchMode(true)";
 const resume=await boot('fresh');
 await vm.runInContext('switchMode(true)',resume.ctx);
 const dailySpin=await vm.runInContext("request('/api/spin',{})",resume.ctx);
 const refreshed=await boot('restore',null,resume.map);
 assert.equal(exec(refreshed,'state.game.player.entry_id'),dailySpin.player.entry_id);
 assert.equal(exec(refreshed,'state.game.day'),dailySpin.day);
 const midnight=Date.parse('2026-12-23T15:00:00Z');
 for(const tab of [first,second]){
   exec(tab,'Date.now=()=>'+(midnight-1));
   await exec(tab,start);
   assert.equal(exec(tab,'state.game.day'),'2026-12-23');
 }
 const draw=await exec(first,spin);
 assert.equal(draw.player.entry_id,(await exec(second,spin)).player.entry_id);
 await exec(first,'switchMode(false)');
 assert.equal(exec(first,'state.game.player.entry_id'),run.player.entry_id);
 await exec(first,start);
 assert.equal(exec(first,'state.game.player.entry_id'),draw.player.entry_id);
 const stale=first.map.get(dailyKey);
 await exec(first,"request('/api/score',{category:'points'})");
 second.map.set(dailyKey,first.map.get(dailyKey));
 await assert.rejects(exec(second,spin),/changed/);
 assert.notEqual(first.map.get(dailyKey),stale);
 await assert.rejects(exec(first,"request('/api/new')"),/One Daily/);
 for(const c of draw.categories.filter(c=>c.id!=='points')){
   await exec(first,spin);
   await exec(first,"request('/api/score',{category:'"+c.id+"'}).then(g=>render(g))");
 }
 assert.equal(exec(first,'state.game.complete'),true);
 assert.equal(exec(first,'scores.recent.length'),1);
 first.box['#finished-result'].onclick();
 const shared=first.box['#share-copy'].textContent;
 assert.match(shared,/Daily 2026-12-23/);
 assert.equal([...shared].filter(c=>['🟩','🟧','⬛'].includes(c)).length,14);
 assert(!shared.includes('rank') && !shared.includes(draw.player.name));
 assert.equal(first.box['#post-form'].hidden,true);
 first.ctx.hoopOwner='test';
 const server=new first.ctx.HoopEngine(exec(first,'active.data'));
 await exec(first,"switchMode(false)");
 await exec(first,"request('/api/new')");
 server.id=exec(first,'active.id');
 let submitted;
 first.ctx.hoopDatabase=async()=>({auth:{getSession:async()=>({data:{session:{user:{id:'test'}}}})},functions:{invoke:async(fn,{body})=>{
   assert.equal(fn,'hoop-turn');
   assert.equal(body.revision,server.events.length);
   if(body.action==='spin')server.spin(body.keeps);else server.score(body.category);
   return {data:{snapshot:server.snapshot()}};
 }},rpc:async(fn,data)=>{
   assert.equal(fn,'hoop_publish');submitted=data;return {data:'posted'};
 }});
 for(const c of draw.categories){
   await exec(first,spin);
   await exec(first,"request('/api/score',{category:'"+c.id+"'}).then(g=>render(g))");
 }
 first.box['#finished-result'].onclick();
 assert.equal(first.box['#post-form'].hidden,false);
 first.box['#board-name'].value='NDB3';
 await first.box['#post-form'].onsubmit({preventDefault(){}});
 assert.equal(JSON.stringify(submitted),JSON.stringify({p_run:server.id,p_name:'NDB3'}));
 await exec(first,start);
 assert.match(first.box['#post-note'].textContent,/Posted/);
 await exec(first,'clearScoreHistory()');
 await exec(first,start);
 assert.equal(exec(first,'scores.recent.length'),0);
 await assert.rejects(exec(first,spin),/complete/);
 exec(first,'Date.now=()=>'+midnight);
 await exec(first,start);
 assert.equal(exec(first,'state.game.day'),'2026-12-24');
 assert.equal(exec(first,'state.game.turn'),1);
 assert.equal(exec(first,'state.game.complete'),false);
 console.log('Daily, mode isolation, stale tab, history and KST checks passed');
 const bad=await boot('bad',snapshot);
 assert.equal(bad.box['#retry-load'].hidden,false);
 assert.deepEqual(JSON.parse(bad.map.get('hooproulette.active.web.v1')),snapshot);
 const hang=await boot('hang',snapshot);
 assert.equal(hang.box['#retry-load'].hidden,false);
 await new Promise(r=>setTimeout(r,160));
 assert.match(hang.box['#loading-copy'].textContent,/too long/);
 console.log('Startup regression checks passed');
})().catch(err=>{console.error(err);process.exitCode=1});
