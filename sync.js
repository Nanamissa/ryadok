import {id,uuid,adjust,valid} from './core.js'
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
// MQTT 3.1.1 clean sessions, QoS 0, no retained messages.
const field=s=>[s.length>>8,s.length&255,...encoder.encode(s)]
const frame=(type,data)=>{
 let size=data.length,header=[type]
 do{const digit=size%128;size=Math.floor(size/128);header.push(digit+(size?128:0))}while(size)
 return new Uint8Array([...header,...data])
}
export function transport(topic,opened,receive,down,alt=false){
 const socket=new WebSocket(alt?'wss://public.cloud.shiftr.io/':'wss://broker.emqx.io:8084/mqtt','mqtt')
 socket.binaryType='arraybuffer'
 let pending=new Uint8Array(),closed=false,ready=false,last=Date.now()
 const send=(type,data)=>socket.send(frame(type,data))
 function close(){closed=true;clearInterval(ping);socket.onclose=null;socket.close()}
 function fail(){if(!closed){close();down()}}
 const ping=setInterval(()=>{
  if(Date.now()-last>(ready?65000:20000))return fail()
  if(ready&&socket.readyState===1)send(192,[])
 },20000)
 socket.onclose=fail
 socket.onopen=()=>send(16,[...field('MQTT'),4,alt?194:2,0,60,...field(id().replaceAll('-','').slice(0,22)),...(alt?[...field('public'),...field('public')]:[])])
 socket.onmessage=e=>{
  if(closed)return
  try{
   last=Date.now()
   if(e.data.byteLength>65536)return fail()
   const joined=new Uint8Array(pending.length+e.data.byteLength)
   joined.set(pending);joined.set(new Uint8Array(e.data),pending.length);pending=joined
   while(pending.length>=2){
    let i=1,size=0,factor=1,d
    do{
     if(i>4)return fail()
     if(i>=pending.length)return
     d=pending[i++];size+=(d&127)*factor;factor*=128
    }while(d&128)
    if(size>16384)return fail()
    if(i+size>pending.length)return
    const type=pending[0],data=pending.slice(i,i+size)
    pending=pending.slice(i+size)
    if(type===32){
     if(data[1]!==0)return fail()
     send(130,[0,1,...field(topic),0])
    }else if(type===144){
     if(data[2]!==0)return fail()
     ready=true;opened()
    }else if(type===48&&ready){
     const n=2+data[0]*256+data[1],decode=new TextDecoder()
     if(decode.decode(data.slice(2,n)).replace(/^\//,'')===topic)receive(decode.decode(data.slice(n)))
    }
   }
  }catch{fail()}
 }
 return {close,publish:text=>{if(!ready||socket.readyState!==1)throw Error();send(48,[...field(topic),...encoder.encode(text)])}}
}
export function progress({read,commit,status}){
 let incoming,wire,ws,session,remote,seen=0,epoch=0,queued,backoff,timeout,echo
 let alternative=false,attempt=0,probe
 let conflicts=[],sent={},chain=Promise.resolve(),waiting=false
 const active=()=>!document.hidden&&navigator.onLine!==false
 function stop(){
  incoming=null;epoch++;clearTimeout(probe);clearTimeout(queued);clearTimeout(backoff);clearTimeout(timeout);clearTimeout(echo)
  if(ws)ws.close()
  ws=wire=remote=null;conflicts=[];sent={};timeout=null;waiting=false
 }
 function retry(reason='Нет связи · сохранено здесь'){
  stop();status(reason)
  alternative=!alternative
  if(active())backoff=setTimeout(start,++attempt%2?1000:30000)
 }
 async function publish(data){
  const n=epoch
  try{
   const body=await wire.seal(data)
   if(n!==epoch)return
   ws.publish(body)
  }catch(e){if(n===epoch){if(e.message==='Слишком много этапов')status(e.message);else retry('Не удалось отправить · сохранено здесь')}}
 }
 function hello(){
  incoming=null;session=id();seen=0;remote=null;sent={};clearTimeout(timeout);timeout=null;waiting=true
  status('Проверяю связь…')
  clearTimeout(echo);echo=setTimeout(()=>{if(waiting)retry('Нет ответа · сохранено здесь')},14000)
  publish({kind:'hello',session})
 }
 function schedule(){
  clearTimeout(queued)
  if(!wire)return
  if(remote){status('Сверяю…');queued=setTimeout(()=>run(),380)}
  else if(waiting)status('Сохранено · жду ПК')
 }
 function receivePlan(m){
  const r=incoming
  if(!r||m.session!==session||m.rev!==r.state.rev||m.transfer!==r.transfer||remote!==r.state)return
  if(!Number.isInteger(m.total)||m.total<1||m.total>750||!Number.isInteger(m.seq)||m.seq<0||m.seq>=m.total||typeof m.chunk!=='string'||m.chunk.length>2400)return
  if(r.total&&r.total!==m.total||r.parts[m.seq]!==undefined)return
  r.total=m.total;r.parts[m.seq]=m.chunk;r.got++
  status('Получаю изделия · '+Math.floor(100*r.got/r.total)+'%')
  clearTimeout(timeout)
  if(r.got<r.total){timeout=setTimeout(hello,12000);return}
  incoming=null;timeout=null
  try{
   const b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(r.parts.join(''))))
   if(!valid(b)||b.Projects.length!==r.need.length||new Set(b.Projects.map(p=>p.SyncId)).size!==r.need.length||
     b.Projects.some(p=>!r.need.includes(p.SyncId)||p.Asset||p.Pages?.length))throw Error()
   remote.plans=b.Projects
   run()
  }catch{status('План не прочитан · нажми «Сверить сейчас»')}
 }
 function run(){
  const n=epoch
  chain=chain.then(async()=>{
   if(n!==epoch||!remote)return
   const src=read(),rev=src.seq,m=remote
   const book=structuredClone(src.book||{Projects:[],Selected:0}),base=structuredClone(src.base||{}),out={},issues=[]
   let changed=false,shared=0,skipped=0
   const need=Object.keys(m.items).filter(k=>uuid(k)&&!book.Projects.some(p=>p.SyncId===k))
   if(need.length&&!m.active){status('Открой Рядок 8.2 на ПК');return}
   if(need.length&&!m.plans){
    if(incoming?.state===m)return
    if(need.length>75){status('Слишком много изделий');return}
    const transfer=id()
    incoming={state:m,transfer,need,parts:[],got:0}
    status('Получаю изделия с ПК…')
    clearTimeout(timeout);timeout=setTimeout(hello,15000)
    await publish({kind:'plans',session,rev:m.rev,transfer,need})
    return
   }
   if(need.length){
    for(const p of m.plans){
     if(!need.includes(p.SyncId))continue
     if(!same(await capture(p),m.items[p.SyncId]))throw Error('План изменился')
     book.Projects.push(p);changed=true
    }
    if(!src.book)book.Selected=Math.max(0,book.Projects.findIndex(p=>p.SyncId===m.active))
    if(!valid(book))throw Error()
   }
   if(!book.Projects.length){status('На ПК нет изделий');return}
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
 async function start(){
  stop()
  const code=localStorage.getItem('pair81')
  if(!code){status('');return}
  if(!active()){status('Сохранено здесь');return}
  const n=epoch
  status(alternative?'Подключаюсь · shiftr.io':'Подключаюсь · EMQX')
  try{
   const c=await channel(code)
   if(n!==epoch)return
   wire=c
   probe=setTimeout(()=>{if(n===epoch)retry('Сервер не ответил')},16000)
   ws=transport(c.topic,()=>{if(n===epoch){clearTimeout(probe);hello()}},async text=>{
    if(n!==epoch)return
    try{
     const m=await c.open(text)
     if(n!==epoch)return
     if(m.kind==='hello'&&m.session===session&&waiting){clearTimeout(echo);status(alternative?'Жду ПК · shiftr.io':'Жду ПК · EMQX');return}
     if(m.kind==='plan')return receivePlan(m)
     if(m.kind==='ready')return hello()
     if(m.kind!=='state'||m.session!==session||!m.items||!Number.isSafeInteger(m.seq)||m.seq<=seen||!m.rev)return
     attempt=0;clearTimeout(echo);clearTimeout(timeout);timeout=null;waiting=false;incoming=null;seen=m.seq;delete m.plans;remote=m;run()
    }catch{}
   },()=>{if(n===epoch)retry(alternative?'Нет связи · shiftr.io':'Нет связи · EMQX')},alternative)
  }catch{if(n===epoch)retry()}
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
