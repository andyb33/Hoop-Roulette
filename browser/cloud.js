// Manual and post-game backups. Gameplay stays local, including the daily attempt lock.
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
  if(error?.code==='23505' || (!data&&!error)) throw Error('Your backup changed. Reopen Account & progress to review it.');
  if(error) throw Error('Backup failed. Check your connection and try again.');
  return data.revision;
}

function sameSave(a,b){
  if(a===b) return true;
  if(!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&sameSave(a[k],b[k]));
}
function linked(link,id,row,local){
  if(link && link.user!==id) return false;
  if(row) return link?.revision===row.revision || sameSave(row.payload,local);
  if(link?.revision===null) return true;
  return !link?.revision && !local?.career?.ids.length && !local?.career?.favorites.length && !local?.scores?.best && !local?.badges?.earned.length;
}

async function init(config,client) {
  if(!config.url || !config.publishableKey) return;
  const byId=id=>document.getElementById(id);
  const panel=byId('cloud-panel'), status=byId('cloud-status');
  const open=byId('cloud-open'), login=byId('cloud-login'), logout=byId('cloud-logout');
  const save=byId('cloud-save'), load=byId('cloud-restore');
  const account=byId('account'), auto=byId('auto-save'), wrap=byId('auto-wrap');
  const linkKey='hooproulette.cloud.link.v1';
  const readLink=()=>JSON.parse(localStorage.getItem(linkKey));
  const remember=revision=>localStorage.setItem(linkKey,JSON.stringify({user:user.id,revision}));
  const disabledKey=()=> 'hooproulette.auto.off.'+user.id;
  const buttons=[login,logout,save,load,auto];
  auto.onchange=()=>localStorage.setItem(disabledKey(),auto.checked?'0':'1');
  let pending;
  function identity(){
    const name=user?.user_metadata?.given_name || user?.user_metadata?.full_name?.split(' ')[0] || 'Account';
    account.textContent=user ? name+' ▾' : 'Sign in';
    account.toggleAttribute('data-signed',!!user);
    account.title=user?'Account & progress':'Sign in with Google';
  }
  const redirectTo=location.origin+'/';
  const params=new URLSearchParams(location.search);
  let db=client, user, row, busy=false;
  async function run(action){
    if(busy) return;
    busy=true;
    buttons.forEach(b=>b.disabled=true);
    try {await action();}
    catch(e){status.textContent=e.message || 'Cloud unavailable. Your local game still works.';}
    finally {busy=false;buttons.forEach(b=>b.disabled=false);if(pending){const id=pending;pending=null;window.backupCompletedGame(id);}}
  }
  window.hoopDatabase=async()=>{
    if(!db){
      const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
      db??=createClient(config.url,config.publishableKey,{auth:{flowType:'pkce',detectSessionInUrl:false}});
    }
    return db;
  };
  async function refresh(){
    wrap.hidden=true;auto.hidden=false;[login,logout,save,load].forEach(b=>b.hidden=true);
    status.textContent='Connecting…';
    await window.hoopDatabase();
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
    window.hoopOwner=user?.id||null;
    identity();
    login.hidden=!!user;
    logout.hidden=!user;
    if(!user){status.textContent='Sign in to back up your progress.';return;}
    const {data,error}=await db.from('hoop_saves').select('payload,revision,saved_at').eq('user_id',user.id).maybeSingle();
    if(error) throw Error('Cannot read your backup. Reopen to retry.');
    row=data;
    status.textContent=user.email+' · '+(row ? 'Backup: '+new Date(row.saved_at).toLocaleString() : 'No backup yet');
    const link=readLink();
    let local;
    try {local=snapshot(localStorage);} catch {}
    const ok=local && linked(link,user.id,row,local);
    if(ok) remember(row?.revision||null);
    wrap.hidden=!ok;
    auto.checked=!!ok && localStorage.getItem(disabledKey())!=='1';
    if(!ok) status.textContent+=' · Choose Back up or Restore to link this device before auto-saving.';
    save.hidden=false;
    load.hidden=!row;
  }
  window.backupCompletedGame=id=>{
    if(busy){pending=id;return;}
    if(!user) return;
    const result=byId('sync-result');
    return run(async()=>{
      const link=readLink();
      if(localStorage.getItem(disabledKey())==='1') return;
      if(link?.user!==user.id || link.revision!==(row?.revision??null) || wrap.hidden){
        result.textContent='Auto-save paused. Review Account & progress.';
        return;
      }
      result.textContent='Saving…';
      try {
        const data=snapshot(localStorage);
        if(data.scores.recent[0]?.id!==id || !data.career.ids.includes(id)) throw Error('Incomplete local save');
        await checkUser();
        const revision=await upload(db,user.id,link.revision,data);
        remember(revision);
        row={revision,payload:data};
        result.textContent='Progress saved';
        if(panel.open) await refresh();
      } catch {
        result.textContent='Backup failed. Open Account & progress to retry.';
      }
    });
  };
  open.hidden=false;
  account.hidden=false;
  account.onclick=async()=>{
    if(user || busy) return open.onclick();
    panel.showModal();
    await run(refresh);
    if(!user && !login.hidden && panel.open) login.click();
  };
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
    if(error || data.user?.id!==user.id) throw Error('Account changed. Reopen Account & progress.');
  }
  save.onclick=()=>run(async()=>{
    if(!confirm('Back up this browser’s scores, achievements and stats to '+user.email+'? This replaces any previous backup.')) return;
    await checkUser();
    remember(await upload(db,user.id,row?.revision,snapshot(localStorage)));
    await refresh();
  });
  load.onclick=()=>run(async()=>{
    if(!confirm('Replace local scores, achievements, stats and saved spins with the backup from '+user.email+'? This cannot be undone.')) return;
    await checkUser();
    restore(localStorage,row.payload);
    remember(row.revision);
    location.reload();
  });
  if(params.has('code') || params.has('error')) open.onclick();
  else if(client || localStorage.getItem('sb-'+new URL(config.url).hostname.split('.')[0]+'-auth-token')) {
    await window.gameStartup;
    await run(refresh);
  }
}
if(typeof module!=='undefined') module.exports={snapshot,restore,upload,linked,init};
else init(window.hoopCloud||{});
