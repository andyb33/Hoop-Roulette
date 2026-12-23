const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const get=f=>fs.readFileSync('browser/dist/'+f,'utf8');
async function boot(mode, saved, html=get('index.html')){
const map=new Map(),box={},requests=[];
if(saved)map.set('hooproulette.active.web.v1',JSON.stringify(saved));
function el(sel){
 if(sel.startsWith('#')&&!html.includes('id="'+sel.slice(1)+'"'))return null;
 return box[sel]??={style:{setProperty(){}},dataset:{},hidden:sel==="#retry-load",classList:{contains(n){return !!this[n]},add(n){this[n]=true},toggle(){},remove(){}},setAttribute(){},querySelector:el,addEventListener(){},showModal(){},append(){},replaceChildren(){}};
}
const tabs=[...html.matchAll(/data-career="(.*?)"/g)].map(m=>Object.assign(el("tab-"+m[1]),{dataset:{career:m[1]}}));
const ctx=vm.createContext({console:['bad','hang'].includes(mode)?{...console,error:()=>{}}:console,window:null,document:{querySelector:el,querySelectorAll:s=>s==='[data-career]'?tabs:[],body:el('body'),createElement:el,getElementById:id=>el('#'+id)},innerWidth:mode==='fresh'?1280:390,matchMedia:()=>({matches:true}),addEventListener(){},localStorage:{getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)},setTimeout:(f,t)=>setTimeout(f,t===30000?(mode==='hang'?200:30000):t===15000?(mode==='hang'?100:15000):t).unref(),clearTimeout,AbortController,Response,DecompressionStream,fetch:async(url,opts)=>{
requests.push(url);
if(mode==='hang')return new Promise((_,reject)=>opts?.signal?.addEventListener('abort',()=>reject(Error('timeout'))));
if(mode==='bad')return new Response('bad',{status:503});
return new Response(fs.readFileSync('browser/dist'+url.split('?')[0]));
}});
ctx.window=ctx;for(const m of html.matchAll(/<script>([^]*?)<\/script>/g))vm.runInContext(m[1],ctx);
vm.runInContext(get('engine.js'),ctx);
vm.runInContext(get('app.js'),ctx);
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
 const bad=await boot('bad',snapshot);
 assert.equal(bad.box['#retry-load'].hidden,false);
 assert.deepEqual(JSON.parse(bad.map.get('hooproulette.active.web.v1')),snapshot);
 const hang=await boot('hang',snapshot);
 assert.equal(hang.box['#retry-load'].hidden,false);
 await new Promise(r=>setTimeout(r,160));
 assert.match(hang.box['#loading-copy'].textContent,/too long/);
 console.log('Startup regression checks passed');
})().catch(err=>{console.error(err);process.exitCode=1});
