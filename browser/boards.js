// Public results deliberately contain no account identifiers or private game logs.
function resultText(game){
  const squares=game.categories.map(c=>c.score===0?'⬛':c.score>=40?'🟧':'🟩');
  // The jersey category is stored last, but displayed seventh.
  squares.splice(6,0,squares.pop());
  return ['Hoop Roulette · '+(game.day?'Daily '+game.day:'Unlimited'),
    game.total+' pts'+(game.bonus?' · +35 bonus included':''),
    squares.slice(0,7).join(''),squares.slice(7).join(''),
    'https://hoop-roulette.onrender.com'].join('\n');
}
function postData(game,name){
  return {p_mode:game.day?'daily':'unlimited',
    p_day:game.day||HoopEngine.day(Date.parse(game.date)),p_name:name.trim(),
    p_card:game.categories.map(c=>[c.score,c.selection.player,c.selection.season,c.selection.team])};
}
if(typeof module!=='undefined') module.exports={resultText,postData};
else {
 const el=id=>document.getElementById(id);
 const board=el('board'), body=el('board-body'), mode=el('board-mode'), period=el('board-period');
 const panel=el('result-panel'), note=el('post-note'), nameInput=el('board-name');
 let game, timer, generation=0;
 function add(parent,tag,text,cls=''){
   const node=document.createElement(tag);
   node.textContent=text;node.className=cls;parent.append(node);return node;
 }
 async function query(tag){
   const ticket=++generation;
   const daily=mode.value==='daily';
   el('board-rule').textContent=daily?'Daily · Combined points. Today’s picks unlock at midnight.':'Unlimited · Best game per player. Select a score to view picks.';
   body.textContent='Loading standings…';
   try{
     const db=await window.hoopDatabase();
     const {data,error}=await db.rpc('hoop_board',{p_mode:mode.value,p_period:period.value,p_tag:tag?.tag??null});
     if(ticket!==generation)return;
     if(error)throw error;
     body.replaceChildren();
     if(tag){
       add(body,'button','← Standings','secondary').onclick=()=>query();
       add(body,'h3',tag.nickname+' #'+tag.tag+' · '+tag.pts+' pts');
       for(const row of data){
         const card=add(body,'details','');
         add(card,'summary',row.played+' · '+row.points+' pts');
         if(!row.picks){add(card,'p','Picks hidden until midnight KST.');card.open=true;continue;}
         card.open=data.length===1;
         let sum=0;
         row.picks.forEach(([pts,player,season,team],i)=>{
           const line=add(card,'div','','board-pick');
           add(line,'small',state.game.categories[i].label);
           add(line,'span',player+' · '+season+' '+team);
           add(line,'strong',String(pts));sum+=pts;
         });
         add(card,'p','Upper bonus: +'+(row.points-sum));
       }
     } else {
       if(!data.length)body.textContent='No scores yet. Finish a game and post your result.';
       for(const row of data){
         const btn=add(body,'button','','board-entry');
         add(btn,'strong','#'+row.place);
         add(btn,'span',row.nickname+' #'+row.tag);
         add(btn,'strong',row.pts+' pts ›');
         btn.onclick=()=>query(row);
       }
     }
   } catch(error){
     if(ticket!==generation)return;
     body.textContent=error?.code==='PGRST202'?'Leaderboards are not active yet. You can still share your result.':'Could not load standings. ';
     add(body,'button','Retry','secondary').onclick=()=>query();
   }
 }
 function defaults(){period.value=mode.value==='daily'?'today':'all';query();}
 function showBoard(day){
   mode.value=day?'daily':'unlimited';
   board.showModal();defaults();
   function tick(){
     clearTimeout(timer);
     timer=setTimeout(()=>{if(board.open){query();tick();}},1800000-Date.now()%1800000+250);
   }
   tick();
 }
 board.onclose=()=>{clearTimeout(timer);generation++;};
 mode.onchange=defaults;period.onchange=()=>query();
 el('board-close').onclick=()=>board.close();
 el('board-open').onclick=()=>showBoard(state.game.day);
 el('result-board').onclick=()=>showBoard(game.day);
 el('result-close').onclick=()=>panel.close();
 function result(item){
   if(!item)return;
   game=item;
   el('share-copy').textContent=resultText(game);
   el('copy-note').textContent='';
   el('share-result').hidden=!navigator.share;
   const eligible=(game.day||HoopEngine.day(Date.parse(game.date)))===HoopEngine.day();
   el('post-form').hidden=!eligible;
   note.textContent=eligible?'Posting requires a Google account. Sharing works without one.':'Only today’s games can be posted.';
   panel.showModal();
 }
 el('finished-result').onclick=()=>result({day:state.game.day,total:state.game.total_score,bonus:state.game.bonus,
   categories:state.game.categories,date:scores.recent.find(r=>r.id===state.game.game_id)?.date||active.started});
 el('history-result').onclick=()=>result(scores.recent[historyIndex]);
 el('copy-result').onclick=async()=>{
   try{await navigator.clipboard.writeText(resultText(game));el('copy-note').textContent='Copied!';}
   catch{el('copy-note').textContent='Select the result above to copy it.';}
 };
 el('share-result').onclick=async()=>{
   try{await navigator.share({text:resultText(game)});}
   catch(e){if(e.name!=='AbortError')el('copy-result').click();}
 };
 el('post-form').onsubmit=async e=>{
   e.preventDefault();
   const name=nameInput.value.trim();
   if(!/^[a-zA-Z0-9_가-힣-]{2,16}$/.test(name)){note.textContent='Use 2–16 letters, Korean characters, numbers, _ or -.';return;}
   const btn=el('post-result'), current=game;
   btn.disabled=true;note.textContent='Posting…';
   try{
     const db=await window.hoopDatabase();
     const auth=await db.auth.getSession();
     if(!auth.data.session){note.textContent='Use Sign in at the top right, then reopen this game in Scores & stats.';return;}
     const {data,error}=await db.rpc('hoop_post',postData(current,name));
     if(error)throw error;
     if(game===current)note.textContent=data==='posted'?'Posted to the leaderboard.':current.day?'Your Daily score is already posted.':'Your existing score is as good or better.';
   }catch(err){
     note.textContent=err?.code==='PGRST202'?'Leaderboards are not active yet.':err?.message==='Day closed'?'This game’s KST day has ended.':'Could not post. Check your connection and try again.';
   }finally{btn.disabled=false;}
 };
}
