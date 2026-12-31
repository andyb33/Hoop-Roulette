const state = { game: null, keeps: new Set(), busy: false, selectedCategory: null, finishedShownId: null, animation: null };

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const desktopMode = false;
let desktopSettings = null;
let desktopPending = Promise.resolve();
let desktopPendingCount = 0;
function readSetting(key) {
  if (desktopSettings !== null) return desktopSettings[key] ?? null;
  return localStorage.getItem(key);
}
function saveSetting(key, value) {
  if (desktopMode) {
    if (desktopSettings !== null) desktopSettings[key] = value;
    desktopPendingCount += 1;
    desktopPending = desktopPending.catch(() => {}).then(() => request("/api/desktop-storage", {key, value}))
      .finally(() => { desktopPendingCount -= 1; });
    desktopPending.catch(() => { $("#message").textContent = "Your app settings or scores could not be saved. Please check disk space and permissions."; });
  } else {
    try { localStorage.setItem(key, value); } catch (_) { /* Session state remains available. */ }
  }
}
const INSTANT_STORAGE = "hoopreel.instantSpins.v1";
function readInstantSpins() {
  try { return readSetting(INSTANT_STORAGE) === "true"; }
  catch (_) { return false; }
}
let instantSpins = readInstantSpins();
$("#instant-spins").checked = instantSpins;
function setInstantSpins(enabled) {
  instantSpins = enabled;
  $("#instant-spins").checked = enabled;
  saveSetting(INSTANT_STORAGE, String(enabled));
  if (enabled) skipAnimation();
}

const CATEGORY_CODES = {
  all_nba_third: "NBA 3", all_nba_second: "NBA 2", all_nba_first: "NBA 1",
  champion: "CHAMP", all_defense_second: "DEF 2", all_defense_first: "DEF 1",
  major_award: "MVP+",
};

const ACTIVE_KEY='hooproulette.active.web.v1';
const DAILY_KEY='hooproulette.daily.web.v1';
const MODE_KEY='hooproulette.mode.web.v1';
let unlimited, dailyRaw, active;
function loadDaily() {
  const day=HoopEngine.day();
  const raw=localStorage.getItem(DAILY_KEY);
  const saved=JSON.parse(raw);
  const game=new HoopEngine(unlimited.data);
  game.day=day;
  game.id='daily-v1-'+day;
  if(saved?.id===game.id) game.restore(saved);
  dailyRaw=raw;
  return game;
}
function syncDaily() {
  if(!active?.day || state.busy) return;
  try {
    if(active.day!==HoopEngine.day() || localStorage.getItem(DAILY_KEY)!==dailyRaw)
      switchMode(true);
  } catch { $('#message').textContent='Daily needs browser storage.'; }
}
async function switchMode(isDaily) {
  if(state.busy || !active) return;
  setBusy(true);
  try {
    const next=isDaily?loadDaily():unlimited;
    active=next;
    saveSetting(MODE_KEY,isDaily?'daily':'unlimited');
    $('#finished').close();
    $('#final-badges').textContent='';
    $('#message').textContent='';
    state.keeps.clear();
    state.selectedCategory=null;
    const game=await request('/api/state');
    setBusy(false);
    render(game);
    switchMobileView('draw');
  } catch(error) {
    setBusy(false);
    $('#message').textContent=error.message;
  }
}
$('#unlimited-mode').onclick=()=>{if(active?.day) switchMode(false)};
$('#daily-mode').onclick=()=>{if(!active?.day) switchMode(true);else syncDaily()};
window.addEventListener('focus',syncDaily);
window.addEventListener('storage',syncDaily);
function checkMidnight() {
  syncDaily();
  setTimeout(checkMidnight,Math.max(1000,86400000-(Date.now()+32400000)%86400000));
}

const startupController = new AbortController();
const startupTimer = setTimeout(() => startupController.abort(), 30000);
const engineReady = fetch('/pool.json', {signal:startupController.signal}).then(response => {
  if (!response.ok) throw Error('The game data could not load. Refresh to retry.');
  return response.json();
}).finally(() => clearTimeout(startupTimer)).then(data => {
  unlimited=new HoopEngine(data);
  active=unlimited;
  try {
    const saved=JSON.parse(localStorage.getItem(ACTIVE_KEY));
    if(saved) unlimited.restore(saved);
  } catch { unlimited.reset(); }
  try { if(readSetting(MODE_KEY)==='daily') active=loadDaily(); } catch {}
  checkMidnight();
});

async function request(path,body=null) {
  await engineReady;
  const engine=active;
  const run=()=>applyAction(engine,path,body);
  if(active.day && path!=='/api/state' && globalThis.navigator?.locks)
    return navigator.locks.request(DAILY_KEY,run);
  return run();
}
async function rankedAction(engine,path,body) {
  const db=await window.hoopDatabase();
  const {data:{session}}=await db.auth.getSession();
  const owner=engine.rankedOwner||window.hoopOwner;
  if(!owner||session?.user.id!==owner)throw Error('Sign back in with the account that started this game.');
  const {data,error}=await db.functions.invoke('hoop-turn',{body:{
    id:engine.id,revision:engine.events.length,action:path==='/api/spin'?'spin':'score',
    keeps:body.keeps||[],category:body.category
  }});
  if(error||!data?.snapshot)throw Error('Ranked game unavailable. Check your connection and retry.');
  const game=engine.restore({...data.snapshot,rankedOwner:owner});
  if(game.player){
    const rows=engine.data.rows.filter(r=>r.pool===game.player.pool);
    const names=k=>[...new Set(rows.map(r=>r[k]))];
    game.animation_choices={season:names('season'),team:names('team'),player:names('name')};
  }
  if(data.resumed){
    state.keeps.clear();
    state.selectedCategory=null;
    game.resumed=true;
  }
  return game;
}
async function applyAction(engine,path,body) {
  const writing=engine.day && path!=='/api/state';
  if(writing) {
    if(path==='/api/new') throw Error('One Daily per day.');
    if(engine.day!==HoopEngine.day() || localStorage.getItem(DAILY_KEY)!==dailyRaw) {
      setTimeout(syncDaily,0);
      throw Error('Daily changed. Check the current draw.');
    }
  }
  const before=writing && engine.snapshot();
  let game;
  if (path === '/api/state') game = engine.state();
  else if (path === '/api/new') game = engine.reset();
  else if (engine.rankedOwner || (!engine.events.length && !engine.current && !Object.keys(engine.card).length && window.hoopOwner))
    game=await rankedAction(engine,path,body);
  else if (path === '/api/spin') game = engine.spin(body.keeps || []);
  else if (path === '/api/score') game = engine.score(body.category);
  else throw Error('Unknown game command');
  if(writing) {
    const raw=JSON.stringify(engine.snapshot());
    try { localStorage.setItem(DAILY_KEY,raw); dailyRaw=raw; }
    catch { engine.restore(before); throw Error('Daily needs free browser storage to save your game.'); }
  } else if(!engine.day) {
    try { localStorage.setItem(ACTIVE_KEY,JSON.stringify(engine.snapshot())); } catch {}
  }
  trackBadges(engine, game, path);
  trackCareer(engine, game);
  return game;
}

function categoryRow(category) {
  const score = category.used ? category.score : category.preview;
  const qualifies = category.section === "Accolades" && !category.used && (category.preview ?? 0) > 0;
  const elite = !category.used && category.glow_threshold && (category.preview ?? 0) >= category.glow_threshold;
  const selected = !category.used && state.selectedCategory === category.id;
  const scoredHighlight = category.used && (
    (category.section === "Accolades" && category.score > 0) ||
    (category.glow_threshold && category.score >= category.glow_threshold)
  );
  const detail = category.used && category.selection
    ? `${category.selection.player} · ${category.selection.season} ${category.selection.team}`
    : category.unavailable ? "N/A this season · sacrifice for 0" : category.preview !== null ? "Available for this player" : "Spin to preview";
  const valueLabel = category.formula || (category.fixed_value ? `${category.fixed_value} pts` : "");
  const code = CATEGORY_CODES[category.id];
  const badge = "";
  const status = category.used ? `<span class="category-status" aria-label="Scored">✓</span>` : "";
  const classes = [category.used && "used", qualifies && "qualified", elite && "elite", selected && "selected", scoredHighlight && "scored-highlight"].filter(Boolean).join(" ");
  return `<button class="category ${classes}" data-category="${category.id}" aria-pressed="${selected}" ${category.used || category.preview === null ? "disabled" : ""}>
    ${badge}<span class="category-copy"><strong>${category.label} <em>${valueLabel}</em></strong><small>${detail}</small></span>
    <b>${!category.used && category.unavailable ? "N/A" : score ?? "—"}</b>${status}
  </button>`;
}

function render(game, { preserveReels = false } = {}) {
  state.game = game;
  const isDaily=!!game.day;
  $('#daily-mode').setAttribute('aria-pressed',String(isDaily));
  $('#unlimited-mode').setAttribute('aria-pressed',String(!isDaily));
  $('#daily-info').hidden=!isDaily;
  $('#daily-date').textContent=game.day||'';
  $('#new-game').hidden=isDaily;
  if(!game.complete) $('#sync-result').textContent='';
  $('#play-again').textContent=isDaily?'Go to Unlimited':'Play Again';
  $('#result-mode').textContent=isDaily?'DAILY · '+game.day:'UNLIMITED · GAME COMPLETE';
  if(game.complete){
    $('#final-best').textContent='Personal best: '+scores.best;
    $('#finished').classList.remove('new-record');
  }
  favoriteButton();
  if (state.selectedCategory) {
    const selected = game.categories.find(category => category.id === state.selectedCategory);
    if (!selected || selected.used || selected.preview === null) state.selectedCategory = null;
  }

  $("#header-turn").textContent = game.complete ? "Final" : `${game.turn} / ${game.turns_total}`;
  $("#turn-label").textContent = game.complete ? "Game complete" : `Turn ${game.turn} of ${game.turns_total}`;
  $("#spin-label").textContent = game.complete ? "Final score: "+game.total_score : game.spins_used ? `Spin ${game.spins_used} of ${game.spins_total}` : "Ready to spin";
  if(active.rankedOwner) $('#spin-label').textContent+=' · Ranked';
  $("#total-score").textContent = game.total_score;
  $("#upper-score").textContent = game.upper_total;
  $("#upper-target").textContent = game.upper_target;
  $("#filled-count").textContent = `${game.categories.filter(c => c.used).length} / ${game.turns_total} filled`;
  $(".bonus-track").setAttribute("aria-valuenow", Math.min(game.upper_total, game.upper_target));
  $(".bonus-track").setAttribute("aria-valuemax", game.upper_target);
  $("#bonus-score").textContent = game.bonus ? `+${game.bonus}` : "0";
  $("#bonus-progress").style.width = `${Math.min(100, (game.upper_total / game.upper_target) * 100)}%`;
  const remaining = Math.max(0, game.upper_target - game.upper_total);
  $("#bonus-remaining").textContent = remaining === 0
    ? "Upper bonus earned!" : `${remaining} point${remaining === 1 ? "" : "s"} to bonus${game.complete ? " · game complete" : ""}`;
  $("#clear-keeps").disabled = state.busy || game.complete || !game.keeps_allowed || game.rerolls_left === 0 || state.keeps.size === 0;

  $("#header-best").textContent = scores.best;
  if (game.normal_pool) {
    const pool = game.normal_pool;
    $("#season-coverage").textContent = `${pool.seasons} seasons · ${pool.first_season}–${pool.last_season}${game.goat_enabled ? " · Earlier legends in Prehistoric Jackpots" : ""}`;
  }
  updatePreviewButton();
  const player = game.player;
  if (!game.keeps_allowed) state.keeps.clear();
  const jackpot = player && player.pool !== "normal";
  $(".game-panel").dataset.jackpot = jackpot ? player.pool : "";
  $("#jackpot-banner").classList.toggle("hidden", !jackpot);
  if (jackpot) jackpotBanner(player.pool, false);
  $("#dev-jackpots").classList.toggle("hidden", !game.dev_jackpots);
  $$("[data-force]").forEach(button => { button.disabled = state.busy || game.complete || (player && !game.rerolls_left); });
  if (!preserveReels) {
    $("#season-value").textContent = player?.season || "—";
    $("#team-value").textContent = player?.team || "—";
    $("#player-value").textContent = player?.name || "—";
  }

  $("#player-card").classList.toggle("hidden", !player);
  $("#player-empty").querySelector("h2").textContent=game.complete ? game.total_score+" points" : "Your next pick awaits.";
  $("#player-empty").querySelector("p").textContent=game.complete
    ? (isDaily ? "Daily complete. Come back at midnight KST or play Unlimited." : "Scorecard complete. Start a new game to play again.")
    : (isDaily ? "Everyone starts with the same draw. Your keeps and picks shape what comes next." : "Spin a season, team and player. Keep your best reels. Build your scorecard.");
  $("#player-empty").classList.toggle("hidden", !!player);
  if (player) {
    $("#player-context").textContent = `${player.season}  ·  ${player.team}`;
    $("#player-name").textContent = player.name;
    $("#jersey").textContent = `#${player.jersey_display}`;
    $("#jersey").style.setProperty("--team-primary", player.team_colors.primary);
    $("#jersey").style.setProperty("--team-secondary", player.team_colors.secondary);
    $("#stats").innerHTML = Object.entries(player.stats)
      .map(([label, value]) => `<div class="${value === null ? "stat-unavailable" : ""}"><strong>${value ?? "N/A"}</strong><span>${label}</span></div>`).join("");
    $("#awards").innerHTML = player.awards.length
      ? player.awards.map(award => `<div class="award-badge"><span>${award.label.split(" ").map(word => word[0]).join("").slice(0, 3)}</span><strong>${award.label}</strong></div>`).join("")
      : `<p class="no-awards">No qualifying accolades</p>`;
    $("#historical-note").classList.toggle("hidden", !player.unavailable_awards.length);
    $("#historical-note").textContent = player.unavailable_awards.length
      ? `${player.unavailable_awards.join(" · ")} not awarded this season. N/A stats may be scored for 0.` : "";
  }

  const grouped = game.categories.reduce((groups, item) => {
    (groups[item.section] ||= []).push(item);
    return groups;
  }, {});
  const classic = [...(grouped.Stats || []), ...(grouped.Joker || [])];
  $("#scorecard").innerHTML = [["Classic stats", classic], ["Accolades", grouped.Accolades || []]].map(([label, categories]) => `
    <section class="score-section" aria-label="${label}"><h3>${label}<span>Points</span></h3>${categories.map(categoryRow).join("")}</section>
  `).join("");
  $$(".category").forEach(button => { button.title = button.textContent.trim().replace(/\s+/g, " "); });
  $$(".category:not(:disabled)").forEach(button => button.addEventListener("click", () => selectCategory(button.dataset.category)));

  $$(".slot").forEach(button => {
    const keepName = button.dataset.keep;
    button.disabled = !player || !game.keeps_allowed || game.rerolls_left === 0 || state.busy;
    button.classList.toggle("kept", state.keeps.has(keepName));
    button.setAttribute("aria-pressed", state.keeps.has(keepName) ? "true" : "false");
    button.querySelector(".keep-text").textContent = jackpot ? "Keeps unavailable" : state.keeps.has(keepName) ? `${keepName} kept` : `Keep ${keepName}`;
  });

  const allKept = state.keeps.size === 3;
  const spinButton = $("#spin");
  spinButton.disabled = state.busy || game.complete || (player && (game.rerolls_left === 0 || allKept));
  spinButton.querySelector(".spin-copy").textContent = player
    ? (game.rerolls_left ? (jackpot ? "Spin again · release jackpot" : "Spin open reels") : "Choose a score")
    : game.complete ? "Game complete" : "Spin the roulette";
  $("#spin-count").textContent = player
    ? (game.rerolls_left ? `${game.rerolls_left} reroll${game.rerolls_left === 1 ? "" : "s"} remaining` : "No spins remaining")
    : game.complete ? "14 of 14 filled" : "3 spins available";

  const selectedCategory = game.categories.find(category => category.id === state.selectedCategory);

  $("#selected-category").textContent = selectedCategory
    ? `${selectedCategory.label} · ${selectedCategory.preview} points`
    : game.complete ? "Game complete · your final scorecard" : player ? "Choose a scorecard category" : "Spin to find your first player";
  $("#confirm-score").disabled = !selectedCategory || state.busy;
  $("#confirm-score").textContent = selectedCategory ? (selectedCategory.unavailable ? "Sacrifice for 0" : `Score ${selectedCategory.preview} points`) : "Confirm score";

  if (game.complete) {
    $("#final-score").textContent = game.total_score;
    $("#final-breakdown").textContent = `Upper: ${game.upper_total} · Bonus: +${game.bonus}`;
    saveCompletedScore(game);
    if (state.finishedShownId !== game.game_id) {
      state.finishedShownId = game.game_id;
      $("#finished").showModal();
    }
  }
  $("#mobile-turn").textContent = game.complete ? "Complete" : `Turn ${game.turn} / 14`;
  $("#mobile-scorecard").textContent = `Scorecard · ${game.categories.filter(c=>c.used).length}/14`;
  fitLayout();
}

function skipAnimation() {
  if (!state.animation) return;
  state.animation.skipped = true;
  state.animation.finish?.();
}

function cycleReel(name, finalValue, duration, choices = []) {
  const value = $(`#${name}-value`);
  const slot = value.closest(".slot");
  if (state.keeps.has(name) || reducedMotion.matches || instantSpins || state.animation?.skipped) {
    value.textContent = finalValue;
    return Promise.resolve();
  }
  if (!choices.length) choices = [finalValue];
  slot.classList.add("spinning");
  const timer = window.setInterval(() => {
    value.textContent = choices[Math.floor(Math.random() * choices.length)];
  }, 62);
  return new Promise(resolve => {
    const animation = state.animation;
    let finished = false;
    let timeout;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      window.clearInterval(timer);
      value.textContent = finalValue;
      slot.classList.remove("spinning");
      playSound("stop");
      if (!animation?.skipped) {
        slot.classList.add("landed");
        window.setTimeout(() => slot.classList.remove("landed"), 360);
      }
      if (animation) animation.finish = null;
      resolve();
    };
    if (animation) animation.finish = finish;
    timeout = window.setTimeout(finish, duration);
  });
}

async function animateReels(game) {
  const player = game.player;
  if (!player) return;
  const jackpot = player.pool !== "normal";
  $("#jackpot-banner").classList.add("hidden");
  $(".game-panel").dataset.jackpot = jackpot ? player.pool : "";
  $(".game-panel").classList.remove("jackpot-hit");
  if (jackpot) {
    state.keeps.clear();
    jackpotBanner(player.pool, true);
    $("#jackpot-banner").classList.remove("hidden");
  }
  $("#player-card").classList.add("is-waiting");
  const choices = game.animation_choices || {};
  // Resolve the context before previewing the next reel; time never grows with pool size.
  const reroll = game.spins_used > 1;
  const durations = jackpot ? [450, 350, 550] : reroll ? [250, 180, 300] : [400, 280, 420];
  for (const name of ["team", "player"]) {
    if (!state.keeps.has(name)) $(`#${name}-value`).textContent = "…";
  }
  await cycleReel("season", player.season, durations[0], choices.season);
  await cycleReel("team", player.team, durations[1], choices.team);
  await cycleReel("player", player.name, durations[2], choices.player);
  $("#player-card").classList.remove("is-waiting");
  if (jackpot) {
    jackpotBanner(player.pool, false);
    if (!reducedMotion.matches && !instantSpins && !state.animation?.skipped) {
      $(".game-panel").classList.add("jackpot-hit");
      $("#jackpot-particles").replaceChildren(...Array.from({ length: 16 }, (_, i) => {
        const particle = document.createElement("i");
        particle.style.setProperty("--x", `${(i / 15) * 100}%`);
        particle.style.setProperty("--delay", `${(i % 4) * 70}ms`);
        return particle;
      }));
      window.setTimeout(() => { $(".game-panel").classList.remove("jackpot-hit"); $("#jackpot-particles").replaceChildren(); }, 1800);
    }
  }
}

function jackpotBanner(pool, anticipating) {
  $("#jackpot-icon").textContent = pool === "award" ? "🏆" : "🦕";
  $("#jackpot-title").textContent = anticipating ? "A legend is incoming…" : pool === "award" ? "Award Jackpot" : "Prehistoric Jackpot";
  $("#jackpot-note").textContent = anticipating ? "Watch the reels land" : "Score this result or spin again · no Keeps";
}

async function spin(forcePool = null) {
  if (state.busy) return;
  setBusy(true);
  state.selectedCategory = null;
  try {
    if (forcePool) state.keeps.clear();
    unlockAudio();
    const game = await request("/api/spin", { keeps: [...state.keeps], ...(forcePool ? { force_pool: forcePool } : {}) });
    $("#message").textContent = game.resumed?'Resumed your ranked game.':'';
    if(game.resumed){setBusy(false);render(game);return;}
    state.animation = { skipped: false, finish: null };
    $("#skip-animation").disabled = reducedMotion.matches || instantSpins;
    await animateReels(game);
    playSound(game.player?.pool !== "normal" ? "jackpot" : "reveal");
    setBusy(false);
    render(game);
  } catch (error) {
    $("#message").textContent = error.message;
    setBusy(false);
    if (state.game) render(state.game);
  } finally {
    state.animation = null;
    syncDaily();
    $("#skip-animation").disabled = true;
  }
}

function selectCategory(category) {
  if (state.busy) return;
  state.selectedCategory = state.selectedCategory === category ? null : category;
  render(state.game);
}

async function score(category) {
  if (state.busy || !category) return;
  setBusy(true);
  try {
    const game = await request("/api/score", { category });
    $("#message").textContent=game.resumed?'Resumed your ranked game.':'';
    playSound("score");
    if (!reducedMotion.matches) { $(".score-panel").classList.add("scored"); window.setTimeout(() => $(".score-panel").classList.remove("scored"), 500); }
    state.keeps.clear();
    state.selectedCategory = null;
    setBusy(false);
    render(game);
    if (!game.complete) switchMobileView("draw");
    else if(careerSaved && badgeSaved) window.backupCompletedGame?.(game.game_id);
    else $('#sync-result').textContent='Check browser storage. Cloud backup skipped.';
  } catch (error) {
    $("#message").textContent = error.message;
    setBusy(false);
    render(state.game);
  }
}

function requestNewGame() {
  if (state.busy) return;
  const game = state.game;
  if (game?.day) return switchMode(false);
  if (game && !game.complete && (game.spins_used > 0 || game.categories.some(category => category.used))) {
    $("#restart-confirm").showModal();
    return;
  }
  return newGame();
}

function clearKeeps() {
  if (state.busy || !state.game || state.game.complete) return;
  state.keeps.clear();
  render(state.game);
}

async function newGame() {
  if (state.busy) return;
  setBusy(true);
  try {
    const game = await request("/api/new", {});
    state.keeps.clear();
    state.selectedCategory = null;
    $("#finished").close();
    $("#restart-confirm").close();
    setBusy(false);
    render(game);
    switchMobileView("draw");
  } catch (error) {
    $("#message").textContent = error.message;
    setBusy(false);
  }
}

function setBusy(value) {
  state.busy = value;
  favoriteButton();
  document.body.classList.toggle("busy", value);
  $("#new-game").disabled = value;
  $("#play-again").disabled = value;
  $("#confirm-restart").disabled = value;
  $("#clear-keeps").disabled = value || !state.game || state.game.complete || !state.game.keeps_allowed || state.game.rerolls_left === 0 || state.keeps.size === 0;
}

$$(".slot").forEach(button => button.addEventListener("click", () => {
  if (state.busy) return;
  playSound("keep");
  const keep = button.dataset.keep;
  state.keeps.has(keep) ? state.keeps.delete(keep) : state.keeps.add(keep);
  render(state.game);
}));
$("#spin").addEventListener("click", () => spin());
$("#skip-animation").addEventListener("click", skipAnimation);
$("#instant-spins").addEventListener("change", event => setInstantSpins(event.target.checked));
$("#clear-keeps").addEventListener("click", clearKeeps);
$$("[data-force]").forEach(button => button.addEventListener("click", () => spin(button.dataset.force)));
$("#confirm-score").addEventListener("click", () => score(state.selectedCategory));
$("#new-game").addEventListener("click", requestNewGame);
$("#play-again").addEventListener("click", requestNewGame);
$("#cancel-restart").addEventListener("click", () => $("#restart-confirm").close());
$("#confirm-restart").addEventListener("click", newGame);


const SCORE_STORAGE = "hoopreel.scores.v1";
function readScores() {
  try {
    const data = JSON.parse(readSetting(SCORE_STORAGE) || "null");
    if (data && Array.isArray(data.recent) && Number.isFinite(data.best)) {
      data.recent = data.recent.filter(item => item && typeof item.id === "string" && Number.isFinite(item.total)).slice(0, 50);
      return data;
    }
  } catch (_) { /* Storage may be unavailable; gameplay still works. */ }
  return { recent: [], best: 0 };
}
let scores = readScores();
let clearedCompletedId = null;
function saveCompletedScore(game) {
  if (game.day && readSetting('hooproulette.cleared.daily')===game.game_id) return;
  if (game.game_id === clearedCompletedId || game.dev_jackpots || scores.recent.some(item => item.id === game.game_id)) return;
  const newBest = game.total_score > scores.best;
  scores.best = Math.max(scores.best, game.total_score);
  $("#finished").classList.toggle("new-record", newBest);
  $("#header-best").classList.toggle("record-hit", newBest);
  $("#header-best").textContent = scores.best;
  if (newBest) playSound("record");
  scores.recent.unshift({ ranked:!!active.rankedOwner, id: game.game_id, day:game.day, date: new Date(Date.now()).toISOString(), total: game.total_score,
    upper: game.upper_total, bonus: game.bonus,
    categories: game.categories.map(c => ({ label: c.label, score: c.score, selection: c.selection })) });
  scores.recent = scores.recent.slice(0, 50);
  saveSetting(SCORE_STORAGE, JSON.stringify(scores));
  const engine=active;
  try { const logs = JSON.parse(localStorage.getItem('hooproulette.logs.web.v1') || '[]'); logs.push(engine.log()); localStorage.setItem('hooproulette.logs.web.v1', JSON.stringify(logs.slice(-100))); } catch (_) {}
  $("#final-best").textContent = `${newBest ? "New personal best! " : "Personal best: "}${scores.best}`;
}
let historyIndex = 0;
function renderScoreHistory() {
  $("#history-best").textContent = `Personal best: ${scores.best}`;
  const list = $("#history-scores");
  list.replaceChildren();
  historyIndex = Math.max(0, Math.min(historyIndex, scores.recent.length - 1));
  const item = scores.recent[historyIndex];
  $('#history-result').disabled=!item;
  if (item) {
    const summary = document.createElement("div");
    summary.className = "history-summary";
    const total = document.createElement("strong");
    total.textContent = `${item.day ? "Daily · "+item.day : "Unlimited"} · ${item.total} points`;
    const info = document.createElement("p");
    info.textContent = `${new Date(item.date).toLocaleString()} · Upper: ${item.upper} · Bonus: +${item.bonus}`;
    summary.append(total, info);
    list.append(summary);
    const grid = document.createElement("div");
    grid.className = "history-grid";
    for (const category of item.categories || []) {
      const row = document.createElement("div");
      row.className = "history-row";
      const heading = document.createElement("div");
      const label = document.createElement("span");
      label.textContent = category.label;
      const score = document.createElement("strong");
      score.textContent = category.score;
      heading.append(label, score);
      const pick = category.selection;
      const detail = document.createElement("p");
      detail.textContent = pick ? `${pick.player} · ${pick.season} ${pick.team}` : "—";
      detail.title = detail.textContent;
      row.append(heading, detail);
      grid.append(row);
    }
    list.append(grid);
  } else list.textContent = "Finish a game to save your first score.";
  $("#history-position").textContent = item ? `${historyIndex + 1} / ${scores.recent.length} games` : "No games yet";
  $("#history-previous").disabled = historyIndex === 0;
  $("#history-next").disabled = historyIndex >= scores.recent.length - 1;
  if ($("#score-history").open) fitHistoryDialog();
}
function showScoreHistory() {
  historyIndex = 0;
  renderScoreHistory();
  $("#score-history").showModal();
  fitHistoryDialog();
}
function fitHistoryDialog() {
  const dialog = $("#score-history");
  if (window.innerWidth <= 900) { dialog.style.setProperty("--dialog-scale", 1); return; }
  const scale = Math.min(1, ((window.innerWidth || 1280) - 40) / 800,
    ((window.innerHeight || 860) - 40) / (dialog.scrollHeight || 600));
  dialog.style.setProperty("--dialog-scale", scale);
}
$("#history-previous").addEventListener("click", () => { historyIndex -= 1; renderScoreHistory(); });
$("#history-next").addEventListener("click", () => { historyIndex += 1; renderScoreHistory(); });
$("#view-scorecard").addEventListener("click", () => $("#finished").close());
$("#show-history").addEventListener("click", showScoreHistory);
$("#close-history").addEventListener("click", () => $("#score-history").close());

function fitLayout() {
  const shell = $(".app-shell");
  if (window.innerWidth <= 900) { shell.style.width = ""; shell.style.height = ""; shell.style.transform = "none"; return; }
  const width = Math.max(1100, Math.min(1600, window.innerWidth || 1280));
  let height = Math.max(800, Math.min(900, window.innerHeight || 860));
  shell.style.width = `${width}px`;
  shell.style.height = `${height}px`;
  for (let pass = 0; pass < 2; pass++) {
    const overflow = Math.max(0, ...$$(".game-panel, .score-panel, .score-section").map(panel => panel.scrollHeight - panel.clientHeight));
    if (overflow < 1) break;
    height += overflow + 4;
    shell.style.height = `${height}px`;
  }
  const scale = Math.min(1, (window.innerWidth || width) / width, (window.innerHeight || height) / height);
  shell.style.transform = `translate(-50%, -50%) scale(${scale})`;
}
window.addEventListener("resize", fitLayout);
window.addEventListener("resize", () => { if ($("#score-history").open) fitHistoryDialog(); });
fitLayout();

const SOUND_STORAGE = "hooproulette.sound.v1";
let soundEnabled = false;
try { soundEnabled = readSetting(SOUND_STORAGE) === "true"; } catch (_) {}
let audioContext = null;
function renderSoundToggle() {
  $("#sound-toggle").textContent = soundEnabled ? "Sound on" : "Sound off";
  $("#sound-toggle").setAttribute("aria-pressed", String(soundEnabled));
}
function unlockAudio() {
  if (!soundEnabled) return;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!audioContext) audioContext = new Context();
    audioContext.resume()?.catch(() => {});
  } catch (_) { /* Sound is optional; gameplay stays available. */ }
}
function playSound(kind) {
  if (!soundEnabled) return;
  unlockAudio();
  if (!audioContext) return;
  try {
    const notes = {keep:[420],stop:[240],reveal:[360,480],score:[520,660],record:[523,659,784,1047],jackpot:[392,523,659,784,1047]}[kind] || [360];
    notes.forEach((hz, i) => {
      const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
      const start = audioContext.currentTime + i * .085;
      oscillator.type = "sine"; oscillator.frequency.value = hz;
      gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(.045, start + .008);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .12);
      oscillator.connect(gain); gain.connect(audioContext.destination);
      oscillator.start(start); oscillator.stop(start + .13);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
  } catch (_) {}
}
renderSoundToggle();
$("#sound-toggle").addEventListener("click", () => {
  soundEnabled = !soundEnabled; saveSetting(SOUND_STORAGE, String(soundEnabled));
  renderSoundToggle(); if (soundEnabled) playSound("keep"); else audioContext?.suspend()?.catch(() => {});
});
let previewIndex = 0;
function canPreview() {
  return !state.busy && state.game?.rerolls_left > 0 && state.game?.keeps_allowed && state.keeps.size === 2 && state.keeps.has("team") && state.keeps.has("player");
}
function updatePreviewButton() {
  $("#show-preview").disabled = !canPreview();
  $("#show-preview").textContent = canPreview() ? `Reroll possibilities · ${(state.game.reroll_preview || []).length} season(s)` : "Keep Team + Player to preview seasons";
}
function renderPreview() {
  const rows = state.game?.reroll_preview || [];
  previewIndex = Math.max(0, Math.min(previewIndex, rows.length - 1));
  const row = rows[previewIndex];
  const points = rows.flatMap(r => r.categories.filter(c => c.id === "points").map(c => c.score));
  $("#preview-title").textContent = `${state.game.player.name} · ${state.game.player.team}`;
  $("#preview-summary").textContent = rows.length ? `${rows.length} eligible season(s)${points.length ? ` · Points score range: ${Math.min(...points)}–${Math.max(...points)}` : ""}${rows.length === 1 && row.same_season ? " · No alternative season; this result will repeat" : " · Current season excluded"}` : "No eligible seasons.";
  $("#preview-season").textContent = row?.season || "—";
  const grid = $("#preview-categories"); grid.replaceChildren();
  for (const category of row?.categories || []) {
    const item = document.createElement("div"); item.className = "preview-item" + (category.section === "Accolades" && category.score > 0 ? " qualifies" : "");
    const label = document.createElement("span"), value = document.createElement("strong");
    label.textContent = category.label; value.textContent = category.available ? `${category.score} pts` : "N/A · 0 pts";
    item.append(label,value); grid.append(item);
  }
  $("#preview-position").textContent = `${previewIndex + 1} / ${rows.length}`;
  $("#preview-previous").disabled = previewIndex === 0;
  $("#preview-next").disabled = previewIndex >= rows.length - 1;
}
$("#show-preview").addEventListener("click", () => { if (!canPreview()) return; previewIndex = 0; renderPreview(); $("#reroll-preview").showModal(); });
$("#close-preview").addEventListener("click", () => $("#reroll-preview").close());
$("#preview-previous").addEventListener("click", () => { previewIndex--; renderPreview(); });
$("#preview-next").addEventListener("click", () => { previewIndex++; renderPreview(); });
$("#clear-history").addEventListener("click", () => { $("#clear-history-error").textContent = ""; $("#clear-history-confirm").showModal(); });
$("#cancel-clear-history").addEventListener("click", () => $("#clear-history-confirm").close());
async function clearScoreHistory() {
  const empty = {recent:[],best:0};
  $("#confirm-clear-history").disabled = true;
  try {
    if (desktopMode) {
      await desktopPending;
      const previous = desktopSettings[SCORE_STORAGE];
      saveSetting(SCORE_STORAGE, JSON.stringify(empty));
      try { await desktopPending; } catch (error) { desktopSettings[SCORE_STORAGE] = previous; throw error; }
    } else localStorage.setItem(SCORE_STORAGE, JSON.stringify(empty));
    scores = empty; historyIndex = 0;
    clearedCompletedId = state.game?.complete ? state.game.game_id : null;
    if (unlimited.state().complete) {
      localStorage.removeItem(ACTIVE_KEY);
      if(active!==unlimited) unlimited.reset();
    }
    const savedDaily=JSON.parse(localStorage.getItem(DAILY_KEY));
    if (savedDaily && Object.keys(savedDaily.card).length===14) saveSetting('hooproulette.cleared.daily',savedDaily.id);
    $("#header-best").textContent = "0"; $("#header-best").classList.remove("record-hit");
    $("#final-best").textContent = "Personal best: 0";
    $("#finished").classList.remove("new-record");
    renderScoreHistory(); $("#clear-history-confirm").close();
  } catch (_) { $("#clear-history-error").textContent = "Could not clear saved scores. Please try again."; }
  finally { $("#confirm-clear-history").disabled = false; }
}
$("#confirm-clear-history").addEventListener("click", clearScoreHistory);

function switchMobileView(view) {
  document.body.dataset.view = view;
  $("#mobile-draw").setAttribute("aria-selected", String(view === "draw"));
  $("#mobile-scorecard").setAttribute("aria-selected", String(view === "score"));
  if (window.innerWidth <= 900) window.scrollTo({top:0,behavior:"instant"});
}
$("#mobile-draw").addEventListener("click", () => switchMobileView("draw"));
$("#mobile-scorecard").addEventListener("click", () => switchMobileView("score"));
$("#mobile-view-score").addEventListener("click", () => switchMobileView("score"));
$("#export-logs").addEventListener("click", () => {
  try {
    const text = localStorage.getItem('hooproulette.logs.web.v1') || '[]';
    const blob = new Blob([JSON.parse(text).map(row=>JSON.stringify(row)).join('\n')],{type:'application/x-ndjson'});
    const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href=url;link.download='hoop-roulette-web-playtests.jsonl';link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  } catch (_) { $("#message").textContent = "Could not export playtest logs."; }
});

const badgeKey = 'hooproulette.achievements.v1';
const badgeNames = {
  score100:'Century Club', score200:'Double Century', score300:'300 Club', score400:'400 Club',
  score500:'500 Club', score761:'Perfect Score', games1:'First Game', games5:'Starting Five',
  games10:'Double Digits', games50:'Season Regular', games100:'100 Games Club',
  bonus:'Bonus Territory', award:'Award Jackpot', prehistoric:'Prehistoric Jackpot',
  both:'Seen ’Em Both', year:'Different Year, Same Guy', called:'Called It', clean:'No Empty Boxes'
};
const challenges = {
  bonus:'Earn the +35 Upper Bonus.', year:'Keep Team and Player, change the season and score that player this turn.',
  called:'Score a Champion for 25 points on the first spin of a turn.',
  clean:'Score at least 1 point in each of the 14 categories. Bonus points don’t count.',
  award:'Land an Award Jackpot.', prehistoric:'Land a Prehistoric Jackpot.',
  both:'Land both jackpot types across your games.', score761:'Finish with the maximum 761 points.'
};
let badges, badgeTimer, badgeSaved = true;
function trackBadges(engine, game, path) {
  try {
    if (!badges) {
      try { badges = JSON.parse(localStorage.getItem(badgeKey)); } catch {}
      if (!Array.isArray(badges?.earned) || !Array.isArray(badges?.ids)) {
        badges = {earned:[],ids:[],best:scores.best || 0};
        let logs;
        try { logs = JSON.parse(localStorage.getItem('hooproulette.logs.web.v1')); } catch {}
        for (const log of (Array.isArray(logs) ? logs : [])) {
          if (log?.events?.filter(e => e.event === 'score').length === 14)
            HoopEngine.achievements(badges,{id:log.game_id,events:log.events,total:log.final_score,complete:true});
        }
        for (const item of scores.recent) HoopEngine.achievements(badges,{...item,complete:true});
      }
    }
    const fresh = HoopEngine.achievements(badges,{id:game.game_id,events:engine.events,
      total:game.total_score,bonus:game.bonus,complete:game.complete});
    try { localStorage.setItem(badgeKey,JSON.stringify(badges)); badgeSaved=true; } catch { badgeSaved=false; }
    if (path === '/api/new') $('#final-badges').textContent = '';
    if (fresh.length && path !== '/api/state') {
      const msg = 'Unlocked: ' + fresh.map(id => badgeNames[id]).join(' · ');
      if (game.complete) $('#final-badges').textContent = msg;
      else {
        const toast = $('#badge-toast');
        toast.textContent = msg;
        clearTimeout(badgeTimer);
        badgeTimer = setTimeout(() => toast.textContent = '',4500);
      }
    }
  } catch (error) { badgeSaved = false; console.warn('Achievement progress unavailable',error); }
}
function openBadges() {
  if (!badges) return;
  const list = $('#badge-list');
  list.replaceChildren();
  const add = (tag, text, cls='') => {
    const el = document.createElement(tag);
    el.className = cls; el.textContent = text; list.append(el); return el;
  };
  $('#badge-count').textContent = badges.earned.length + ' / ' + Object.keys(badgeNames).length + ' unlocked';
  for (const [label,key,value,targets] of [
    ['Highest final score','score',badges.best,[100,200,300,400,500]],
    ['Completed games','games',badges.ids.length,[1,5,10,50,100]]
  ]) {
    const goal = targets.find(n => n > value);
    add('h3',label+' · '+value+(goal ? ' / '+goal : ' · All tiers earned'));
    const bar = add('progress',''); bar.max = goal || targets.at(-1); bar.value = value;
    bar.setAttribute('aria-label',label);
    const row = add('div','','tiers');
    for (const n of targets) {
      const tier = document.createElement('span');
      tier.textContent = (value >= n ? '✓ ' : '') + n + ' · ' + badgeNames[key+n];
      tier.className = value >= n ? 'earned' : ''; row.append(tier);
    }
  }
  add('h3','Challenges');
  for (const [id,desc] of Object.entries(challenges)) {
    const done = badges.earned.includes(id);
    const hidden = !done && ['both','score761'].includes(id);
    const row = add('div','','badge-row'+(done?' earned':''));
    const name = document.createElement('strong');
    name.textContent = hidden ? 'Secret achievement' : (done?'✓ ':'') + badgeNames[id];
    row.append(name,document.createTextNode(hidden?'Hidden until unlocked':desc));
  }
  add('p',badgeSaved ? 'Saved in this browser · Clearing scores keeps achievement progress.' : 'Progress may only last for this session.');
  $('#badges').showModal();
}
$('#show-badges').addEventListener('click',openBadges);
$('#close-badges').addEventListener('click',()=>$('#badges').close());


const careerKey = 'hooproulette.career.web.v1';
let career, careerSaved = true;
function storeCareer() {
  try { localStorage.setItem(careerKey,JSON.stringify(career)); careerSaved=true; }
  catch { careerSaved=false; }
}
function trackCareer(engine,game) {
  try {
    if (!career) {
      try { career = JSON.parse(localStorage.getItem(careerKey)); } catch {}
      if (!Array.isArray(career?.ids) || !Array.isArray(career?.favorites)) career=HoopEngine.newCareer();
      let logs;
      try { logs=JSON.parse(localStorage.getItem('hooproulette.logs.web.v1')); } catch {}
      for (const run of [...(Array.isArray(logs)?logs:[]),...scores.recent]) {
        if (run) HoopEngine.recordCareer(career,run,game.categories);
      }
      storeCareer();
    }
    if (game.complete && !game.dev_jackpots && !career.ids.includes(game.game_id)) {
      if (HoopEngine.recordCareer(career,engine.log(),game.categories)) storeCareer();
    }
  } catch (err) { careerSaved=false; console.warn('Career progress unavailable',err); }
}
function favoriteButton() {
  const p=state.game?.player, btn=$('#favorite-spin');
  const saved=!!p && !!career?.favorites.some(r=>r.entry_id===p.entry_id);
  btn.disabled=!p || state.busy || !career;
  btn.setAttribute('aria-pressed',String(saved));
  btn.textContent=saved?'★ Saved':'☆ Save spin';
}
$('#favorite-spin').addEventListener('click',()=>{
  const p=state.game?.player;
  if (!p || !career || state.busy) return;
  const i=career.favorites.findIndex(r=>r.entry_id===p.entry_id);
  if (i>=0) career.favorites.splice(i,1);
  else {
    const {entry_id,name,season,team,pool,scores}=p;
    career.favorites.unshift({entry_id,name,season,team,pool,scores});
  }
  storeCareer(); favoriteButton();
  if (!careerSaved) $('#message').textContent='Storage full or unavailable. Changes are session only.';
});
function drawCareer(tab) {
  const c=career, n=c.ids.length, body=$('#career-body');
  body.replaceChildren();
  for (const b of $$('[data-career]')) b.setAttribute('aria-pressed',String(b.dataset.career===tab));
  const add=(parent,tag,txt,cls='')=>{
    const el=document.createElement(tag); el.className=cls; el.textContent=txt; parent.append(el); return el;
  };
  const line=(label,value,detail='',parent=body)=>{
    const row=add(parent,'div','','career-line');
    const left=add(row,'div',label);
    if (detail) add(left,'small',detail);
    add(row,'strong',String(value));
    return row;
  };
  const heading=title=>add(body,'h3',title);
  const where=r=>[r.season,r.team].join(' · ');
  const categories=state.game.categories;
  if (tab==='favorites') {
    if (!c.favorites.length) add(body,'p','Tap ☆ Save spin beside the season preview to keep a player here, even if you reroll.');
    for (const r of c.favorites) {
      const d=add(body,'details','');
      const summary=add(d,'summary',r.name+' · '+where(r));
      if (r.pool!=='normal') add(summary,'small',r.pool==='award'?'Award Jackpot':'Prehistoric Jackpot');
      for (const k of categories) line(k.label,r.scores[k.id],'',d);
      const remove=add(d,'button','Remove saved spin','secondary');
      remove.onclick=()=>{career.favorites=career.favorites.filter(f=>f.entry_id!==r.entry_id);storeCareer();favoriteButton();drawCareer(tab);};
    }
  } else if (!n) add(body,'p','Finish a game to see your career numbers and category records.');
  else if (tab==='records') {
    heading('Best pick by category');
    for (const k of categories) {
      const r=c.records[k.id];
      line(k.label,r.score || '—',r.score ? r.name+' · '+where(r) : 'No positive score yet');
    }
  } else {
    const strip=add(body,'div','','career-strip');
    for (const [key,val] of [['Games',n],['Best',c.best],['Average',(c.total/n).toFixed(1)],['Bonus',Math.round(100*c.bonuses/n)+'%']]) {
      const block=add(strip,'div',key); add(block,'strong',String(val));
    }
    heading('Recent scores · oldest to newest');
    const chart=add(body,'div','','form-chart');
    const high=Math.max(...c.last.map(x=>x.total),1);
    for (const {total,date} of c.last) {
      const bar=add(chart,'div',String(total));
      bar.title=date.slice(0,10)+' · '+total+' points';
      add(bar,'span','').style.height=(2+52*total/high)+'px';
    }
    line('Upper bonus',c.bonuses+' / '+n,'120+ across all five Classic Stats');
    heading('Most drafted · by player name');
    for (const [name,count] of Object.entries(c.picks).sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,5))
      line(name,count+(count===1?' pick':' picks'));
    heading('Spin breakdown · '+c.logged+' logged games');
    if (c.logged) {
      line('Spins per game',(c.spins/c.logged).toFixed(1),c.spins+' spins · '+c.kept+' with Keeps');
      line('Award Jackpots',c.award);
      line('Prehistoric Jackpots',c.prehistoric,'Includes jackpots you rerolled');
    } else add(body,'p','Complete a new game to start tracking spins.');
  }
  $('#career-note').textContent=careerSaved?'Local stats · Completed games from available records · v0.17.4':'Storage unavailable. New progress may be lost on refresh.';
  body.scrollTop=0;
}
$('#show-career').onclick=()=>{if(career){drawCareer('overview');$('#career').showModal();}};
$('#close-career').onclick=()=>$('#career').close();
for (const b of $$('[data-career]')) b.onclick=()=>drawCareer(b.dataset.career);

async function initializeGame() {
  try {
    if (desktopMode) {
      desktopSettings = await request("/api/desktop-storage");
      instantSpins = readInstantSpins();
      $("#instant-spins").checked = instantSpins;
      scores = readScores();
      soundEnabled = readSetting(SOUND_STORAGE) === "true";
      renderSoundToggle();
      $("#history-storage-note").textContent = "Last 50 games · saved on this device";
    }
    render(await request("/api/state"));
  } catch (error) { $("#message").textContent = error.message; console.error('Unable to start Hoop Roulette', error); $('#loading-copy').textContent = startupController.signal.aborted ? 'Loading took too long. Check your connection and try again.' : 'The game could not start. Please try again.'; $('#retry-load').hidden = false; return; }
  $("#loading-status").classList.add("hidden");
}
window.gameStartup=initializeGame();
