const assert=require('node:assert/strict');
const {snapshot,restore,upload}=require('./cloud.js');
const values=new Map();
const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
const payload={version:1,scores:{recent:[],best:321},badges:{ids:['x'],earned:['games1'],best:321},career:{ids:['x'],last:[],favorites:[{name:'Eric Williams'}],picks:{},records:{},total:321}};
values.set('hooproulette.daily.web.v1','locked');
restore(storage,payload);
assert.deepEqual(snapshot(storage),payload);
assert.equal(values.get('hooproulette.daily.web.v1'),'locked');
assert.throws(()=>restore(storage,{...payload,version:9}),/incompatible/);
assert.throws(()=>restore({...storage,setItem(k,v){
  if(k.includes('career'))throw Error('quota');
  storage.setItem(k,v);
}},{...payload,scores:{recent:[],best:999}}),/quota/);
assert.deepEqual(snapshot(storage),payload);
(async()=>{
 const db={from:()=>db,insert:()=>db,update:()=>db,select:()=>db,
   eq(k,v){this[k]=v;return this;},maybeSingle(){return this.result;}};
 db.result={data:null,error:{code:'23505'}};
 await assert.rejects(upload(db,'me',null,payload),/changed/);
 db.result={data:null,error:null};
 await assert.rejects(upload(db,'me','old',payload),/changed/);
 assert.equal(db.revision,'old');
 assert.equal(db.user_id,'me');
 db.result={data:{revision:'new'},error:null};
 await upload(db,'me','current',payload);
 console.log('Cloud backup, rollback, Daily isolation and conflict tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
