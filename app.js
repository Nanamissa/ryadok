import {lineFor,chartPanel,rowSummary} from './jacquard.js';
let chartZoom=24,wholeRow=true;

// Advance speech only. Group markers and the row counter remain manual.
let pacedMode=false, pacing=null;
function projectTempo(line){
  const [project]=current(book);
  const key=line.c.DoubleKnit?'PairTempo':'StitchTempo';
  const speed=project[key];
  const valid=x=>Number.isFinite(x) && x>=.5 && x<=30;
  if(speed && valid(speed.seconds) && Array.isArray(speed.samples) &&
      speed.samples.length<=5 && speed.samples.every(valid)) return speed;
  return project[key]={seconds:line.c.DoubleKnit?4:2,samples:[]};
}
function stopPacing(learn=false){
  if(!pacing) return;
  const {start,line,speed,paused,timer}=pacing;
  clearTimeout(timer);
  pacing=null;
  window.speechSynthesis?.cancel();
  if(!learn || paused) return;
  const x=(performance.now()-start)/1000/line.n;
  if(x<.5 || x>30 || x>speed.seconds*3 || x<speed.seconds/4) return;
  speed.updated=Math.max(Date.now(),(speed.updated||0)+1);
  speed.samples.push(x);
  if(speed.samples.length>5) speed.samples.shift();
  const a=[...speed.samples].sort((a,b)=>a-b);
  speed.seconds=Math.round((a[(a.length-1)>>1]+a[a.length>>1])*5)/10;
}
function paceText(){
  const {line,index}=pacing,r=line.runs[index];
  const n=r.end-r.start,d=n%100>=11 && n%100<=14?0:n%10;
  const unit=(line.c.DoubleKnit?['пара','пары','пар']:['петля','петли','петель'])[d===1?0:d>=2 && d<=4?1:2];
  return line.yarns[r.id].name+', '+n+' '+unit;
}
function paceControls(line){
  if(!pacedMode) return btn('paceOn','В моём темпе','wide mint');
  const speed=projectTempo(line);
  return '<div class="line">'+btn('paceSpeed','−','mint',-1)+
    '<strong>'+speed.seconds.toFixed(1)+' с на '+(line.c.DoubleKnit?'пару':'петлю')+'</strong>'+
    btn('paceSpeed','+','mint',1)+'</div><small id="paceNow"></small><div class="line">'+
    btn('pacePause',pacing?.paused?'Продолжить':'Пауза','wine')+
    btn('paceOff','Без пауз','mint')+'</div>';
}
function paceStatus(){
  if(!pacing || !$('#paceNow')) return;
  $('#paceNow').textContent=(pacing.paused?'Пауза':'Сейчас')+' · '+paceText()+' · '+(pacing.index+1)+' / '+pacing.line.runs.length;
}
function nextPhrase(){
  const p=pacing;
  if(!p || p.paused) return;
  if(document.hidden || modal.open) return pausePacing();
  if(window.speechSynthesis?.speaking){
    p.timer=setTimeout(nextPhrase,150);
    return;
  }
  speakRun(p.index+1);
}
function speakRun(index,resume=false){
  const p=pacing;
  const run=p.line.runs[index];
  if(!run) return;
  clearTimeout(p.timer);
  p.index=index;
  paceStatus();
  sound(paceText(),true);
  if(!resume) p.due=performance.now()+1000*(run.end-run.start)*p.speed.seconds;
  if(index+1<p.line.runs.length) p.timer=setTimeout(nextPhrase,Math.max(300,p.due-performance.now()));
}
function beginPacing(t,line){
  stopPacing();
  const [project]=current(book);
  pacing={t,projectId:project.SyncId,part:project.Selected,row:t.Row,start:performance.now(),index:0,speed:projectTempo(line),line};
  speakRun(0);
}
function pausePacing(){
  if(!pacing) return;
  if(pacing.paused){
    const shift=performance.now()-pacing.paused;
    pacing.start+=shift;
    pacing.due+=shift;
    pacing.paused=0;
    speakRun(pacing.index,true);
  }else{
    clearTimeout(pacing.timer);
    window.speechSynthesis?.cancel();
    pacing.paused=performance.now();
  }
  paceStatus();
  const b=$('[data-a=pacePause]');
  if(b)b.textContent=pacing.paused?'Продолжить':'Пауза';
}

const chartSpeech=line=>line && (wholeRow?rowSummary(line,true).text:line.speech);
import { conversion } from './conversion.js';
import { events, id, part, project, current, valid, ended, row, stats, next, done, step, trackRow, adjust, parsePlan, finishChoice, finish } from './core.js';
import { listen, stop } from './voice.js';
import { recovery, readLocal, writeLocal, readUpdate, saveState, attachmentKeys, removeUnused, normalize, upload, load } from './storage.js';
import { $, esc, btn, projectList } from './ui.js';
import { paintGrid, mark } from './grid.js';
import { createScanner } from './scanner.js';
const modal = $('#modal'),
  body = $('#body'),
  copy = x => structuredClone(x);
let state = readLocal('ryadok8', {
    base: null,
    book: null,
    rev: ''
  }),
  book = copy(state.book);
let toastID,
  mic = false,
  spoken = '',
  gridURL,
  viewer,
  offline = false;
const standalone = () => navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
let installEvent, installed = false;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvent = e;
});
window.addEventListener('appinstalled', () => {
  installed = true;
  const button = $('[data-a=install]');
  if (button) button.hidden = true;
  installEvent = null;
});
async function installHome() {
  if (standalone()) return close();
  if (installEvent) {
    const ev = installEvent;
    installEvent = null;
    await ev.prompt();
    return;
  }
  if (/Android/i.test(navigator.userAgent)) {
    return popup('Установка на телефон', '<p>Открой меню браузера ⋮ и выбери «Добавить на главный экран» или «Установить приложение».</p>');
  }
  const chrome = /CriOS/.test(navigator.userAgent);
  const share = '<svg width="20" height="22" viewBox="0 0 24 26" style="vertical-align:middle" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10H3V24H21V10H17M12 16V2M7 7L12 2L17 7"/></svg>';
  popup('На экран «Домой»', '<img width="74" height="74" style="border-radius:18px;display:block;margin:10px auto 20px" src="./apple-touch-icon.png" alt="Рядок"><ol class="guide"><li>В ' + (chrome ? 'Chrome' : 'Safari') + ' нажми ' + share + ' <b>«Поделиться»</b>. В Safari кнопка может быть в меню страницы.</li><li>Прокрути список и выбери <b>«' + (chrome ? 'Добавить на главный экран' : 'На экран „Домой“') + '»</b>.</li><li>Включи «Открыть как веб-приложение», если есть такой пункт, и нажми <b>«Добавить»</b>.</li></ol><p>Открой значок с интернетом и дождись «Готово офлайн». Добавляй изделия уже там. У Safari и значка могут быть разные сохранения.</p>' + btn('close', 'Вернуться к странице', 'wide mint'));
}
let rowToast = false;
function notify(text) {
  rowToast = false;
  const el = $('#toast');
  el.textContent = text;
  el.style.display = 'block';
  clearTimeout(toastID);
  toastID = setTimeout(() => el.style.display = 'none', 3600);
}
function problem(e) {
  let text = e.message || String(e);
  if (modal.open) $('#problem').textContent = text;else notify(text);
}
function persist() {
  saveState(state, book, problem);
}
function changed(explicit=false) {
  const before = state.book;
  try {
    if (!valid(book)) throw Error('Некорректный план');
    normalize(book);
    const [old,oldPart]=current(before), [active,part]=current(book);
    if(!applyingCloud && (explicit===true || old?.SyncId!==active.SyncId ||
       old?.Selected!==active.Selected || oldPart?.Row!==part.Row ||
       oldPart?.Finished!==part.Finished || oldPart?.GuideIndex!==part.GuideIndex))
      book.ActiveAt=Math.max(Date.now(),(Number(before?.ActiveAt)||0)+1);
    state.book = copy(book);
    persist();
  } catch (e) {
    book = copy(before);
    state.book = before;
    draw();
    throw e;
  }
  draw();
  if (localStorage.getItem("vault84")) queueVault(); else sync81.schedule();
}
function badge() {
  $('#sync').textContent = syncStatus || (offline ? 'Готово офлайн' : 'Локально');
  $('#sync').className = (syncStatus ? ['Синхронно','В облаке'].includes(syncStatus) : offline) ? '' : 'warn';
}
function popup(title, html) {
  if(pacing && !pacing.paused) pausePacing();
  stopScan();
  body.innerHTML = '<div class="line"><h2>' + esc(title) + '</h2>' + btn('close', '×', 'close') + '</div><div id="problem"></div>' + html;
  if (!modal.open) modal.showModal();
  body.scrollTop = 0;
  modal.scrollTop = 0;
}
function close() {
  stopScan();
  if (syncStatus === "Закрой редактор") sync81.schedule();
  documentRequest++;
  modal.close();
  if (vaultClient && !applyingCloud && !document.hidden && vaultDeferred) queueVault(0);
  vaultDeferred=false;
  viewer = null;
  if (gridURL) {
    URL.revokeObjectURL(gridURL);
    gridURL = null;
  }
}
modal.addEventListener('cancel', e => {
  e.preventDefault();
  close();
});
function draw() {
  if (rowToast) {
    clearTimeout(toastID);
    $('#toast').style.display = 'none';
    rowToast = false;
  }
  badge();
  let [p, t] = current(book);
  // A sync replaces the book object. Keep the timer and cue if the row is unchanged.
  if(pacing && pacing.t!==t && t && pacing.projectId===p.SyncId && pacing.part===p.Selected && pacing.row===t.Row){
    const line=lineFor(t);
    if(line && JSON.stringify(line.c)===JSON.stringify(pacing.line.c)){
      pacing.t=t;
      pacing.speed=projectTempo(line);
    }
  }
  if(pacing && (pacing.t!==t || pacing.row!==t.Row || ended(t) || stats(t).pause)) stopPacing();
  if(!t || ended(t) || !lineFor(t)) pacedMode=false;
  $('#navigation').className = p ? '' : 'empty';
  if (mic && p?.SyncId !== micProject) return off();
  if (!p) {
    $('#content').innerHTML = '<div class="card intro"><svg class="art" viewBox="0 0 240 175" fill="none"><ellipse cx="118" cy="155" rx="86" ry="9" fill="#eedede"/><g stroke="#90613f" stroke-width="5"><path d="M37 18L185 139M200 12L55 138"/><circle cx="36" cy="17" r="6" fill="#efb47d"/><circle cx="201" cy="12" r="6" fill="#efb47d"/></g><circle cx="114" cy="95" r="61" fill="#b94866"/><g stroke="#ffb5b4" stroke-width="4">' + [0, 1, 2, 3, 4].map(i => '<path d="M' + (63 + i * 10) + ' ' + (64 - i * 6) + ' Q ' + (119 + i * 10) + ' ' + (70 - i * 6) + ' ' + (151 + i * 6) + ' ' + (138 - i * 12) + '"/>').join('') + '<path d="M56 82Q107 91 135 151M56 96Q96 105 117 154M61 112Q83 122 95 150M124 155C168 125 202 175 219 141S174 127 203 154" /></g></svg><h1>Что вяжем?</h1><p>Начни с пустого счётчика или загрузи план вязания.</p>' + btn('new', 'Создать изделие', 'wide wine') + btn('import', 'Открыть план .ryadok', 'wide mint') + conversionButton() + '<small>Если план в ZIP, сначала распакуй архив в приложении «Файлы».</small></div>';
    return;
  }
  let {
    at,
    active,
    now,
    cue,
    pause,
    msg,
    live,
    after
  } = stats(t);
  const canUndo = t.Row || t.ReturnToPrevious;
  let hint = cue ? '<div class="hint">' + esc(cue.Title) + '<h2>' + esc(cue.Amount) + '</h2>' + esc(cue.How) + '</div>' : msg ? '<div class="hint">' + esc(msg) + '</div>' : '';
  const early = events(p).find(([kind]) => kind === 'early');
  if (early && prefs.early) hint += '<div class="ahead">' + esc(early[1]) + '</div>';
  if (now.length && prefs.inc) hint = '<div class="due" role="status"><strong>Сейчас · ряд ' + at + '</strong>' + now.map(c => '<div>' + esc(c.Name) + '</div>').join('') + '</div>' + hint;
  if (!ended(t) && now.length && prefs.inc) {
    const upcoming = t.Cycles.filter(c => done(c, at) < c.Times).map(c => next(c, at));
    if (upcoming.length && prefs.early) hint += '<small>Следующий повтор · ряд ' + Math.min(...upcoming) + '</small>';
  }
  let rows = active.map(c => '<span>' + esc(c.Name) + ' · ' + done(c, t.Row) + ' из ' + c.Times + ' · ' + (now.includes(c) ? 'сейчас' : 'ряд ' + next(c, t.Row)) + '</span>').join('');
  $('#content').innerHTML = '<div class="card"><h1>' + (p.Completed ? '✓ ' : '') + esc(p.Name) + '</h1>' + btn('parts', esc(t.Name) + '  ▾', 'mint') + '<div class="kicker">' + (ended(t) ? 'Завершено' : 'Текущий ряд') + (t.Goal ? ' из ' + t.Goal : '') + '</div>' + btn('edit', at, at > 999 ? 'long' : 'plainNumber').replace('<button', '<button id="count"') + (t.Goal ? '<progress max="' + t.Goal + '" value="' + t.Row + '"></progress>' : '') + '<small>Провязано ' + t.Row + (live ? ' · ' + live + (live !== after ? ' → ' + after : '') + ' п.' : '') + '</small>' + hint + '<div class="actions">' + btn('minus', '−', 'rose') + btn(pause ? 'confirm' : ended(t) ? 'parts' : 'plus', pause ? 'Дальше' : ended(t) ? 'К деталям' : '+', 'wine') + '</div>' + btn('cycles', rows || '+ Добавить повтор', 'strip wide ' + (now.length ? 'warn' : 'mint')) + (t.Note ? btn('plan', 'Инструкция · стр. ' + esc(t.Page), 'plain') : '') + (!t.Goal && t.Note ? btn('finish', t.Finished ? 'Продолжить' : 'Завершить этап', 'wide rose') : '') + '</div>' + '<div class="notices">' + (!ready && (prefs.tone || prefs.say) ? btn('startAudio', 'Включить звук', 'green') : '') + '</div>' + btn('mic', mic ? esc(spoken) + ' · Стоп' : canMic ? 'Включить микрофон' : 'Как включить микрофон', 'wide ' + (mic ? 'wine' : 'green')).replace('<button', '<button id="voice"') + '<small id="screenInfo"></small>';
  const line=!ended(t) && !pause && lineFor(t);
  if(line){
    const actions=$('#content .actions');
    actions.insertAdjacentHTML('beforebegin',chartPanel(line,esc,btn,chartZoom,wholeRow,wholeRow?paceControls(line):"",pacedMode));
    if(pacedMode){
      if(!pacing && !document.hidden && !modal.open) beginPacing(t,line);
      paceStatus();
    }
    if(!wholeRow){
    const fabric=$('#chart86 .fabric'), mark=fabric.querySelector('b');
    fabric.scrollLeft=line.pos===0?(line.back?0:fabric.scrollWidth):mark.offsetLeft+(mark.offsetWidth-fabric.clientWidth)/2;
    $('#chart86 [data-i="-1"]').disabled=line.pos===0;
    $('#chart86 [data-i="1"]').disabled=line.pos===line.runs.length-1;
    }
  }
  $('[data-a=minus]').disabled = !canUndo;
  screenStatus();
}
function form(title, items, fn) {
  popup(title, '<form id="form">' + items.map(([name, v, type = 'text', min = 1, max = 999999], i) => '<label>' + esc(name) + '<input required name="f' + i + '" type="' + type + '" value="' + esc(v) + '" maxlength="40" min="' + min + '" max="' + max + '"></label>').join('') + '<button class="wide wine">Сохранить</button></form>');
  $('#form').onsubmit = e => {
    e.preventDefault();
    try {
      let values = [...new FormData(e.target).values()].map((v, i) => items[i][2] === 'number' ? Number(v) : v.trim());
      if (values.some(x => x === '')) throw Error('Введи название');
      fn(...values);
      close();
      changed();
    } catch (x) {
      problem(x);
    }
  };
}
function selectFile(accept, fn) {
  let i = document.createElement('input');
  i.type = 'file';
  if (accept) i.accept = accept;
  i.onchange = () => {
    if (i.files.length) Promise.resolve(fn(i.files[0])).catch(problem);
  };
  i.click();
}
function add(p) {
  if (!book) book = {
    Projects: [],
    Selected: 0
  };
  book.Selected = book.Projects.push(p) - 1;
}
async function backup() {
  if (!book) return;
  const snapshot = copy(book),
    files = {};
  const keys = attachmentKeys(snapshot);
  for (const key of keys) {
    const blob = await load(key);
    files[key] = await new Promise((ok, no) => {
      const reader = new FileReader();
      reader.onload = () => ok(reader.result);
      reader.onerror = () => no(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({
    book: snapshot,
    files
  })], {
    type: 'application/json'
  }));
  a.download = 'Ryadok-8-' + Date.now() + '.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function restore(raw) {
  const data = JSON.parse(raw),
    b = data.book || data;
  if (!valid(b)) throw Error('Неизвестный формат');
  if (!confirm('Добавить изделия из копии?')) return false;
  const keys = new Map();
  for (const p of b.Projects) {
    for (const key of [p.Asset, ...(p.Pages || [])]) {
      if (!key || keys.has(key)) continue;
      const value = data.files?.[key];
      if (!value) continue;
      const m = /^data:(application\/pdf|image\/(?:png|jpeg));base64,(.+)$/.exec(value);
      if (!m) throw Error('Неизвестное вложение');
      const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
      keys.set(key, await upload(new Blob([bytes], {
        type: m[1]
      })));
    }
    p.Asset = keys.get(p.Asset) || null;
    p.Pages = (p.Pages || []).map(k => keys.get(k)).filter(Boolean);
    if (!p.Asset && !p.Pages.length) for (const t of p.Parts) { t.Grid=null; t.OtherGrids=[]; }
  }
  const start = book?.Projects.length || 0;
  for (const q of b.Projects) add(q);
  book.Selected = start + b.Selected;
  return true;
}
let micSession = 0,
  micProject;
function off() {
  micSession++;
  mic = false;
  micProject = null;
  stop();
  draw();
}
async function toggleMic(train) {
  if (mic) {
    off();
    if (!train) return;
  }
  close();
  mic = true;
  micProject = current(book)[0].SyncId;
  spoken = 'Подключаю…';
  draw();
  const session = ++micSession;
  const blocked = () => session !== micSession || document.hidden || Date.now() < mutedUntil || modal.open && !viewer;
  const status = s => {
    spoken = s;
    if ($('#voice')) $('#voice').textContent = s + ' · Стоп';
  };
  const fail = msg => {
    if (session === micSession) {
      off();
      notify(msg);
    }
  };
  try {
    await listen(train, d => {
      if (blocked()) return;
      const [p, t] = current(book);
      if (!p || micProject !== p.SyncId) return off();
      if (d === 1 && stats(t).pause) return notify('Скажи «дальше» для подтверждения');
      if (d===2 && !stats(t).pause && !ended(t) && lineFor(t))
        return action('chartStep',1).catch(problem);
      if (d === 2 && !stats(t).pause) return notify('Нет перехода для подтверждения');
      action(d === 1 ? 'plus' : d === 2 ? 'confirm' : 'minus').catch(problem);
    }, status, blocked, fail);
  } catch (e) {
    fail(e.name === 'NotAllowedError' ? 'Разреши микрофон для этого сайта в Safari и нажми «Включить» ещё раз.' : 'Микрофон недоступен. Проверь разрешения и повтори.');
  }
}
const prefs = {
  inc: true,
  tech: true,
  early: true,
  tone: true,
  say: true,
  awake: true,
  ...readLocal('prefs8', {})
};
const trusted = window.isSecureContext,
  canMic = trusted && !!navigator.mediaDevices?.getUserMedia;
let context,
  lock,
  asking = false,
  ready = false,
  mutedUntil = 0,
  utterance = null;
function savePrefs() {
  writeLocal('prefs8', prefs);
  if(localStorage.getItem('vault84')) queueVault();
}
function unlock() {
  if (!ready) {
    ready = true;
    draw();
  }
  try {
    if (!context || context.state === 'closed') context = new (window.AudioContext || window.webkitAudioContext)();
    if (context.state !== 'running') context.resume().catch(() => {});
    let node = context.createBufferSource();
    node.buffer = context.createBuffer(1, 1, context.sampleRate);
    node.connect(context.destination);
    node.start();
  } catch {}
}
function sound(text,quiet=false) {
  if (!ready || document.hidden) return;
  if (!quiet && prefs.tone && context) {
    try {
      if (context.state !== 'running') context.resume().catch(() => {});
      const osc = context.createOscillator(),
        gain = context.createGain(),
        now = context.currentTime;
      osc.frequency.value = 780;
      gain.gain.setValueAtTime(.001, now);
      gain.gain.exponentialRampToValueAtTime(.18, now + .015);
      gain.gain.exponentialRampToValueAtTime(.001, now + .21);
      osc.connect(gain);
      gain.connect(context.destination);
      osc.start(now);
      osc.stop(now + .23);
      mutedUntil = Date.now() + 650;
    } catch {}
  }
  if (!prefs.say || !window.speechSynthesis) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const voice = synth.getVoices().find(v => v.localService && /^ru/i.test(v.lang));
  const u = new SpeechSynthesisUtterance(text.replace(/нажми «Дальше»/g, 'подтверди переход').replace(/изн\./g, 'изнаночных').replace(/лиц\./g, 'лицевых').replace(/ИС ·/g, 'изнаночная сторона,').replace(/ЛС ·/g, 'лицевая сторона,').replace(/·/g, ', ').replace(/(\d+) п\./g, '$1 петель').replace(/\bИС\b/g, 'изнаночная сторона'));
  u.lang = 'ru-RU';
  if (voice) u.voice = voice;
  u.rate = .95;
  utterance = u;
  mutedUntil = Date.now() + Math.max(3000, text.length * 95);
  u.onend = u.onerror = e => {
    if (utterance !== u) return;
    mutedUntil = Date.now() + 450;
    utterance = null;
    if (e.type === 'error' && e.error !== 'canceled' && e.error !== 'interrupted') notify('Озвучка недоступна. Проверь русский голос и громкость на телефоне.');
  };
  synth.speak(u);
}
function messageFor(p, moved = false) {
  const t=p.Parts[p.Selected],line=!ended(t) && !stats(t).pause && lineFor(t);
  const text=events(p, moved).filter(([k]) => prefs[k]).map(x => x[1].replace(/\.+$/, '')).join('. ');
  return line && !pacedMode?[text,chartSpeech(line)].filter(Boolean).join('. '):text;
}
function alertRow(p, moved = false) {
  const text = messageFor(p, moved);
  if (!text) return;
  if(pacedMode && pacing) return notify(text);
  const active=p.Parts[p.Selected];
  if (!ended(active) && !stats(active).pause && text===chartSpeech(lineFor(active))) return sound(text);
  if (viewer && $('#problem')) $('#problem').textContent = text;else {
    notify(text);
    rowToast = true;
  }
  sound(text);
}
let retryWake,
  leaving = false;
function screenStatus() {
  const active = lock && !lock.released;
  const label = !trusted ? 'Для активного экрана нужен HTTPS' : !navigator.wakeLock ? 'Удержание экрана недоступно' : !prefs.awake ? 'Автоблокировка включена' : active ? 'Экран останется включённым' : asking ? 'Удерживаю экран…' : 'Экран может погаснуть';
  if ($('#screenInfo')) $('#screenInfo').textContent = label;
  if ($('#awakeState')) $('#awakeState').textContent = label + (trusted && !active && prefs.awake ? ' · Открой настройки энергосбережения.' : '');
}
const wantsScreen = () => prefs.awake && !document.hidden && !leaving && !!navigator.wakeLock;
function retryScreen() {
  clearTimeout(retryWake);
  if (wantsScreen() && !asking && (!lock || lock.released)) retryWake = setTimeout(wake, 5000);
}
async function wake() {
  clearTimeout(retryWake);
  if (!wantsScreen()) {
    const old = lock;
    lock = null;
    screenStatus();
    if (old) await old.release().catch(() => {});
    return;
  }
  if (asking || lock && !lock.released) return screenStatus();
  asking = true;
  screenStatus();
  try {
    const w = await navigator.wakeLock.request('screen');
    if (!wantsScreen()) await w.release();else {
      lock = w;
      w.addEventListener('release', () => {
        if (lock === w) {
          lock = null;
          screenStatus();
          retryScreen();
        }
      });
    }
  } catch {} finally {
    asking = false;
    screenStatus();
    retryScreen();
  }
}
window.addEventListener('pagehide', () => {
  leaving = true;
  if (mic) off();
  wake();
});
window.addEventListener('pageshow', () => {
  leaving = false;
  wake();
});
window.addEventListener('focus', wake);
document.addEventListener('pointerdown', () => {
  if (!lock || lock.released) wake();
});
function panel() {
  const option = (k, label, available = true) => '<label class="opt">' + label + '<input type="checkbox" data-pref="' + k + '" ' + (prefs[k] && available ? 'checked ' : '') + (available ? '' : 'disabled') + '></label>';
  popup('Голос, звук и экран', '<p class="sub">Сигналы работают при открытой странице. После открытия нажми «Проверить звук».</p>' + option('tone', 'Звуковой сигнал') + option('say', 'Озвучивать по-русски', !!window.speechSynthesis) + btn('test', 'Проверить звук', 'wide wine') + '<h3>О чём предупредить</h3>' + option('inc', 'Прибавки и повторы') + option('tech', 'Смена этапа или техники') + option('early', 'Предупреждать за ряд до смены') + '<h3>Микрофон Рядка</h3>' + (canMic ? '<p>«Мяу» или «плюс» — ряд готов. «Минус» — назад. «Дальше» — подтвердить переход. При первом запуске повтори каждую фразу трижды с паузами.</p><p>Звук обрабатывается на телефоне. Сохраняются только числовые образцы для сравнения. При сворачивании микрофон выключается.</p>' + btn('mic', mic ? 'Отключить микрофон' : 'Включить микрофон', 'wide green') + btn('trainDirections', 'Записать «плюс» и «минус»', 'wide mint') + btn('train', 'Записать команды заново', 'wide mint') + btn('forgetVoice', 'Сбросить обучение', 'wide plain') : '<p>Для микрофона открой приложение по защищённому адресу HTTPS и разреши доступ к микрофону.</p>') + option('awake', 'Не гасить экран', !!navigator.wakeLock) + '<small id="awakeState"></small>' + btn('close', 'Готово', 'wide green'));
  screenStatus();
}
document.addEventListener('change', e => {
  const k = e.target.dataset.pref;
  if (!k) return;
  const previous = prefs[k];
  prefs[k] = e.target.checked;
  try {
    savePrefs();
  } catch (error) {
    e.target.checked = prefs[k] = previous;
    return problem(error);
  }
  if (k === 'say' && !prefs.say) {stopPacing();pacedMode=false;window.speechSynthesis?.cancel();}
  draw();
  if (k === 'awake') wake();
});
function voiceActions(a) {
  if (a === 'audio') {
    panel();
    return true;
  }
  if (a === 'forgetVoice') {
    off();
    localStorage.removeItem('sounds8');
    localStorage.removeItem('soundsShort');
    $('#problem').textContent = 'Образцы удалены';
    return true;
  }
  if (a === 'test') {
    unlock();
    wake();
    sound('Проверка звука. Следующий ряд с прибавками.');
    $('#problem').textContent = prefs.tone || prefs.say ? 'Если тихо, проверь громкость мультимедиа и беззвучный режим.' : 'Выключены оба вида сигнала.';
    return true;
  }
  if (a === 'startAudio') {
    unlock();
    wake();
    let [p] = current(book);
    sound(p && messageFor(p) || 'Подсказки включены');
    return true;
  }
  return false;
}
function attach(p) {
  selectFile('application/pdf,image/jpeg,image/png', async f => {
    if (f.size > 24000000) throw Error('Максимальный размер — 24 МБ');
    if ((p.Asset || p.Pages?.length) && !confirm('Заменить документ и снять разметку схем?')) return;
    const replaced = attachmentKeys({
      Projects: [p]
    });
    const k = await upload(f);
    if (!book?.Projects.includes(p)) throw Error('Изделие изменилось. Выбери файл ещё раз.');
    p.Asset = k;
    p.Kind = f.type === 'application/pdf' ? 'pdf' : 'image';
    p.Pages = [];
    p.LastPage = 1;
    for (let t of p.Parts) { t.Grid = null; t.OtherGrids = []; }
    changed();
    try {
      await removeUnused(replaced, () => book);
    } catch {
      notify('Не удалось удалить старые вложения.');
    }
    await showDoc();
  });
}
let documentRequest = 0;
async function showDoc(index) {
  const [p, t] = current(book);
  if (!p) return action('list');
  if (!p.Asset && !p.Pages?.length) return popup('PDF и схемы', '<p>Прикрепи PDF или фотографию. На странице можно выделить несколько схем.</p>' + btn('attach', 'Выбрать файл', 'wide wine'));
  const request = ++documentRequest;
  const pages = p.Pages?.length ? p.Pages : [p.Asset];
  const pdf = p.Kind === 'pdf' && !p.Pages?.length;
  let num = Math.max(1, index || t.Grid?.Page || p.LastPage || 1);
  if (!pdf) num = Math.min(num, pages.length);
  const key = pages[pdf ? 0 : num - 1];
  const blob = await load(key);
  let pageCanvas, total = pages.length, failed = false;
  if (pdf) {
    let task;
    try {
      const library = await import('./pdf.min.mjs');
      library.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs';
      task = library.getDocument({data: await blob.arrayBuffer(), isEvalSupported:false, useWasm:false});
      const doc = await task.promise;
      total = doc.numPages;
      num = Math.min(num, total);
      const page = await doc.getPage(num);
      const size = page.getViewport({scale:1});
      const viewport = page.getViewport({scale: Math.min(2100 / size.width, 3200 / size.height)});
      pageCanvas = document.createElement('canvas');
      pageCanvas.width = viewport.width;
      pageCanvas.height = viewport.height;
      await page.render({canvasContext:pageCanvas.getContext('2d'),viewport}).promise;
    } catch { failed = true; }
    finally { if (task) await task.destroy().catch(()=>{}); }
  }
  if (request !== documentRequest || current(book)[1] !== t) return;
  if (p.LastPage !== num) { p.LastPage = num; changed(); }
  if (gridURL) URL.revokeObjectURL(gridURL);
  gridURL = URL.createObjectURL(new Blob([blob], {type: pdf ? 'application/pdf' : blob.type === 'image/png' ? 'image/png' : 'image/jpeg'}));
  const positionKey = 'view84.' + key + '.' + num;
  let pos = {};
  try { pos = JSON.parse(localStorage.getItem(positionKey)) || {}; } catch {}
  viewer = { num, pages, total, positionKey, scale: Math.max(1, Math.min(5, Number(pos.scale)||1)) };
  const pageLink = pdf ? '<a class="pick wide" target="_blank" rel="noopener" href="' + gridURL + '">Открыть PDF целиком</a>' : '';
  const tools = '<div class="line">' + (total > 1 ? btn('prev','‹') : '') + btn('zoomout','−') + btn('zoomin','＋') +
    btn('mark', t.Grid ? 'Ещё схема' : 'Разметить', 'mint') + (total > 1 ? btn('nextpage','›') : '') + '</div>';
  const surface = '<div class="scroll"><div id="canvas">' + (pdf ? '' : '<img alt="Схема" src="' + gridURL + '">') +
    '<span class="rapport" hidden></span><i hidden></i></div></div>';
  const list = (t.OtherGrids || []).map((g,i)=>btn('switchGrid','Стр. '+g.Page+' · с ряда '+g.First+' · '+g.Rows+' р.', 'wide mint',i)).join('');
  const options = '<details><summary>Схемы и подсветка</summary>' + list +
    '<label>Затемнение<input type="range" min="0" max="85" id="shade"></label>' +
    '<label><input id="followRow" type="checkbox"> Следовать за рядом</label>' +
    (t.Grid ? btn('unmark', 'Убрать выбранную схему', 'wide plain') : '') + '</details>';
  popup((pdf ? 'Страница ' : 'Схема ') + num + ' / ' + total,
    (failed ? '<p>Не удалось отобразить страницу. Открой оригинал PDF.</p>' : tools + surface + (t.Grid && t.Grid.Page === num ? '<section id="jac" hidden></section>' + btn('jacSetup','Жаккард','wide mint') : '')) +
    '<div class="line">' + btn('minus','−','rose') + '<b id="readrow"></b>' + btn('plus','+','wine') + '</div>' +
    (failed ? '' : options) + pageLink + btn('attach','Заменить файл','wide plain'));
  if (!failed) {
    if (pageCanvas) $('#canvas').prepend(pageCanvas);
    $('#shade').value = p.Shade ?? 45;
    $('#followRow').checked = p.FollowRow !== false;
    $('#shade').oninput = e => { p.Shade = Number(e.target.value); paintGrid(book,viewer,body); };
    $('#shade').onchange = changed;
    $('#followRow').onchange = e => { p.FollowRow = e.target.checked; changed(); paintGrid(book,viewer,body); };
    const scroll = $('.scroll'), view = viewer;
    view.remember = () => {
      try { localStorage.setItem(positionKey, JSON.stringify({scale:view.scale,x:scroll.scrollLeft,y:scroll.scrollTop})); } catch {}
    };
    const restorePosition = () => {
      if (viewer !== view) return;
      scroll.scrollTo(pos.x || 0,pos.y || 0);
      scroll.onscroll = view.remember;
      paintGrid(book,view,body);
    };
    const image = $('#canvas img');
    if (image && !image.complete) image.onload = restorePosition;
    else requestAnimationFrame(restorePosition);
  }
  paintGrid(book, viewer, body);
}
function conversionButton() {
  return btn('convert', 'План из PDF через ChatGPT', 'wide plain');
}
async function action(a, i, projectId) {
  if (a === 'convert') return conversion(popup, plan => {
    add(plan);
    changed();
    close();
  });
  if (a==='vault') return vaultPanel();
  if (a==='vaultOff') {
    if (vaultBusy) throw Error('Дождись завершения обмена');
    forgetVault();
    startSync();
    return syncPanel();
  }
  if (a==='sendFile' || a==='getFile') return vaultFile(a==='sendFile');
  if (a==='daily') {
    const days=[];
    const day=Math.floor(Date.now()/86400000);
    for(let d=day;d>day-7;d--) {
      const item=await load('daily-'+d%7).catch(()=>null);
      if(item?.day===d) days.push(btn('recoverDay',new Date(d*86400000).toLocaleDateString('ru-RU',{timeZone:'UTC'}),'wide mint',d));
    }
    return popup('Автокопии', '<p>Планы и ряды до первого изменения за день (UTC), без вложений. Восстановленные изделия добавятся к текущим.</p>'+(days.join('')||'Пока нет копий'));
  }
  if(a==='recoverDay') {
    const item=await load('daily-'+i%7);
    if(item.day===i && await restore(JSON.stringify(item))) { changed(); close(); }
    return;
  }
  if (a === 'scanQR') return scanQR();
  if (a === 'sync81') {
    if (mic) off();
    return syncPanel();
  }
  if (a === 'connect81') {
    startSync(true);
    return syncPanel();
  }
  if (a === 'unlink81') {
    if (!confirm('Сохранить ряды на телефоне и отключить обмен? Для отзыва кода нажми «Отвязать» на ПК.')) return;
    sync81.stop();
    forgetVault();
    localStorage.removeItem('pair81');
    state.base = null;
    persist();
    syncStatus = '';
    badge();
    return syncPanel();
  }
  if (a === 'pc81' || a === 'phone81') {
    if (confirm(choice81?.plan ? 'Заменить местный план этого изделия планом с ПК? Изменения плана на телефоне будут потеряны. Ряды сверим отдельно.' : 'Заменить прогресс этого изделия на обоих устройствах выбранным вариантом?')) {
      await sync81.choose(choice81, a === 'phone81');
      syncPanel();
    }
    return;
  }
  if (a === 'install') return installHome();
  if (voiceActions(a)) return;
  if (['plus', 'minus', 'confirm', 'finish', 'mic', 'train', 'trainDirections'].includes(a)) {
    if (!ready || context?.state !== 'running') unlock();
    wake();
  }
  const [p, t] = current(book);
  if(a==='paceOn'){
    if(!prefs.say || !window.speechSynthesis) return notify('Проверь озвучку в настройках голоса.');
    unlock();
    pacedMode=true;
    return draw();
  }
  if(a==='paceOff'){
    stopPacing();
    pacedMode=false;
    return draw();
  }
  if(a==='pacePause') return pacing?pausePacing():draw();
  if(a==='paceSpeed' && pacing){
    const p=pacing;
    p.speed.updated=Math.max(Date.now(),(p.speed.updated||0)+1);
    p.speed.samples=[];
    p.speed.seconds=Math.min(30,Math.max(.5,Math.round((p.speed.seconds+i*.5)*10)/10));
    const r=p.line.runs[p.index];
    const ms=(r.end-r.start)*1000*p.speed.seconds;
    p.due=(p.paused||performance.now())+ms;
    clearTimeout(p.timer);
    if(!p.paused && p.index+1<p.line.runs.length) p.timer=setTimeout(nextPhrase,ms);
    return changed();
  }
  if(a==='chartStep' && pacing) {
    if(!pacing.paused) speakRun(pacing.index+1);
    return;
  }
  if (a==='zoomChart') {
    chartZoom=Math.min(48,Math.max(8,chartZoom+i));
    return draw();
  }
  if(a==='chartMode' || a==='chartStep' && wholeRow){
    stopPacing(); pacedMode=false;
    wholeRow=!wholeRow;
    window.speechSynthesis?.cancel();
    return draw();
  }
  if(a==='chartStep' || a==='chartSay'){
    const line=!ended(t) && !stats(t).pause && lineFor(t);
    if(!line) return;
    unlock();
    if(a==='chartStep'){
      if(!line.runs[line.pos+i]) return notify('Последняя группа. Для следующего ряда скажи «плюс».');
      t.ChartGroup=line.pos+i;
      t.ChartRow=t.Row+1;
      changed();
    }
    if(!prefs.say){
      if(a==='chartSay') notify('Включи озвучку в настройках голоса');
      return;
    }
    if(!window.speechSynthesis && a==='chartSay') return notify('На устройстве нет синтеза речи');
    return sound(chartSpeech(lineFor(t)));
  }
  if (a === 'close') return close();
  if (a === 'finishProject' || a === 'resumeProject') {
    const item = book?.Projects[i], finish = a === 'finishProject';
    if (!item || item.SyncId !== projectId || !!item.Completed === finish) return action('list');
    if (finish && !confirm('Завершить «' + item.Name + '»? Все ряды и детали сохранятся.')) return;
    item.Completed = finish;
    item.CompletionChangedAt = Math.max(Date.now(), (item.CompletionChangedAt || 0) + 1);
    changed();
    return action('list');
  }
  if (a === 'list' || a === 'archive') {
    if (mic) off();
    return popup('Изделия', '<span hidden id="projectList" data-tab="' + a + '"></span>' + projectList(book, a === 'archive') +
      btn('new', '+ Новое изделие', 'wide wine') + btn('import', 'Открыть план или копию', 'wide mint') + conversionButton());
  }
  if (a === 'terms') return popup('Сокращения', '<p>ЛС · лицевая сторона<br>ИС · изнаночная сторона<br>лиц. · лицевая петля<br>изн. · изнаночная петля<br>п. · петля<br>р. · ряд<br>ДП · двойная петля в укороченном ряду<br>лпз · провязать лицевой за переднюю и заднюю стенки одной петли<br>П1Л / П1П · прибавка с наклоном влево / вправо</p>' + btn('doc', 'Открыть описание', 'wide mint'));
  if (a === 'new') return form('Новое изделие', [['Название', ''], ['Первая деталь', 'Корпус']], (name, d) => add(project(name, d)));
  if (a === 'pick') {
    if (!book?.Projects[i] || book.Projects[i].SyncId !== projectId) return action('list');
    book.Selected = i;
    close();
    return changed(true);
  }
  if (a === 'parts') return popup('Детали', '<span hidden id="partList"></span>'+ p.Parts.map((u, j) => btn('go', esc(u.Name) + '<small>' + (ended(u) ? 'Завершено' : 'Ряд ' + row(u) + (u.Goal ? ' из ' + u.Goal : '')) + '</small>', 'wide entry ' + (u === t ? 'active' : ''), j)).join('') + btn('newpart', '+ Деталь', 'wide wine') + btn('rename', 'Изменить названия', 'wide plain'));
  if (a === 'newpart') return form('Новая деталь', [['Название', '']], name => p.Selected = p.Parts.push(part(name)) - 1);
  if (a === 'rename') return form('Названия', [['Изделие', p.Name], ['Деталь', t.Name]], (x, y) => {
    p.Name = x;
    t.Name = y;
  });
  if (a === 'go') {
    p.Selected = i;
    close();
    changed();
    if (stats(p.Parts[i]).pause) alertRow(p, true);
    return;
  }
  if (a === 'edit') return form('Указать ряд', [['Какой ряд сейчас вяжешь?', Math.max(1, row(t)), 'number', 1, t.Goal || 999999]], v => {
    const prevRow=t.Row;
    t.Row = v - 1;
    if(t.Charts?.length && prevRow!==t.Row) t.ChartGroup=t.ChartRow=0;
    trackRow(p,p.Selected,prevRow,false);
    t.Accepted = 0;
    t.Finished = false;
    adjust(p);
  });
  if (['minus', 'plus', 'confirm'].includes(a)) {
    const prevPart=p.Selected, prevRow=t.Row;
    if (!step(p, {
      minus: -1,
      plus: 1,
      confirm: 2
    }[a])) return;
    stopPacing(a==='plus');
    trackRow(p,prevPart,prevRow,a==='plus');
    window.speechSynthesis?.cancel();
    changed();
    if (p.Parts[p.Selected] !== t) {
      close();
      if (a === 'plus') alertRow(p, true);
      return;
    }
    if (viewer) {
      paintGrid(book, viewer, body);
      if ($('#problem')) $('#problem').textContent = '';
    }
    if (viewer && !ended(t) && lineFor(t) && !lineFor(t,prevRow+1)) close();
    if (a === 'plus' || (!ended(t) && lineFor(t))) alertRow(p);
    return;
  }
  if (a === 'cycles') return popup('Повторы', t.Cycles.map((c, j) => '<p class="card">' + esc(c.Name) + ' · ' + done(c, t.Row) + ' из ' + c.Times + '<small>С ряда ' + c.First + ' · шаг ' + c.Every + '</small>' + (c.Locked ? '' : btn('cancelRepeat', 'Убрать', 'plain', j)) + '</p>').join('') + btn('repeat', '+ Добавить повтор', 'wide wine'));
  if (a === 'cancelRepeat') {
    t.Cycles.splice(i, 1);
    changed();
    return action('cycles');
  }
  if (a === 'repeat') {
    form('Новый повтор', [['Действие', 'Прибавка'], ['Через сколько рядов', 4, 'number'], ['Сколько раз', 10, 'number', 1, 9999], ['Первый ряд', t.Row + 4, 'number', t.Row + 1]], (Name, Every, Times, First) => {
      if (First + (Times - 1) * Every > (t.Goal || 999999)) throw Error('Не помещается в этап');
      t.Cycles.push({
        Name,
        Every,
        Times,
        First,
        Delta: 0,
        Locked: false
      });
    });
    $('#form [name=f1]').oninput = e => $('#form [name=f3]').value = t.Row + Number(e.target.value);
    return;
  }
  if (a === 'plan') return popup(t.Name, '<pre>' + esc(t.Note) + '</pre>' + btn('terms', 'Сокращения', 'wide plain') + btn('parts', 'Все этапы', 'wide mint') + btn('doc', 'Открыть описание', 'wide'));
  if (a === 'finish' || a === 'branch') {
    const target = finishChoice(p);
    if (target >= 0 && a === 'finish') return popup('Выбери следующий этап', btn('branch', esc(p.Parts[p.Selected + 1].Name), 'wide wine', 0) + btn('branch', esc(p.Parts[target].Name), 'wide', 1));
    finish(p, a === 'branch' && i === 1);
    if (a === 'branch') close();
    changed();
    if (t !== p.Parts[p.Selected]) alertRow(p, true);
    return;
  }
  // Android may disable unknown extensions when any MIME filters are present.
  if (a === 'import') return selectFile(null, async f => {
    const head = await f.slice(0, 512).text();
    if (head.startsWith('PK\x03\x04')) throw Error('Распакуй ZIP в приложении «Файлы» и выбери один файл .ryadok нужного размера.');
    if (head.startsWith('%PDF-')) throw Error('Добавь PDF через «PDF и схемы». Здесь нужен план .ryadok или копия JSON.');
    if (head.trimStart() && !/^[<{]/.test(head.trimStart())) throw Error('Выбери план .ryadok или резервную копию JSON.');
    let raw = await f.text();
    if (raw.trimStart().startsWith('{')) {
      if (!(await restore(raw))) return;
    } else {
      let q = parsePlan(raw);
      if (!confirm(q.Name + ' · всего этапов — ' + q.Parts.length + '. Добавить в изделия?')) return;
      add(q);
    }
    close();
    changed();
  });
  if (a === 'mic' || a === 'train' || a === 'trainDirections') {
    if (!canMic) return panel();
    mutedUntil = 0;
    window.speechSynthesis?.cancel();
    if (!t) throw Error('Сначала выбери изделие');
    await toggleMic(a === 'trainDirections' ? 'directions' : a === 'train');
    wake();
    return;
  }
  if (a === 'more') {
    const install = !installed && !standalone() ? btn('install', 'Добавить на главный экран', 'wide plain') : '';
    return popup('Настройки',
      btn('sync81', 'Синхронизация с ПК', 'wide mint') +
      btn('audio', 'Голос, звук и экран', 'wide mint') +
      install + '<h3>Резервные копии</h3>' +
      (book ? btn('download', 'Сохранить копию с файлами', 'wide wine') : '') +
      btn('daily','Автокопии за неделю','wide plain') +
      btn('import', 'Восстановить из копии', 'wide mint') +
      '<small>Изделия из копии добавятся к текущим. Перед удалением приложения сохрани копию на устройстве.</small>' +
      '<p class="sub">Рядок 8.6.17 · ' + (offline ? 'Рядок доступен без интернета.' : 'Для работы без интернета дождись отметки «Готово офлайн».') + '</p>');
  }
  if (a === 'download') return backup();
  if (a === 'doc') return showDoc();
  if (a === 'attach') return attach(p);
  if (a === 'switchGrid') {
    const [selected] = t.OtherGrids.splice(i,1);
    if (t.Grid) t.OtherGrids.push(t.Grid);
    t.Grid = selected;
    changed();
    return showDoc(selected.Page);
  }
  if (a === 'unmark') {
    if (!confirm('Убрать разметку выбранной схемы?')) return;
    t.Grid = t.OtherGrids?.shift() || null;
    changed();
    return showDoc(t.Grid?.Page || viewer.num);
  }
  if (a === 'jacSetup') {
    const g = t.Grid, page = viewer.num;
    form('Жаккард', [['Клеток в ширину (0 — выключить)', g.Columns || 0, 'number', 0, 1000]], Columns => {
      Object.assign(g, {Columns, DoubleKnit: $('#paired').checked, Stitch: 0, StitchRow: t.Row});
      setTimeout(() => showDoc(page).catch(problem), 50);
    });
    $('#form button').insertAdjacentHTML('beforebegin','<label><input id="paired" type="checkbox"> Двусторонний · два цвета</label><p>В этом режиме одна клетка — пара петель. Схема с лицевой стороны, первый ряд лицевой. Цвета определяются по центрам клеток. Сверь со схемой.</p>');
    $('#paired').checked = !!g.DoubleKnit;
    return;
  }
  if (a === 'jacMove') {
    t.Grid.StitchRow = t.Row;
    t.Grid.Stitch = Number(i);
    changed();
    return paintGrid(book,viewer,body);
  }
  if (a === 'mark') return mark(t, viewer, form, showDoc, problem);
  if (a === 'nextpage' || a === 'prev') return showDoc(viewer.num + (a === 'prev' ? -1 : 1));
  if (a === 'zoomin' || a === 'zoomout') {
    viewer.scale = Math.min(5, Math.max(1, viewer.scale + (a === 'zoomin' ? .5 : -.5)));
    viewer.remember?.();
    return paintGrid(book, viewer, body);
  }
}

$('#sync').dataset.a = 'sync81';
document.addEventListener('click', e => {
  let b = e.target.closest('[data-a]');
  if (!b) return;
  e.preventDefault();
  action(b.dataset.a, Number(b.dataset.i), b.dataset.project).catch(e => {
    if (e.name !== 'AbortError') problem(e);
  });
});
window.addEventListener('storage', e => {
  if (e.key !== 'ryadok8' || !e.newValue) return;
  try {
    state = readUpdate(e.key, e.newValue);
    book = copy(state.book);
    close();
    draw();
  } catch (error) {
    problem(error);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && pacing && !pacing.paused) pausePacing();
  if (document.hidden && mic) off();
  wake();
});
import { progress, channel } from './sync.js';
let syncStatus = '',
  choice81;
const sync81 = progress({
  read: () => state,
  status: value => {
    if (value==='Синхронно') recordExchange();
    syncStatus = value;
    badge();
    if ($('#connection81')) {
      $('#connection81').textContent = value || 'Не подключено';
      if (choice81 !== sync81.issue()) syncPanel();
    }
  },
  commit: (next, base, changedRows) => {
    if (changedRows && modal.open && !listsOpen() && !viewer && !$('#connection81') && !body.querySelector?.('[data-a=sync81]')) throw Error("Редактирование");
    const previous = state,
      old = book;
    state = {
      ...state,
      book: copy(next),
      base
    };
    try {
      persist();
    } catch (e) {
      state = previous;
      throw e;
    }
    if (!changedRows) return;
    book = next;
    refreshList();
    const [p, t] = current(book),
      [q, u] = current(old);
    if (!q) {
      draw();
      notify('Изделия получены с ПК');
      return;
    }
    if (viewer && p.Selected !== q.Selected) close();
    draw();
    if (viewer) paintGrid(book, viewer, body);
    const nextLine=!ended(t) && lineFor(t);
    if(viewer && nextLine && !lineFor(u)) close();
    if (p.Selected !== q.Selected || t.Row !== u.Row) alertRow(p, p.Selected !== q.Selected);
    else if(!pacedMode && !wholeRow && nextLine && nextLine.pos!==lineFor(u)?.pos && !stats(t).pause && prefs.say) sound(nextLine.speech);
  }
});
const {
  stopScan,
  scanQR
} = createScanner({
  popup,
  syncPanel,
  problem,
  stopMic() {
    if (mic) off();
  }
});
function syncPanel() {
  const enabled = localStorage.getItem('pair81');
  choice81 = sync81.issue();
  let html = '<div class="ahead" id="connection81">' + esc(syncStatus || 'Не подключено') + '</div>';
  if (enabled && (choice81?.plan || choice81?.blocked)) {
    const c = choice81;
    html += '<h3>' + esc(c.name) + '</h3>';
    if (c.cueChanged) html += '<p>Уже подтверждённая подсказка изменилась. При сохранении прогресса телефона подтверждение останется в силе. Проверь инструкцию на ПК перед заменой.</p>';
    if (c.blocked) html += '<p>' + esc(c.blocked) + '. Обмен для этого изделия приостановлен. Проверь названия, порядок этапов и цели на обоих устройствах.</p>';else html += '<p>Планы различаются. Пока ты не примешь план с ПК, местный план сохранится, а обмен рядами этого изделия будет приостановлен.</p>' + btn('pc81', 'Принять план с ПК', 'wide rose');
    html += btn('download', 'Сохранить копию телефона', 'wide plain');
  } else if (enabled && choice81) {
    const c = choice81;
    const label = s => esc(c.parts[s.part]) + ' · провязано ' + s.rows[s.part][0] + (s.rows[s.part][1] ? ' · переход подтверждён' : '') + (s.rows[s.part][2] & 1 ? ' · завершено' : '');
    const diff = c.phone.rows.map((v, i) => JSON.stringify(v) === JSON.stringify(c.pc.rows[i]) ? '' : '<p>' + esc(c.parts[i]) + ' · ' + v[0] + ' / ' + c.pc.rows[i][0] + '</p>').join('');
    if (diff) html += '<small>Провязано · телефон / ПК</small>' + diff;
    html += '<h3>' + esc(c.name) + '</h3><p>Прогресс различается. Какой вариант оставить для всего изделия?</p>' + btn('phone81', 'Телефон<br>' + label(c.phone), 'wide mint') + btn('pc81', 'Компьютер<br>' + label(c.pc), 'wide rose') + btn('download', 'Сохранить копию телефона', 'wide plain');
  }
  html += '<p>Открой Рядок 8.6.5 на ПК. Новые изделия и изменения планов приходят с ПК. Ряды, группы жаккарда и темп каждого изделия передаются в обе стороны. Если план изменён на телефоне, сохрани копию перед заменой. Файлы и разметка останутся на устройстве. Если ПК выключен, прогресс останется здесь до следующей встречи устройств.</p>';
  if (!enabled) html += '<p>На ПК нажми «Синхронизация с телефоном» → «Включить». Наведи камеру на QR-код в окне Рядка.</p>' + btn('scanQR', 'Сканировать QR-код', 'wide mint') + '<form id="pairform"><label>Личный код<input name="key" autocomplete="off" autocapitalize="off" spellcheck="false" required placeholder="22 символа"></label><button class="wide wine">Подключить</button></form>';else html += btn('connect81', 'Сверить сейчас', 'wide mint') + btn('unlink81', 'Отключить на телефоне', 'wide plain');
  const last=localStorage.getItem('lastExchange');
  html+='<small id="lastSync">Последний обмен · '+esc(last||'ещё не было')+'</small>';
  if(enabled) html+=btn('vault','Облако WebDAV','wide mint');
  if(localStorage.getItem('vault84')) return popup('Синхронизация',
    '<div class="ahead" id="connection81">'+esc(syncStatus||'WebDAV')+'</div>'+
    '<small id="lastSync">Последний обмен · '+esc(last||'ещё не было')+'</small>'+
    '<p id="lastRow">'+esc(syncRows())+'</p>'+
    btn('connect81','Сверить сейчас','wide mint')+btn('vault','Облако WebDAV','wide mint')+btn('unlink81','Отключить на телефоне','wide plain')+'<small>«В облаке» означает, что телефон сверился с сервером. Если ряд старый, проверь отправку с ПК. При конфликте нажми «Сверить сейчас».</small>');
  if(enabled)html+='<p id="lastRow">'+esc(syncRows())+'</p>';
  popup('Синхронизация с ПК', html + '<small>Через публичные тестовые серверы EMQX и shiftr.io передаются зашифрованные планы, названия, заметки и прогресс. Сервисы видят IP и время обмена. PDF, фотографии и звук остаются на устройстве. Код даёт доступ к изменению рядов, храни его в тайне.</small>');
  if (!enabled) $('#pairform').onsubmit = async e => {
    e.preventDefault();
    const key = e.target.elements.key.value.trim();
    try {
      await channel(key);
      localStorage.setItem('pair81', key);
      state.base = {};
      persist();
      startSync();
      syncPanel();
    } catch (err) {
      problem(err);
    }
  };
}
import {settings, exchange, mergeVault, stateClient} from './vault.js';
import {encode,decode as decodeBytes} from './transport.js';
function listsOpen(){
  return modal.open && ($('#projectList') || $('#partList'));
}
function refreshList(){
  if(!listsOpen())return;
  const offset=body.scrollTop;
  action($('#projectList')?.dataset.tab || 'parts').catch(problem);
  body.scrollTop=offset;
}
let vaultRead,vaultDeferred=false;
let vaultBusy=false, vaultTimer, vaultClient, vaultWatch, applyingCloud=false, pendingManual=false;
function queueVault(delay=300,manual=false) {
  if(applyingCloud || !vaultClient) return;
  pendingManual ||= manual;
  vaultWatch?.abort();
  vaultWatch=null;
  clearTimeout(vaultTimer);
  vaultTimer=setTimeout(runVault,delay);
}
function stopVault() {
  clearTimeout(vaultTimer);
  vaultWatch?.abort();
  vaultRead?.abort();
  vaultTimer=vaultWatch=null;
  vaultClient=null;
  pendingManual=false;
}
async function runVault() {
  const client=vaultClient;
  if(!client || document.hidden || navigator.onLine===false) return;
  if(vaultBusy) return queueVault(400);
  const manual=pendingManual;
  pendingManual=false;
  vaultTimer=null;
  const synced=await vaultTick(client,manual);
  if(vaultTimer!=null) return;
  if(client!==vaultClient || document.hidden) return;
  if(!synced) return queueVault(pendingManual?100:15000);
  if(pendingManual || state.seq!==synced.seq) return queueVault(100);
  const watch=vaultWatch=new AbortController();
  const timeout=setTimeout(()=>{if(vaultWatch===watch) queueVault(100);},65000);
  try {
    await client.watch(watch.signal);
    if(!watch.signal.aborted && client===vaultClient) queueVault(50);
  } catch {
    if(client===vaultClient && vaultWatch===watch && !watch.signal.aborted) queueVault(15000);
  } finally {clearTimeout(timeout);}
}
function recordExchange() {
  const time=new Date().toLocaleString('ru-RU');
  try { localStorage.setItem('lastExchange',time); } catch {}
  if($('#lastSync')) $('#lastSync').textContent='Последний обмен · '+time;
  if($('#lastRow')) $('#lastRow').textContent=syncRows();
}
function syncRows(){
  const [p,t]=current(book);
  return t ? p.Name+' · '+t.Name+' · провязано '+t.Row+(ended(t)?' · завершено':' · текущий ряд '+row(t)) : '';

}
function forgetVault() {
  localStorage.removeItem('vault84');
  localStorage.removeItem('vaultBase');
  stopVault();
}
function vaultPanel() {
  const config=JSON.parse(localStorage.getItem('vault84')||'null');
  popup('Облако WebDAV','<p>Планы, ряды и уведомления отправляются после изменений через твой сервер. Для двух устройств нужен один код привязки.</p>'+
    '<form id="cloudForm"><label>HTTPS-адрес сервера Рядка<input name="address" type="url" required></label>'+
    '<label>Токен сервера, не пароль диска<input name="token" autocomplete="off" type="password" required></label>'+
    '<small>Токен сохранится в этом браузере.</small><button class="wide wine">Подключить</button></form>'+
    (config?btn('vaultOff','Вернуться к прямому обмену','wide plain')+
    (book?'<h3>'+esc(current(book)[0].Name)+'</h3><small>PDF, JPEG или PNG до 24 МБ</small>'+btn('sendFile','Отправить файл','wide mint')+btn('getFile','Получить файл','wide mint'):''):''));
  const form=$('#cloudForm');
  form.elements.address.value=config?.address||'';
  form.elements.token.value=config?.token||'';
  form.onsubmit=e=>{
    e.preventDefault();
    try {
      if(vaultBusy) throw Error('Дождись завершения обмена');
      const cfg=settings(form.elements.address.value.trim(),form.elements.token.value.trim());
      localStorage.removeItem('vaultBase');
      localStorage.setItem('vault84',JSON.stringify(cfg));
      startSync(true);
      syncPanel();
    } catch(err) { problem(err); }
  };
}
async function vaultFile(send) {
  if(vaultBusy) throw Error('Дождись завершения обмена');
  const [p]=current(book), name='file-'+p.SyncId;
  const raw=localStorage.getItem('vault84'), code=localStorage.getItem('pair81');
  const config=JSON.parse(raw);
  const check=()=>{
    if(current(book)[0]!==p || raw!==localStorage.getItem('vault84') || code!==localStorage.getItem('pair81')) throw Error('Подключение или изделие изменилось');
  };
  vaultBusy=true;
  try {
    const types={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg'};
    const {etag,data}=await exchange(config,code,name);
    check();
    if(send) {
      if(!p.Asset) throw Error('Сначала прикрепи файл');
      const blob=await load(p.Asset);
      const kind=Object.keys(types).find(k=>types[k]===blob.type);
      if(!kind || blob.size>24000000) throw Error('Нужен PDF, PNG или JPEG до 24 МБ');
      if(!confirm('Отправить файл в облако и заменить прежнюю копию?')) return;
      const bytes=new Uint8Array(await blob.arrayBuffer());
      check();
      await exchange(config,code,name,{id:name,kind,data:encode(bytes)},etag);
    } else {
      if(!data || !Object.hasOwn(types,data.kind)) throw Error('Нет подходящего файла');
      const bytes=decodeBytes(data.data);
      if(bytes.length>24000000) throw Error('Слишком большой файл');
      if(!confirm('Прикрепить файл из облака и снять старую разметку?')) return;
      const replaced=attachmentKeys({Projects:[p]});
      const key=await upload(new Blob([bytes],{type:types[data.kind]}));
      check();
      Object.assign(p,{Asset:key,Pages:[],Kind:data.kind==='pdf'?'pdf':'image',LastPage:1});
      for(const t of p.Parts){t.Grid=null;t.OtherGrids=[];}
      changed();
      await removeUnused(replaced,()=>book);
    }
    close();
    notify(send?'Файл отправлен':'Файл прикреплён');
  } finally { vaultBusy=false; }
}
function cloudStatus(text) {
  syncStatus=text;
  badge();
  if($('#connection81')) $('#connection81').textContent=text;
}
async function vaultTick(client,manual) {
  const seq=state.seq;
  const ready=()=>client===vaultClient && seq===state.seq && !document.hidden &&
    (!modal.open || listsOpen() || $('#connection81') || body.querySelector('[data-a=sync81]') || (viewer && $('#canvas') && !$('#canvas').onpointerdown));
  if(!ready()) {vaultDeferred=true;queueVault(1500,manual);return;}
  vaultDeferred=false;
  vaultBusy=true;
  try {
    const read=vaultRead=new AbortController();
    const deadline=setTimeout(()=>read.abort(),90000);
    let response;
    try{ response=await client.read(manual,read.signal); }
    finally{clearTimeout(deadline);if(vaultRead===read)vaultRead=null;}
    const {etag,data}=response;
    if(!ready()) {if(client===vaultClient) queueVault(150,manual);return;}
    const base=JSON.parse(localStorage.getItem('vaultBase')||'{}');
    const result=await mergeVault(book,prefs,data,base,label=>{
      if(!manual || !ready()) return null;
      if(confirm(label+' · оставить версию телефона?')) return true;
      if(confirm(label+' · принять версию облака?')) return false;
      throw Error('Сверка отменена');
    });
    if(!ready()) {if(client===vaultClient) queueVault(150,manual);return;}
    if(!result) return cloudStatus('Добавь изделие');
    if(result.pull) {
      applyingCloud=true;
      try {
        const previous=current(book)[0];
        book=result.next;
        changed();
        refreshList();
        Object.assign(prefs,{tone:result.tone,inc:result.notices});
        savePrefs();
        draw();
        if(viewer) {
          if(previous?.SyncId!==current(book)[0]?.SyncId || previous?.Selected!==current(book)[0]?.Selected) close();
          else paintGrid(book,viewer,body);
        }
      } finally {applyingCloud=false;}
    }
    const saved=state.seq;
    if(result.upload) {
      await client.write(result.upload,etag);
      if(client!==vaultClient)return;
      if(manual){
        const confirmed=await client.read(true);
        if(confirmed.etag!==client.lastWrite)throw Error('Повторить сверку');
      }
    }
    if(client!==vaultClient) return;
    localStorage.setItem('vaultBase',JSON.stringify(result.versions));
    if(result.conflicts.length) {
      cloudStatus('Разные версии · сверить');
      return {seq:saved};
    }
    if(saved===state.seq && !pendingManual){
      recordExchange();
      cloudStatus('В облаке');
      if(manual) draw();
    }else cloudStatus('Отправляю…');
    return {seq:saved};
  } catch(e) {
    if(document.hidden)return;
    if(client===vaultClient && e.message==='Повторить сверку') queueVault(350,manual);
    if(client===vaultClient) cloudStatus(/^(Разные версии|Сверка отменена|Повторить)/.test(e.message)?e.message:'Проверь облако');
  } finally { vaultBusy=false; }
}
function startSync(manual=false) {
  const raw=localStorage.getItem('vault84');
  if(!raw) {stopVault();return sync81.start();}
  sync81.stop();
  if(!vaultClient || !manual || !vaultBusy) {
    stopVault();
    vaultClient=stateClient(JSON.parse(raw),localStorage.getItem('pair81'));
  }
  cloudStatus(navigator.onLine===false?'Нет сети':'Сверяю…');
  queueVault(0,manual);
}
// iOS can resume a suspended page without delivering a new network event.
let lastWake=0;
function resumeSync(){
  if(document.hidden || !localStorage.getItem('pair81'))return;
  const now=Date.now();
  if(now-lastWake<1000 && (vaultClient || !localStorage.getItem('vault84')))return;
  lastWake=now;
  if(vaultClient) {cloudStatus('Сверяю…');queueVault(0);}
  else startSync();
}
window.addEventListener('focus',resumeSync);
window.addEventListener('online', () => startSync());
window.addEventListener('offline', () => startSync());
window.addEventListener('pagehide', () => {lastWake=0;stopVault();sync81.stop();});
window.addEventListener('pageshow', e => {
  if (e.persisted) resumeSync();
});
window.addEventListener('storage', e => {
  if (e.key === 'pair81' || e.key==='vault84') startSync();
});
document.addEventListener('visibilitychange', () => document.hidden ? (lastWake=0,vaultRead?.abort(),vaultWatch?.abort(),sync81.stop()) : resumeSync());
startSync();
draw();
wake();
if (recovery.length) notify(recovery.join(' '));
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js?release=8.6.17').then(() => navigator.serviceWorker.ready).then(() => {
    offline = true;
    badge();
  }).catch(() => notify('Не удалось подготовить офлайн-режим. Открой приложение снова с интернетом.'));
}

