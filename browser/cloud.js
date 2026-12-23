// Explicit backups only. Gameplay stays local, including the daily attempt lock.
const fields = {
  scores:'hoopreel.scores.v1',
  badges:'hooproulette.achievements.v1',
  career:'hooproulette.career.web.v1'
};
function validate(save) {
  const {scores:s,badges:b,career:c}=save;
  if (save.version!==1 || !Array.isArray(s?.recent) || !Number.isFinite(s.best) ||
      !Array.isArray(b?.earned) || !Array.isArray(b.ids) || !Number.isFinite(b.best) ||
      !Array.isArray(c?.ids) || !Array.isArray(c.last) || !Array.isArray(c.favorites) ||
      !c.records || !c.picks || !Number.isFinite(c.total) ||
      s.recent.some(r=>!Array.isArray(r?.categories) || !Number.isFinite(r.total)))
    throw Error('This backup is incomplete or incompatible.');
  return save;
}
function snapshot(storage) {
  const save={version:1};
  for(const [field,key] of Object.entries(fields))
    save[field]=JSON.parse(storage.getItem(key));
  save.scores ??= {recent:[],best:0};
  return validate(save);
}
function restore(storage,save) {
  validate(save);
  const written=[];
  try {
    for(const [field,key] of Object.entries(fields)){
      const previous=storage.getItem(key);
      storage.setItem(key,JSON.stringify(save[field]));
      written.push([key,previous]);
    }
  } catch(error) {
    for(const [key,old] of written.reverse()){
      if(old===null) storage.removeItem(key);
      else storage.setItem(key,old);
    }
    throw error;
  }
}
async function upload(db,user_id,revision,payload){
  const table=db.from('hoop_saves');
  const query=revision
    ? table.update({payload}).eq('user_id',user_id).eq('revision',revision)
    : table.insert({user_id,payload});
  const {data,error}=await query.select('revision').maybeSingle();
  if(error?.code==='23505' || (!data&&!error)) throw Error('Cloud save changed. Reopen Cloud saves to review it.');
  if(error) throw Error('Backup failed. Check your connection and try again.');
}

async function init(config) {
  if(!config.url || !config.publishableKey) return;
  const byId=id=>document.getElementById(id);
  const panel=byId('cloud-panel'), status=byId('cloud-status');
  const open=byId('cloud-open'), login=byId('cloud-login'), logout=byId('cloud-logout');
  const save=byId('cloud-save'), load=byId('cloud-restore');
  const buttons=[login,logout,save,load];
  const redirectTo=location.origin+'/';
  const params=new URLSearchParams(location.search);
  let db, user, row, busy=false;
  async function run(action){
    if(busy) return;
    busy=true;
    buttons.forEach(b=>b.disabled=true);
    try {await action();}
    catch(e){status.textContent=e.message || 'Cloud unavailable. Your local game still works.';}
    finally {busy=false;buttons.forEach(b=>b.disabled=false);}
  }
  async function refresh(){
    buttons.forEach(b=>b.hidden=true);
    status.textContent='Connecting…';
    if(!db){
      const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
      db=createClient(config.url,config.publishableKey,{auth:{flowType:'pkce',detectSessionInUrl:false}});
    }
    if(params.has('code') || params.has('error')){
      const code=params.get('code');
      history.replaceState(null,'',redirectTo);
      params.delete('code');params.delete('error');
      if(!code || (await db.auth.exchangeCodeForSession(code)).error){
        login.hidden=false;
        throw Error('Sign-in did not finish. Try again in the same browser.');
      }
    }
    const result=await db.auth.getSession();
    if(result.error) throw Error('Unable to check your session.');
    user=result.data.session?.user;
    login.hidden=!!user;
    logout.hidden=!user;
    if(!user){status.textContent='Sign in to back up your progress.';return;}
    const {data,error}=await db.from('hoop_saves').select('payload,revision,saved_at').eq('user_id',user.id).maybeSingle();
    if(error) throw Error('Cannot read your cloud save. Reopen to retry.');
    row=data;
    status.textContent=user.email+' · '+(row ? 'Backup: '+new Date(row.saved_at).toLocaleString() : 'No backup yet');
    save.hidden=false;
    load.hidden=!row;
  }
  open.hidden=false;
  open.onclick=()=>{panel.showModal();run(refresh);};
  byId('cloud-close').onclick=()=>panel.close();
  login.onclick=()=>run(async()=>{
    const {error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo}});
    if(error) throw Error('Google sign-in unavailable.');
  });
  logout.onclick=()=>run(async()=>{
    const {error}=await db.auth.signOut({scope:'local'});
    if(error) throw Error('Unable to sign out. Try again.');
    row=null;
    await refresh();
  });
  async function checkUser(){
    const {data,error}=await db.auth.getUser();
    if(error || data.user?.id!==user.id) throw Error('Account changed. Reopen Cloud saves.');
  }
  save.onclick=()=>run(async()=>{
    if(!confirm('Back up this browser’s scores, achievements and stats to '+user.email+'? This replaces any previous backup.')) return;
    await checkUser();
    await upload(db,user.id,row?.revision,snapshot(localStorage));
    await refresh();
  });
  load.onclick=()=>run(async()=>{
    if(!confirm('Replace local scores, achievements, stats and saved spins with the backup from '+user.email+'? This cannot be undone.')) return;
    await checkUser();
    restore(localStorage,row.payload);
    location.reload();
  });
  if(params.has('code') || params.has('error')) open.onclick();
}
if(typeof module!=='undefined') module.exports={snapshot,restore,upload};
else init(window.hoopCloud||{});
