export const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),(n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('')
export function part(name){return {Name:name,Row:0,Accepted:0,Goal:0,Initial:0,Expected:0,Cycles:[],Steps:[],Manual:false,Finished:false,ReturnToPrevious:false}}
export function project(name,detail='Корпус'){return {SyncId:id(),Pages:[],Name:name,Selected:0,Parts:[part(detail)],LastPage:1,Upgraded:true}}
export function current(b){let p=b?.Projects[b.Selected];return [p,p?.Parts[p.Selected]]}
export const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x)
export function valid(b){
 if(!b||!Array.isArray(b.Projects)||!b.Projects[b.Selected]||b.Projects.length>500)return false
 return b.Projects.every(p=>p&&(!p.Asset||uuid(p.Asset))&&(!p.Pages||Array.isArray(p.Pages)&&p.Pages.every(uuid))&&typeof p.Name==='string'&&Array.isArray(p.Parts)&&p.Parts[p.Selected]&&p.Parts.length<=500&&p.Parts.every(t=>t&&typeof t.Name==='string'&&Number.isInteger(t.Initial??0)&&[t.Row,t.Goal].every(x=>Number.isInteger(x)&&x>=0&&x<=999999)&&Array.isArray(t.Steps)&&t.Steps.every(c=>c&&Number.isInteger(c.At)&&c.At>0)&&Array.isArray(t.Cycles)&&t.Cycles.every(c=>c&&Number.isInteger(c.Delta??0)&&[c.First,c.Every,c.Times].every(k=>Number.isInteger(k)&&k>0&&k<=999999))))
}
export const done=(c,r)=>r<c.First?0:Math.min(c.Times,1+Math.floor((r-c.First)/c.Every))
export const next=(c,r)=>c.First+done(c,r)*c.Every
export const ended=t=>t.Finished||t.Row>=(t.Goal||999999)
export const row=t=>t.Row+Number(!ended(t))
export function stats(t){
 const at=row(t),live=t.Cycles.reduce((a,c)=>a+(c.Locked?done(c,t.Row)*c.Delta:0),t.Initial)
 const active=t.Cycles.filter(c=>done(c,t.Row)<c.Times).sort((a,b)=>next(a,t.Row)-next(b,t.Row))
 const now=active.filter(c=>!ended(t)&&next(c,t.Row)===at),after=now.reduce((n,c)=>n+(c.Locked?c.Delta:0),live)
 const cue=ended(t)?null:t.Steps.find(c=>c.At===at),pause=cue?.Pause&&t.Accepted!==at
 let msg=''
 return {at,live,after,active,now,cue,pause,msg}
}
export function adjust(p){
 let back=p.Parts.find(t=>t.Key==='back'),front=p.Parts.find(t=>t.Key==='front')
 if(back&&front&&p.Parts.some(t=>t.Expected===278))front.Goal=back.Row%2&&back.Row>17&&back.Row-17>=front.Row?back.Row-17:0
}
export function step(p,delta){
 const t=p.Parts[p.Selected],s=stats(t)
 if(delta===-1&&t.Row===0){
 const before=p.Parts[p.Selected-1]
 if(!t.ReturnToPrevious||!before?.Goal||before.Row!==before.Goal)return false
 t.ReturnToPrevious=false;p.Selected--;before.Row--;before.Accepted=0;return true}
 if(delta===1&&(s.pause||ended(t)))return false
 if(delta===2){if(!s.pause)return false;t.Accepted=s.at;return true}
 t.Row+=delta;t.Accepted=0;t.Finished=false;adjust(p)
 const u=p.Parts[p.Selected+1]
 if(delta>0&&t.Note&&t.Goal&&t.Row===t.Goal&&u?.Note){u.ReturnToPrevious=u.Row===0;p.Selected++}
 return true
}
export function parsePlan(raw){
 const xml=new DOMParser().parseFromString(raw,'application/xml'),root=xml.documentElement
 if(root.tagName!=='ryadok'||!['1','2'].includes(root.getAttribute('version')))throw Error('Нужен файл .ryadok версии 1 или 2')
 let attr=(e,k)=>e.getAttribute(k)||'',num=(e,k,min=0)=>{let v=attr(e,k);if(!v||!Number.isInteger(+v)||+v<min||+v>999999)throw Error('Проверь поле '+k);return +v}
 let p=project(attr(root,'name'));p.Parts=Array.from(root.children,e=>{
 if(e.tagName!=='part')throw Error('Неизвестный этап')
 let t={...part(attr(e,'name')),Key:attr(e,'key')||null,Note:attr(e,'note'),Page:attr(e,'page'),Initial:num(e,'start'),Expected:num(e,'end'),Goal:num(e,'rows'),Manual:!!num(e,'manual')}
 let changes=new Map(),count=0
 for(let a of e.children){
 if(a.tagName==='cue'){let At=num(a,'at',1);if(At>(t.Goal||999999)||t.Steps.some(c=>c.At===At))throw Error('Проверь проходы')
 t.Steps.push({At,Title:attr(a,'title'),Amount:attr(a,'amount'),How:attr(a,'how'),Pause:!!num(a,'pause')});continue}
 if(a.tagName!=='action')throw Error('Неизвестное действие')
 let c={Name:attr(a,'name'),First:num(a,'first',1),Every:num(a,'every',1),Times:num(a,'times',1),Delta:num(a,'delta',-99999),Locked:true}
 if((count+=c.Times)>10000||c.First+c.Every*(c.Times-1)>(t.Goal||999999))throw Error('Проверь повторы')
 for(let j=0;j<c.Times;j++){let i=c.First+j*c.Every;changes.set(i,(changes.get(i)||0)+c.Delta)}
 t.Cycles.push(c)}
 let sum=t.Initial;for(let [,v] of [...changes].sort((a,b)=>a[0]-b[0])){sum+=v;if(sum<0||sum>99999)throw Error('Ошибка петель')}
 if(sum!==t.Expected)throw Error('Петли не сходятся · '+t.Name)
 return t})
 if(!valid({Projects:[p],Selected:0}))throw Error('Проверь структуру проекта')
 return p
}

export function events(p,changed=false){
 const t=p.Parts[p.Selected],s=stats(t),nextPart=p.Parts[p.Selected+1],list=[]
 if(ended(t))return list
 const title=s.cue?.Title||''
 if(s.pause||changed||s.cue&&!t.Steps.some(c=>c.At===s.at-1&&c.Title===title)){
  const name=title||t.Name
  if(!s.cue?.Pause||s.pause||changed)list.push(['tech', (changed?'Новый этап. ':'')+name+(s.cue?.Amount?'. '+s.cue.Amount:'')+(s.pause?'. Проверь инструкцию и нажми «Дальше».':'')])
 }
 if(s.now.length)list.push(['inc','Ряд '+s.at+'. '+s.now.map(c=>c.Name).join('. ')])
 const upcoming=t.Steps.find(c=>c.At===s.at+1)
 if(s.at===t.Goal&&t.Note&&nextPart?.Note)list.push(['early','После этого ряда — '+nextPart.Name])
 else if(upcoming&&(upcoming.Pause||!s.cue&&upcoming.Title))list.push(['early','Следующий ряд — '+upcoming.Title])
 return list
}
