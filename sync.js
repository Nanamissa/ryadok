import {id,uuid,adjust} from './core.js'
const encoder=new TextEncoder()
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
export async function channel(code){
 if(!/^[A-Za-z0-9_-]{22}$/.test(code))throw Error('Скопируй все 22 символа кода с ПК.')
 const bytes=decode(code.replaceAll('-','+').replaceAll('_','/')+'==')
 const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
 const topic='ry8-'+(await digest(bytes)).slice(0,32)
 return {topic,async seal(data){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const b=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(data))))
  if(b.length>2980)throw Error('Слишком много этапов')
  return 'r8.'+btoa(String.fromCharCode(...iv,...b))
 },async open(text){
  if(typeof text!=='string'||!text.startsWith('r8.')||text.length>4096)throw Error()
  const b=decode(text.slice(3))
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12)},key,b.slice(12))
  return JSON.parse(new TextDecoder().decode(plain))
 }}
}
export async function capture(p){
 const names=p.Parts.map(t=>t.Name).join('\n')
 return {layout:(await digest(encoder.encode(names))).slice(0,20),part:p.Selected,
 rows:p.Parts.map(t=>[t.Row,t.Accepted||0,(t.Finished?1:0)+(t.ReturnToPrevious?2:0)])}
}
export const same=(a,b)=>a?.layout===b?.layout&&a?.part===b?.part&&JSON.stringify(a?.rows)===JSON.stringify(b?.rows)
export function decide(base,phone,pc){
 if(phone.layout!==pc.layout)return 'layout'
 if(same(phone,pc))return 'equal'
 if(same(base,pc))return 'send'
 if(same(base,phone))return 'receive'
 return 'ask'
}
export function apply(p,s){
 if(!Number.isInteger(s.part)||!p.Parts[s.part]||!Array.isArray(s.rows)||s.rows.length!==p.Parts.length)throw Error('Проверь этапы')
 s.rows.forEach((v,i)=>{
  if(!Array.isArray(v)||v.length!==3||!v.every(x=>Number.isInteger(x)&&x>=0&&x<=999999)||v[2]>3)throw Error('Проверь ряды')
  const t=p.Parts[i]
  t.Row=v[0];t.Accepted=v[1];t.Finished=!!(v[2]&1);t.ReturnToPrevious=!!(v[2]&2)
 })
 p.Selected=s.part;adjust(p)
 if(p.Parts.some(t=>t.Goal&&t.Row>t.Goal))throw Error('Ряды выходят за границы этапа')
}
export function progress({read,commit,status}){
 let wire,ws,session,remote,seen=0,epoch=0,queued,backoff,timeout,watchdog,lastTime=0
 let conflicts=[],sent={},chain=Promise.resolve(),waiting=false
 const active=()=>!document.hidden&&navigator.onLine!==false
 function stop(){
  epoch++;clearTimeout(queued);clearTimeout(backoff);clearTimeout(timeout);clearInterval(watchdog)
  if(ws){ws.onclose=null;ws.onerror=null;ws.close()}
  ws=wire=remote=null;conflicts=[];sent={};timeout=null;waiting=false
 }
 function retry(reason='Нет связи · сохранено здесь'){
  stop();status(reason)
  if(active())backoff=setTimeout(start,30000)
 }
 async function publish(data){
  const n=epoch
  try{
   const url='https://ntfy.sh/'+wire.topic+'?cache=no&firebase=no'
   const body=await wire.seal(data)
   if(n!==epoch)return
   const r=await fetch(url,{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',body,signal:AbortSignal.timeout(20000)})
   if(n===epoch&&!r.ok)retry(r.status===429?'Лимит обмена · сохранено здесь':'Отправка · HTTP '+r.status)
  }catch(e){if(n===epoch){if(e.message==='Слишком много этапов')status(e.message);else retry('Не удалось отправить · сохранено здесь')}}
 }
 function hello(){
  session=id();seen=0;remote=null;sent={};clearTimeout(timeout);timeout=null;waiting=true
  status('Жду ПК')
  publish({kind:'hello',session})
 }
 function schedule(){
  clearTimeout(queued)
  if(!wire)return
  if(remote){status('Сверяю…');queued=setTimeout(()=>run(),380)}
  else if(waiting)status('Сохранено · жду ПК')
 }
 function run(){
  const n=epoch
  chain=chain.then(async()=>{
   if(n!==epoch||!remote)return
   if(!read().book){status('Импортируй копию');return}
   const src=read(),rev=src.seq,m=remote
   const book=structuredClone(src.book),base=structuredClone(src.base||{}),out={},issues=[]
   let changed=false,shared=0,skipped=0
   for(const p of book.Projects){
    const k=p.SyncId,r=m.items[k]
    if(!uuid(k)||!r)continue
    const l=await capture(p)
    if(n!==epoch||m!==remote||rev!==read().seq)return
    if(sent[k]&&same(sent[k],r))base[k]=r
    const how=decide(base[k],l,r)
    if(how==='layout'){skipped++;continue}
    shared++
    if(how==='ask'){issues.push({key:k,phone:l,pc:r,name:p.Name,parts:p.Parts.map(t=>t.Name)});continue}
    if(how==='send')out[k]=l
    else{
     if(how==='receive'){apply(p,r);changed=true}
     base[k]=r
    }
   }
   if(n!==epoch||m!==remote||rev!==read().seq)return
   if(changed||JSON.stringify(base)!==JSON.stringify(src.base||{}))commit(book,base,changed)
   conflicts=issues
   if(Object.keys(out).length){
    sent=out;remote=null;status('Отправляю…')
    clearTimeout(timeout);timeout=setTimeout(()=>{timeout=null;hello()},24000)
    await publish({kind:'put',rev:m.rev,session,items:out})
   }else{
    sent={};status(issues.length?'Выбери прогресс':skipped?'Разные этапы':!shared?'Нет общих изделий':shared<book.Projects.length?'Часть синхронна':'Синхронно')
   }
  }).catch(e=>{if(n===epoch)status(e.message==='Редактирование'?'Закрой редактор':'Проверь копии')})
  return chain
 }
 async function start(useStream=false){
  stop()
  const code=localStorage.getItem('pair81')
  if(!code){status('');return}
  if(!active()){status('Сохранено здесь');return}
  const n=epoch
  status('Подключаюсь…')
  try{
   const c=await channel(code)
   if(n!==epoch)return
   wire=c
   if(useStream){
    status('Подключаюсь по HTTPS…')
    ws=new EventSource('https://ntfy.sh/'+c.topic+'/sse')
    ws.addEventListener('open',e=>{if(n===epoch&&e.data)hello()})
    ws.addEventListener('keepalive',()=>{if(n===epoch)lastTime=Date.now()})
    ws.onerror=()=>{if(n===epoch)retry('Сервис недоступен · сохранено здесь')}
   }else{
    ws=new WebSocket('wss://ntfy.sh/'+c.topic+'/ws')
    ws.onclose=()=>{if(n===epoch)start(true)}
   }
   lastTime=Date.now()
   watchdog=setInterval(()=>{if(Date.now()-lastTime>90000){if(useStream)retry();else start(true)}},15000)

   ws.onmessage=async e=>{
    if(n!==epoch)return
    lastTime=Date.now()
    try{
     const obj=JSON.parse(e.data)
     if(obj.event==='open')return hello()
     if(obj.event!=='message')return
     const m=await c.open(obj.message)
     if(n!==epoch)return
     if(m.kind==='ready')return hello()
     if(m.kind!=='state'||m.session!==session||!m.items||!Number.isSafeInteger(m.seq)||m.seq<=seen||!m.rev)return
     clearTimeout(timeout);timeout=null;waiting=false;seen=m.seq;remote=m;run()
    }catch{}
   }
  }catch{if(n===epoch){if(useStream)retry();else start(true)}}
 }
 async function choose(issue,mine){
  const src=read(),p=src.book.Projects.find(q=>q.SyncId===issue.key)
  const l=p&&await capture(p)
  if(!l||!same(l,issue.phone)||!same(remote?.items[issue.key],issue.pc)||!conflicts.includes(issue))throw Error('Данные изменились, открой настройки заново')
  const base={...src.base,[issue.key]:mine?issue.pc:l}
  commit(src.book,base,false);await run()
 }
 return {start,stop,schedule,choose,issue:()=>conflicts[0]}
}
