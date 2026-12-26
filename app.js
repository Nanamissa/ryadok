import {events,id,part,project,current,uuid,valid,ended,row,stats,next,done,step,adjust,parsePlan} from './core.js'
import {listen,stop} from './voice.js'
const $=s=>document.querySelector(s),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(a,t,c='wide',i='')=>'<button class="'+c+'" data-a="'+a+'" data-i="'+i+'">'+t+'</button>'
const modal=$('#modal'),body=$('#body'),copy=x=>structuredClone(x)
let state=JSON.parse(localStorage.getItem('ryadok8')||'{"base":null,"book":null,"rev":""}'),book=copy(state.book)
let toastID,mic=false,spoken='',gridURL,viewer,offline=false
const db=new Promise((res,rej)=>{const a=indexedDB.open('ryadok8',1);a.onupgradeneeded=()=>a.result.createObjectStore('files');a.onerror=()=>rej(a.error);a.onsuccess=()=>res(a.result)})
async function file(key,val){const d=await db;return new Promise((ok,no)=>{const tx=d.transaction('files',val===undefined?'readonly':'readwrite'),st=tx.objectStore('files'),a=val===undefined?st.get(key):st.put(val,key);tx.oncomplete=()=>ok(a.result);tx.onabort=()=>no(tx.error)})}

const standalone=()=>navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches
let installEvent
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e})
window.addEventListener('appinstalled',()=>{$('#install').hidden=true;installEvent=null})
async function installHome(){
 if(standalone())return close()
 if(installEvent){const ev=installEvent;installEvent=null;await ev.prompt();return}
 const chrome=/CriOS/.test(navigator.userAgent)
 const share='<svg width="20" height="22" viewBox="0 0 24 26" style="vertical-align:middle" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10H3V24H21V10H17M12 16V2M7 7L12 2L17 7"/></svg>'
 popup('На экран «Домой»','<img width="74" height="74" style="border-radius:18px;display:block;margin:10px auto 20px" src="./apple-touch-icon.png" alt="Рядок"><ol class="guide"><li>В '+(chrome?'Chrome':'Safari')+' нажми '+share+' <b>«Поделиться»</b>. В Safari кнопка может быть в меню страницы.</li><li>Прокрути список и выбери <b>«'+(chrome?'Добавить на главный экран':'На экран „Домой“')+'»</b>.</li><li>Включи «Открыть как веб-приложение», если есть такой пункт, и нажми <b>«Добавить»</b>.</li></ol><p>Открой значок с интернетом и дождись «Готово офлайн». Добавляй изделия уже там. У Safari и значка могут быть разные сохранения.</p>'+btn('close','Вернуться к странице','wide mint'))
}


let rowToast=false
function notify(text){rowToast=false;const el=$('#toast');el.textContent=text;el.style.display='block';clearTimeout(toastID);toastID=setTimeout(()=>el.style.display='none',3600)}
function problem(e){let text=e.message||String(e);if(modal.open)$('#problem').textContent=text;else notify(text)}
function persist(){
 const stored=JSON.parse(localStorage.getItem('ryadok8')||'{}')
 if(stored.seq&&stored.seq!==state.seq){file('backup',copy(book));throw Error('Закрой вторую вкладку и обнови страницу. Сохранена локальная копия.')}
 state.seq=id()
 try{localStorage.setItem('ryadok8',JSON.stringify(state))}
 catch(e){state.seq=stored.seq;throw Error('Мало места. Сохрани копию в настройках.')}
}
function normalize(b){
 const used=new Set()
 for(const p of b.Projects){
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(p.SyncId)||used.has(p.SyncId))p.SyncId=id()
 used.add(p.SyncId)
 p.Pages??=[]
 
 for(let t of p.Parts)if(t.Grid)for(let k of ['X','Y','W','H'])t.Grid[k]=+t.Grid[k].toFixed(6)
 }
}
function changed(){const before=state.book
 try{if(!valid(book))throw Error('Некорректный план');normalize(book);state.book=copy(book);persist()}
 catch(e){book=copy(before);state.book=before;draw();throw e}
 draw();sync81.schedule()}
function badge(){
 $('#sync').textContent=syncStatus||(offline?'Готово офлайн':'Локально')
 $('#sync').className=(syncStatus?syncStatus==='Синхронно':offline)?'':'warn'
}
function popup(title,html){
 stopScan()
 body.innerHTML='<div class="line"><h2>'+esc(title)+'</h2>'+btn('close','×','close')+'</div><div id="problem"></div>'+html
 if(!modal.open)modal.showModal();body.scrollTop=0;modal.scrollTop=0}
function close(){stopScan();if(syncStatus==="Закрой редактор")sync81.schedule();modal.close();viewer=null;if(gridURL){URL.revokeObjectURL(gridURL);gridURL=null}}
modal.addEventListener('cancel',e=>{e.preventDefault();close()})
function draw(){
 if(rowToast){clearTimeout(toastID);$('#toast').style.display='none';rowToast=false}
 badge()
 let [p,t]=current(book)
 if(mic&&p?.SyncId!==micProject)return off()
 if(!p){
 $('#content').innerHTML='<div class="card intro"><svg class="art" viewBox="0 0 240 175" fill="none"><ellipse cx="118" cy="155" rx="86" ry="9" fill="#eedede"/><g stroke="#90613f" stroke-width="5"><path d="M37 18L185 139M200 12L55 138"/><circle cx="36" cy="17" r="6" fill="#efb47d"/><circle cx="201" cy="12" r="6" fill="#efb47d"/></g><circle cx="114" cy="95" r="61" fill="#b94866"/><g stroke="#ffb5b4" stroke-width="4">'+[0,1,2,3,4].map(i=>'<path d="M'+(63+i*10)+' '+(64-i*6)+' Q '+(119+i*10)+' '+(70-i*6)+' '+(151+i*6)+' '+(138-i*12)+'"/>').join('')+'<path d="M56 82Q107 91 135 151M56 96Q96 105 117 154M61 112Q83 122 95 150M124 155C168 125 202 175 219 141S174 127 203 154" /></g></svg><h1>Что вяжем?</h1><p>Создай изделие или открой свой план вязания.</p>'+btn('new','Создать изделие','wide wine')+btn('import','Открыть файл .ryadok','wide mint')+btn('more','Настройки и копии','wide plain')+'</div>';return}
 let {at,active,now,cue,pause,msg,live,after}=stats(t)
 const canUndo=t.Row||t.ReturnToPrevious
 let hint=cue?'<div class="hint">'+esc(cue.Title)+'<h2>'+esc(cue.Amount)+'</h2>'+esc(cue.How)+'</div>':msg?'<div class="hint">'+esc(msg)+'</div>':''
 const early=events(p).find(([kind])=>kind==='early')
 if(early&&prefs.early)hint+='<div class="ahead">'+esc(early[1])+'</div>'
 if(now.length&&prefs.inc)hint='<div class="due" role="status"><strong>Сейчас · ряд '+at+'</strong>'+now.map(c=>'<div>'+esc(c.Name)+'</div>').join('')+'</div>'+hint
 let rows=active.map(c=>'<span>'+esc(c.Name)+' · '+done(c,t.Row)+' из '+c.Times+' · '+(now.includes(c)?'сейчас':'ряд '+next(c,t.Row))+'</span>').join('')
 $('#content').innerHTML='<div class="card"><h1>'+esc(p.Name)+'</h1>'+btn('parts',esc(t.Name)+'  ▾','mint')+'<div class="kicker">'+(ended(t)?'Завершено':'Текущий ряд')+(t.Goal?' из '+t.Goal:'')+'</div>'+btn('edit',at,at>999?'long':'plainNumber').replace('<button','<button id="count"')+(t.Goal?'<progress max="'+t.Goal+'" value="'+t.Row+'"></progress>':'')+'<small>Провязано '+t.Row+(live?' · '+live+(live!==after?' → '+after:'')+' п.':'')+'</small>'+hint+'<div class="actions">'+btn('minus','− Назад','rose')+btn(pause?'confirm':ended(t)?'parts':'plus',pause?'Дальше':ended(t)?'К деталям':'Ряд готов  +','wine')+'</div>'+btn('cycles',rows||'+ Добавить повтор','strip wide '+(now.length?'warn':'mint'))+(t.Note?btn('plan','Инструкция · стр. '+esc(t.Page),'plain')+btn('terms','Сокращения','plain'):'')+(!t.Goal&&t.Note?btn('finish',t.Finished?'Продолжить':'Завершить этап','wide rose'):'')+'</div>'+ '<div class="notices">'+(!ready&&(prefs.tone||prefs.say)?btn('startAudio','Включить звук','green'):'')+btn('audio','Голос и сигналы','mint')+'</div>'+btn('mic',mic?esc(spoken)+' · Стоп':canMic?'Включить «мяу»':'Как включить «мяу»','wide '+(mic?'wine':'green')).replace('<button','<button id="voice"')+'<button class="wide plain" data-a="audio" id="screenInfo"></button>'
 $('[data-a=minus]').disabled=!canUndo;screenStatus()
}
function form(title,items,fn){
 popup(title,'<form id="form">'+items.map(([name,v,type='text',min=1,max=999999],i)=>'<label>'+esc(name)+'<input required name="f'+i+'" type="'+type+'" value="'+esc(v)+'" maxlength="40" min="'+min+'" max="'+max+'"></label>').join('')+'<button class="wide wine">Сохранить</button></form>')
 $('#form').onsubmit=e=>{e.preventDefault();try{let values=[...new FormData(e.target).values()].map((v,i)=>items[i][2]==='number'?Number(v):v.trim());if(values.some(x=>x===''))throw Error('Введи название');fn(...values);close();changed()}catch(x){problem(x)}}
}
function selectFile(accept,fn){let i=document.createElement('input');i.type='file';i.accept=accept;i.onchange=()=>{if(i.files.length)Promise.resolve(fn(i.files[0])).catch(problem)};i.click()}
function add(p){if(!book)book={Projects:[],Selected:0};book.Selected=book.Projects.push(p)-1}
async function backup(){
 if(!book)return
 const snapshot=copy(book),files={}
 const keys=new Set(snapshot.Projects.flatMap(p=>[p.Asset,...(p.Pages||[])]).filter(Boolean))
 for(const key of keys){
  const blob=await load(key)
  files[key]=await new Promise((ok,no)=>{const reader=new FileReader()
   reader.onload=()=>ok(reader.result);reader.onerror=()=>no(reader.error);reader.readAsDataURL(blob)})
 }
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify({book:snapshot,files})],{type:'application/json'}))
 a.download='Ryadok-8-'+Date.now()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function restore(raw){
 const data=JSON.parse(raw),b=data.book||data
 if(!valid(b))throw Error('Неизвестный формат')
 if(!confirm('Добавить изделия из копии?'))return false
 const keys=new Map()
 for(const p of b.Projects){
  for(const key of [p.Asset,...(p.Pages||[])]){
   if(!key||keys.has(key))continue
   const value=data.files?.[key]
   if(!value)continue
   const m=/^data:(application\/pdf|image\/(?:png|jpeg));base64,(.+)$/.exec(value)
   if(!m)throw Error('Неизвестное вложение')
   const bytes=Uint8Array.from(atob(m[2]),c=>c.charCodeAt(0))
   keys.set(key,await upload(new Blob([bytes],{type:m[1]})))
  }
  p.Asset=keys.get(p.Asset)||null;p.Pages=(p.Pages||[]).map(k=>keys.get(k)).filter(Boolean)
  if(!p.Asset&&!p.Pages.length)for(const t of p.Parts)t.Grid=null
 }
 const start=book?.Projects.length||0
 for(const q of b.Projects)add(q)
 book.Selected=start+b.Selected
 return true
}
let micSession=0,micProject
function off(){micSession++;mic=false;micProject=null;stop();draw()}
async function toggleMic(train){
 if(mic){off();if(!train)return}
 close();mic=true;micProject=current(book)[0].SyncId;spoken='Подключаю…';draw()
 const session=++micSession
 const blocked=()=>session!==micSession||document.hidden||Date.now()<mutedUntil||(modal.open&&!viewer)
 const status=s=>{spoken=s;if($('#voice'))$('#voice').textContent=s+' · Стоп'}
 const fail=msg=>{if(session===micSession){off();notify(msg)}}
 try{
  await listen(train,d=>{
   if(blocked())return
   const [p,t]=current(book)
   if(!p||micProject!==p.SyncId)return off()
   if(d===1&&stats(t).pause)return notify('Скажи «дальше» для подтверждения')
   if(d===2&&!stats(t).pause)return notify('Нет перехода для подтверждения')
   action(d===1?'plus':d===2?'confirm':'minus').catch(problem)
  },status,blocked,fail)
 }catch(e){fail(e.name==='NotAllowedError'?'Разреши микрофон для этого сайта в Safari и нажми «Включить» ещё раз.':'Микрофон недоступен. Проверь разрешения и повтори.')}
}
const prefs={inc:true,tech:true,early:true,tone:true,say:true,awake:true,...JSON.parse(localStorage.getItem('prefs8')||'{}')}
const trusted=window.isSecureContext,canMic=trusted&&!!navigator.mediaDevices?.getUserMedia
let context,lock,asking=false,ready=false,mutedUntil=0,utterance=null
function savePrefs(){localStorage.setItem('prefs8',JSON.stringify(prefs))}
function unlock(){
 if(!ready){ready=true;draw()}
 try{
  if(!context||context.state==='closed')context=new (window.AudioContext||window.webkitAudioContext)()
  if(context.state!=='running')context.resume().catch(()=>{})
  let node=context.createBufferSource();node.buffer=context.createBuffer(1,1,context.sampleRate);node.connect(context.destination);node.start()
 }catch{}
}
function sound(text){
 if(!ready||document.hidden)return
 if(prefs.tone&&context){
  try{
   if(context.state!=='running')context.resume().catch(()=>{})
   const osc=context.createOscillator(),gain=context.createGain(),now=context.currentTime
   osc.frequency.value=780;gain.gain.setValueAtTime(.001,now);gain.gain.exponentialRampToValueAtTime(.18,now+.015);gain.gain.exponentialRampToValueAtTime(.001,now+.21)
   osc.connect(gain);gain.connect(context.destination);osc.start(now);osc.stop(now+.23)
   mutedUntil=Date.now()+650
  }catch{}
 }
 if(!prefs.say||!window.speechSynthesis)return
 const synth=window.speechSynthesis
 synth.cancel()
 const voice=synth.getVoices().find(v=>v.localService&&/^ru/i.test(v.lang))
 const u=new SpeechSynthesisUtterance(text.replace(/нажми «Дальше»/g,'подтверди переход').replace(/изн\./g,'изнаночных').replace(/лиц\./g,'лицевых').replace(/ИС ·/g,'изнаночная сторона,').replace(/ЛС ·/g,'лицевая сторона,').replace(/·/g,', ').replace(/(\d+) п\./g,'$1 петель').replace(/\bИС\b/g,'изнаночная сторона'))
 u.lang='ru-RU';if(voice)u.voice=voice;u.rate=.95
 utterance=u;mutedUntil=Date.now()+Math.max(3000,text.length*95)
 u.onend=u.onerror=e=>{if(utterance!==u)return;mutedUntil=Date.now()+450;utterance=null;if(e.type==='error'&&e.error!=='canceled'&&e.error!=='interrupted')notify('Озвучка недоступна. Проверь русский голос и громкость на iPhone.')}
 synth.speak(u)
}
function messageFor(p,moved=false){return events(p,moved).filter(([k])=>prefs[k]).map(x=>x[1].replace(/\.+$/,'')).join('. ')}
function alertRow(p,moved=false){
 const text=messageFor(p,moved)
 if(!text)return
 if(viewer&&$('#problem'))$('#problem').textContent=text
 else {notify(text);rowToast=true}
 sound(text)
}
let retryWake,leaving=false
function screenStatus(){
 const active=lock&&!lock.released
 const label=!trusted?'Для активного экрана нужен HTTPS':!navigator.wakeLock?'Удержание экрана недоступно':!prefs.awake?'Автоблокировка включена':active?'Экран останется включённым':asking?'Удерживаю экран…':'Экран может погаснуть'
 if($('#screenInfo'))$('#screenInfo').textContent=label
 if($('#awakeState'))$('#awakeState').textContent=label+(trusted&&!active&&prefs.awake?' · Открой в Safari и проверь режим энергосбережения.':'')
}
const wantsScreen=()=>prefs.awake&&!document.hidden&&!leaving&&!!navigator.wakeLock
function retryScreen(){
 clearTimeout(retryWake)
 if(wantsScreen()&&!asking&&(!lock||lock.released))retryWake=setTimeout(wake,5000)
}
async function wake(){
 clearTimeout(retryWake)
 if(!wantsScreen()){
  const old=lock;lock=null;screenStatus()
  if(old)await old.release().catch(()=>{})
  return
 }
 if(asking||lock&&!lock.released)return screenStatus()
 asking=true;screenStatus()
 try{
  const w=await navigator.wakeLock.request('screen')
  if(!wantsScreen())await w.release()
  else{
   lock=w
   w.addEventListener('release',()=>{if(lock===w){lock=null;screenStatus();retryScreen()}})
  }
 }catch{}finally{asking=false;screenStatus();retryScreen()}
}
window.addEventListener('pagehide',()=>{leaving=true;if(mic)off();wake()})
window.addEventListener('pageshow',()=>{leaving=false;wake()})
window.addEventListener('focus',wake)
document.addEventListener('pointerdown',()=>{if(!lock||lock.released)wake()})
function panel(){
 const option=(k,label,available=true)=>'<label class="opt">'+label+'<input type="checkbox" data-pref="'+k+'" '+(prefs[k]&&available?'checked ':'')+(available?'':'disabled')+'></label>'
 popup('Голос и сигналы','<p class="sub">Сигналы работают при открытой странице. После открытия нажми «Проверить звук».</p>'+
 option('tone','Звуковой сигнал')+option('say','Озвучивать по-русски',!!window.speechSynthesis)+btn('test','Проверить звук','wide wine')+
 '<h3>О чём предупредить</h3>'+option('inc','Прибавки и повторы')+option('tech','Новый этап и техника')+option('early','За ряд до смены')+
 '<h3>Микрофон Рядка</h3>'+(canMic?'<p>«Мяу» — ряд готов. «Минус ряд» — назад. «Дальше» — подтвердить переход. При первом запуске повтори каждую фразу трижды с паузами.</p><p>Звук обрабатывается на телефоне. Сохраняются только числовые образцы для сравнения. При сворачивании микрофон выключается.</p>'+btn('mic',mic?'Отключить микрофон':'Включить «мяу»','wide green')+btn('train','Обучить заново','wide mint')+btn('forgetVoice','Удалить образцы','wide plain'):'<p>Для микрофона открой приложение в Safari по HTTPS и разреши доступ к микрофону.</p>')+
 option('awake','Не гасить экран',!!navigator.wakeLock)+'<small id="awakeState"></small>'+btn('close','Готово','wide green'))
 screenStatus()
}
document.addEventListener('change',e=>{
 const k=e.target.dataset.pref;if(!k)return
 prefs[k]=e.target.checked;savePrefs();draw()
 if(k==='awake')wake()
 if(k==='say'&&!prefs.say)window.speechSynthesis?.cancel()
})
function voiceActions(a){
 if(a==='audio'){panel();return true}
 if(a==='forgetVoice'){off();localStorage.removeItem('sounds8');$('#problem').textContent='Образцы удалены';return true}
 if(a==='test'){unlock();wake();sound('Проверка звука. Следующий ряд с прибавками.');$('#problem').textContent=prefs.tone||prefs.say?'Если тихо, проверь громкость мультимедиа и беззвучный режим.':'Выключены оба вида сигнала.';return true}
 if(a==='startAudio'){unlock();wake();let [p]=current(book);sound(p&&messageFor(p)||'Подсказки включены');return true}
 return false
}

async function upload(blob){const k=id();await file(k,blob);return k}
async function load(k){const b=await file(k);if(!b)throw Error('Прикрепи файл ещё раз');return b}
function attach(p){
 selectFile('application/pdf,image/jpeg,image/png',async f=>{
 if(f.size>24000000)throw Error('Максимальный размер — 24 МБ')
 if((p.Asset||p.Pages?.length)&&!confirm('Заменить документ и снять разметку схем?'))return
 let k=await upload(f);p.Asset=k;p.Kind=f.type==='application/pdf'?'pdf':'image';p.Pages=[];p.LastPage=1;for(let t of p.Parts)t.Grid=null
 changed();await showDoc()})}
async function showDoc(index){
 let [p,t]=current(book)
 if(!p)return action('list')
 if(!p.Asset&&!p.Pages?.length)return popup('PDF и схемы','<p>Прикрепи PDF или фотографию схемы к изделию. Для разметки используй изображение ровной сетки.</p>'+btn('attach','Выбрать файл','wide wine'))
 let pages=p.Pages?.length?p.Pages:[p.Asset],num=Math.max(1,Math.min(pages.length,index||t.Grid?.Page||p.LastPage||1))
 let pdf=p.Kind==='pdf'&&!p.Pages?.length
 let blob=await load(pages[num-1]);if(current(book)[1]!==t)return;if(!pdf&&p.LastPage!==num){p.LastPage=num;changed()}if(gridURL)URL.revokeObjectURL(gridURL)
 gridURL=URL.createObjectURL(new Blob([blob],{type:pdf?'application/pdf':blob.type==='image/png'?'image/png':'image/jpeg'}))
 viewer={num,pages,scale:1}
 popup(pdf?'Описание':'Схема · '+num+' / '+pages.length,(pdf?'<a class="pick wide" target="_blank" rel="noopener" href="'+gridURL+'">Открыть PDF целиком</a><iframe style="width:100%;height:39dvh;border:0" src="'+gridURL+'"></iframe>':
 '<div class="line">'+btn('prev','‹')+btn('zoomout','−')+btn('zoomin','＋')+btn('mark','Разметить','mint')+btn('nextpage','›')+'</div><div class="scroll"><div id="canvas"><img src="'+gridURL+'"><i hidden></i></div></div>')+
 '<div class="line">'+btn('minus','−','rose')+'<b id="readrow"></b>'+btn('plus','Готово +','wine')+'</div>'+btn('attach','Заменить файл','wide plain')+(t.Grid?btn('unmark','Снять разметку','wide plain'):''))
 paintGrid()
}
function paintGrid(){
 if(!viewer||!$('#readrow'))return
 let [,t]=current(book),{at,pause}=stats(t)
 $('#readrow').textContent=(ended(t)?'Готово · ':'Ряд ')+at
 let b=body.querySelector('[data-a=plus],[data-a=confirm]');b.dataset.a=pause?'confirm':'plus';b.textContent=pause?'Дальше':'Готово +';b.disabled=ended(t)
 let g=t.Grid,canvas=$('#canvas'),band=$('#canvas i')
 if(!band)return
 canvas.style.width=viewer.scale*100+'%';band.hidden=true
 if(!g||g.Page!==viewer.num||at<g.First||ended(t)||(!g.Loop&&at-g.First>=g.Rows))return
 let i=(at-g.First)%g.Rows
 $('#readrow').textContent+=' · '+(i+1)+'/'+g.Rows+(g.Round||(at-g.First)%2===0?' ←':' →')
 Object.assign(band.style,{left:g.X*100+'%',width:g.W*100+'%',top:100*(g.Y+g.H*(g.Top?i:g.Rows-i-1)/g.Rows)+'%',height:100*g.H/g.Rows+'%'})
 band.hidden=false;requestAnimationFrame(()=>band.scrollIntoView({block:'nearest',inline:'nearest'}))
}
function mark(t){
 const c=$('#canvas'),band=$('#canvas i');$('#problem').textContent='Проведи по диагонали сетки, от угла до угла.'
 c.style.touchAction='none';c.oncontextmenu=e=>e.preventDefault()
 function point(e){let r=c.getBoundingClientRect();return [Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))]}
 c.onpointerdown=e=>{e.preventDefault();c.setPointerCapture(e.pointerId);let [x,y]=point(e),r
 c.onpointermove=v=>{let [a,b]=point(v);r={X:Math.min(a,x),Y:Math.min(b,y),W:Math.abs(a-x),H:Math.abs(b-y)};band.hidden=false;Object.assign(band.style,{left:r.X*100+'%',top:r.Y*100+'%',width:r.W*100+'%',height:r.H*100+'%'})}
 c.onpointerup=()=>{c.onpointermove=null;if(!r||r.W<.02||r.H<.02)return
 let num=viewer.num
 form('Разметка',[['Строк в сетке',12,'number',1,1000],['Начать с ряда',row(t),'number']],(Rows,First)=>{
 t.Grid={...r,Rows,First,Page:num,Loop:$('#loop').checked,Top:$('#top').checked,Round:$('#round').checked}
 setTimeout(()=>showDoc(num).catch(problem),50)})
 $('#form button').insertAdjacentHTML('beforebegin','<label><input id="loop" type="checkbox" checked> Повторять</label><label><input type="checkbox" id="top"> Сверху вниз</label><label><input type="checkbox" id="round"> По кругу</label>')
 }}
}
async function action(a,i){
 if(a==='scanQR')return scanQR()
 if(a==='sync81'){if(mic)off();return syncPanel()}
 if(a==='connect81'){sync81.start();return syncPanel()}
 if(a==='unlink81'){if(!confirm('Сохранить ряды на телефоне и отключить обмен? Для отзыва кода нажми «Отвязать» на ПК.'))return;sync81.stop();localStorage.removeItem('pair81');state.base=null;persist();syncStatus='';badge();return syncPanel()}
 if(a==='pc81'||a==='phone81'){
  if(confirm('Заменить прогресс этого изделия на обоих устройствах выбранным вариантом?')){
   await sync81.choose(choice81,a==='phone81');syncPanel()
  }
  return
 }
 if(a==='install')return installHome()
 if(voiceActions(a))return
 if(['plus','minus','confirm','finish','mic','train'].includes(a)){if(!ready||context?.state!=='running')unlock();wake()}
 const [p,t]=current(book)
 if(a==='close')return close()
 if(a==='list'&&mic)off()
 if(a==='list')return popup('Изделия',btn('import','Открыть .ryadok или копию','wide mint')+(book?.Projects||[]).map((q,j)=>btn('pick',esc(q.Name)+'<small>'+esc(q.Parts[q.Selected].Name)+' · ряд '+row(q.Parts[q.Selected])+'</small>','entry wide '+(q===p?'active':''),j)).join('')+btn('new','+ Новое изделие','wide wine')+btn('import','Открыть .ryadok','wide mint')+btn('more','Настройки','wide plain'))
 if(a==='terms')return popup('Сокращения','<p>ЛС · лицевая сторона<br>ИС · изнаночная сторона<br>лиц. · лицевая петля<br>изн. · изнаночная петля<br>п. · петля<br>р. · ряд<br>ДП · двойная петля в укороченном ряду<br>лпз · провязать лицевой за переднюю и заднюю стенки одной петли<br>П1Л / П1П · прибавка с наклоном влево / вправо</p>'+btn('doc','Открыть описание','wide mint'))
 if(a==='new')return form('Новое изделие',[['Название',''],['Первая деталь','Корпус']],(name,d)=>add(project(name,d)))
 if(a==='pick'){book.Selected=i;close();return changed()}
 if(a==='parts')return popup('Детали',p.Parts.map((u,j)=>btn('go',esc(u.Name)+'<small>'+(ended(u)?'Завершено':'Ряд '+row(u)+(u.Goal?' из '+u.Goal:''))+'</small>','wide entry '+(u===t?'active':''),j)).join('')+btn('newpart','+ Деталь','wide wine')+btn('rename','Изменить названия','wide plain'))
 if(a==='newpart')return form('Новая деталь',[['Название','']],name=>p.Selected=p.Parts.push(part(name))-1)
 if(a==='rename')return form('Названия',[['Изделие',p.Name],['Деталь',t.Name]],(x,y)=>{p.Name=x;t.Name=y})
 if(a==='go'){p.Selected=i;close();changed();if(stats(p.Parts[i]).pause)alertRow(p,true);return}
 if(a==='edit')return form('Указать ряд',[['Какой ряд сейчас вяжешь?',Math.max(1,row(t)),'number',1,t.Goal||999999]],v=>{t.Row=v-1;t.Accepted=0;t.Finished=false;adjust(p)})
 if(['minus','plus','confirm'].includes(a)){
  if(!step(p,{minus:-1,plus:1,confirm:2}[a]))return;window.speechSynthesis?.cancel()
  changed()
  if(p.Parts[p.Selected]!==t){close();if(a==='plus')alertRow(p,true);return}
  if(viewer){paintGrid();if($('#problem'))$('#problem').textContent=''}
  if(a==='plus')alertRow(p)
  return
 }
 if(a==='cycles')return popup('Повторы',t.Cycles.map((c,j)=>'<p class="card">'+esc(c.Name)+' · '+done(c,t.Row)+' из '+c.Times+'<small>С ряда '+c.First+' · шаг '+c.Every+'</small>'+(c.Locked?'':btn('cancelRepeat','Убрать','plain',j))+'</p>').join('')+btn('repeat','+ Добавить повтор','wide wine'))
 if(a==='cancelRepeat'){t.Cycles.splice(i,1);changed();return action('cycles')}
 if(a==='repeat'){
 form('Новый повтор',[['Действие','Прибавка'],['Через сколько рядов',4,'number'],['Сколько раз',10,'number',1,9999],['Первый ряд',t.Row+4,'number',t.Row+1]],(Name,Every,Times,First)=>{if(First+(Times-1)*Every>(t.Goal||999999))throw Error('Не помещается в этап');t.Cycles.push({Name,Every,Times,First,Delta:0,Locked:false})})
 $('#form [name=f1]').oninput=e=>$('#form [name=f3]').value=t.Row+Number(e.target.value);return}
 if(a==='plan')return popup(t.Name,'<pre>'+esc(t.Note)+'</pre>'+btn('parts','Все этапы','wide mint')+btn('doc','Открыть описание','wide'))
 if(a==='finish'){
  if(t.Finished){t.Finished=false;return changed()}
  if(!t.Row||stats(t).pause)throw Error('Сначала отметь ряд')
  if(t.Key==='back'&&(t.Row<=17||t.Row%2===0))throw Error('Проверь длину и закончи на изнаночной стороне')
  if(p.Parts[p.Selected+1]?.Goal===13&&p.Parts[p.Selected+1]?.Initial===278)return popup('Вытачки для груди',btn('go','С вытачками','wide wine',p.Selected+1)+btn('go','Без вытачек','wide',p.Selected+3))
  if(p.Selected+1<p.Parts.length){p.Selected++;changed();alertRow(p,true)}else{t.Finished=true;changed()}return
 }
 if(a==='import')return selectFile('.ryadok,.json,application/json,application/xml,text/xml,*/*',async f=>{
 let raw=(await f.text()).trim()
 if(raw.startsWith('{')){if(!await restore(raw))return}
 else{let q=parsePlan(raw);if(!confirm(q.Name+' · '+q.Parts.length+' этапов. Добавить в изделия?'))return;add(q)}
 close();changed()})
 if(a==='mic'||a==='train'){if(!canMic)return panel();mutedUntil=0;window.speechSynthesis?.cancel();if(!t)throw Error('Сначала выбери изделие');await toggleMic(a==='train');wake();return}
 if(a==='more')return popup('Рядок 8.1.3',btn('sync81','Синхронизация с ПК','wide mint')+(!standalone()?btn('install','На экран «Домой»','wide mint'):'')+btn('audio','Голос и сигналы','wide wine')+'<p>'+(offline?'Приложение готово к работе без интернета.':'Для первого запуска нужен интернет. Дождись отметки «Готово офлайн».')+'</p>'+btn('import','Открыть .ryadok или копию','wide mint')+(book?btn('download','Сохранить копию с файлами','wide'):'')+'<small>Изделия хранятся на этом устройстве. Сохрани копию в «Файлы» перед удалением приложения или очисткой данных Safari. Восстановление добавит изделия к текущим.</small>')
 if(a==='download')return backup()
 if(a==='doc')return showDoc()
 if(a==='attach')return attach(p)
 if(a==='unmark'){t.Grid=null;changed();return showDoc(viewer.num)}
 if(a==='mark')return mark(t)
 if(a==='nextpage'||a==='prev')return showDoc(viewer.num+(a==='prev'?-1:1))
 if(a==='zoomin'||a==='zoomout'){viewer.scale=Math.min(5,Math.max(1,viewer.scale+(a==='zoomin'?.5:-.5)));return paintGrid()}
}
$('#home').dataset.a='list';$('#sync').dataset.a='sync81'
document.addEventListener('click',e=>{let b=e.target.closest('[data-a]');if(!b)return;e.preventDefault();action(b.dataset.a,Number(b.dataset.i)).catch(e=>{if(e.name!=='AbortError')problem(e)})})
window.addEventListener('storage',e=>{if(e.key==='ryadok8'&&e.newValue){state=JSON.parse(e.newValue);book=copy(state.book);close();draw()}})

document.addEventListener('visibilitychange',()=>{if(document.hidden&&mic)off();wake()})
import {progress,channel} from './sync.js'
let syncStatus='',choice81
const sync81=progress({
 read:()=>state,
 status:value=>{syncStatus=value;badge();if($('#connection81')){$('#connection81').textContent=value||'Не подключено';if(choice81!==sync81.issue())syncPanel()}},
 commit:(next,base,changedRows)=>{
  if(changedRows&&modal.open&&!viewer&&!$('#connection81'))throw Error("Редактирование")
  const previous=state,old=book
  state={...state,book:copy(next),base}
  try{persist()}catch(e){state=previous;throw e}
  if(!changedRows)return
  book=next
  const [p,t]=current(book),[q,u]=current(old)
  if(viewer&&p.Selected!==q.Selected)close()
  draw()
  if(viewer)paintGrid()
  if(p.Selected!==q.Selected||t.Row!==u.Row)alertRow(p,p.Selected!==q.Selected)
 }
})
let scanning=null
function syncPanel(){
 const enabled=localStorage.getItem('pair81')
 choice81=sync81.issue()
 let html='<div class="ahead" id="connection81">'+esc(syncStatus||'Не подключено')+'</div>'
 if(enabled&&choice81){
  const c=choice81
  const label=s=>esc(c.parts[s.part])+' · провязано '+s.rows[s.part][0]+(s.rows[s.part][1]?' · переход подтверждён':'')+(s.rows[s.part][2]&1?' · завершено':'')
  const diff=c.phone.rows.map((v,i)=>JSON.stringify(v)===JSON.stringify(c.pc.rows[i])?'':'<p>'+esc(c.parts[i])+' · '+v[0]+' / '+c.pc.rows[i][0]+'</p>').join('')
  if(diff)html+='<small>Провязано · телефон / ПК</small>'+diff
  html+='<h3>'+esc(c.name)+'</h3><p>Прогресс различается. Какой вариант оставить для всего изделия?</p>'+btn('phone81','Телефон<br>'+label(c.phone),'wide mint')+btn('pc81','Компьютер<br>'+label(c.pc),'wide rose')+btn('download','Сохранить копию телефона','wide plain')
 }
 html+='<p>Обмениваемся рядами и этапами изделий из одной копии. Открой Рядок 8.1 на ПК и телефоне с интернетом. Если ПК выключен, прогресс останется здесь до следующей встречи устройств.</p>'
 if(!enabled)html+='<p>На ПК нажми «Синхронизация 8.1» → «Включить». Наведи камеру на QR-код в окне Рядка.</p>'+btn('scanQR','Сканировать QR-код','wide mint')+'<form id="pairform"><label>Личный код<input name="key" autocomplete="off" autocapitalize="off" spellcheck="false" required placeholder="22 символа"></label><button class="wide wine">Подключить</button></form>'
 else html+=btn('connect81','Сверить сейчас','wide mint')+btn('unlink81','Отключить на телефоне','wide plain')
 popup('Синхронизация с ПК',html+'<small>Через публичные тестовые серверы EMQX и shiftr.io передаётся зашифрованный прогресс. Сервисы видят IP и время обмена. PDF, названия и звук остаются на устройстве. Код даёт доступ к изменению рядов, храни его в тайне.</small>')
 if(!enabled)$('#pairform').onsubmit=async e=>{
  e.preventDefault()
  const key=e.target.elements.key.value.trim()
  try{
   await channel(key)
   localStorage.setItem('pair81',key);state.base={};persist()
   sync81.start();syncPanel()
  }catch(err){problem(err)}
 }
}
window.addEventListener('online',()=>sync81.start())
window.addEventListener('offline',()=>sync81.start())
window.addEventListener('pagehide',()=>sync81.stop())
window.addEventListener('pageshow',e=>{if(e.persisted)sync81.start()})
window.addEventListener('storage',e=>{if(e.key==='pair81')sync81.start()})
document.addEventListener('visibilitychange',()=>document.hidden?sync81.stop():sync81.start())
sync81.start()

draw();wake()
if('serviceWorker' in navigator){
 navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offline=true;badge()}).catch(()=>notify('Не удалось подготовить офлайн-режим. Открой приложение снова с интернетом.'))
}

function stopScan(){
 const s=scanning
 if(!s)return
 scanning=null
 clearTimeout(s.timer)
 clearTimeout(s.limit)
 s.stream?.getTracks().forEach(t=>t.stop())
 s.video.srcObject=null
}
function hideScanner(){
 if(scanning)syncPanel()
}
window.addEventListener('pagehide',hideScanner)
document.addEventListener('visibilitychange',()=>{if(document.hidden)hideScanner()})
async function scanQR(){
 if(localStorage.getItem('pair81'))return syncPanel()
 if(mic)off()
 popup('Сканировать QR-код','<video id="qrVideo" muted playsinline autoplay style="display:block;margin:auto;width:min(100%,40vh,330px);aspect-ratio:1;object-fit:cover;border-radius:20px;background:#232121"></video><p role="status" id="qrHint">Разреши доступ к камере. Звук не нужен.</p>'+btn('sync81','Отмена','wide plain'))
 const video=$('#qrVideo'),hint=$('#qrHint')
 const s=scanning={video}
 function fail(text){
  if(scanning!==s)return
  syncPanel()
  problem(Error(text))
 }
 s.limit=setTimeout(()=>fail('Камера выключена. Попробуй ещё раз или вставь код вручную.'),60000)
 try{
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false})
  if(scanning!==s){stream.getTracks().forEach(t=>t.stop());return}
  s.stream=stream
  stream.getVideoTracks()[0].onended=()=>fail('Камера отключилась. Запусти сканер снова.')
  video.muted=true
  video.srcObject=stream
  await Promise.all([video.play(),import('./jsQR.js')])
  if(scanning!==s)return
  hint.textContent='Помести QR-код с ПК целиком в кадр. Подключение начнётся автоматически.'
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
  const size=canvas.width=canvas.height=600
  function frame(){
   if(scanning!==s)return
   try{
    if(video.readyState>=2){
     const w=video.videoWidth,h=video.videoHeight,n=Math.min(w,h)
     ctx.drawImage(video,(w-n)/2,(h-n)/2,n,n,0,0,size,size)
     const qr=window.jsQR(ctx.getImageData(0,0,size,size).data,size,size,{inversionAttempts:'dontInvert'})
     if(qr){
      if(/^[A-Za-z0-9_-]{21}[AQgw]$/.test(qr.data)){
       syncPanel()
       const form=$('#pairform')
       if(form){
        form.elements.key.value=qr.data
        form.requestSubmit ? form.requestSubmit() : form.querySelector('button').click()
       }
       return
      }
      hint.textContent='Этот код не подходит. Покажи QR-код из окна синхронизации Рядка на ПК.'
     }
    }
    s.timer=setTimeout(frame,180)
   }catch{fail('Не удалось прочитать изображение. Открой сканер ещё раз.')}
  }
  frame()
 }catch(e){
  fail(e.name==='NotAllowedError'?'Разреши доступ к камере для Рядка и попробуй снова. Можно также вставить код вручную.':'Не удалось запустить сканер. Проверь доступ к камере и открой Рядок с интернетом.')
 }
}
