import {channel, digest} from './transport.js';
import {capture, apply, tempos, setTempos, mergeTempos} from './sync.js';
import {valid, uuid, stats, adjust} from './core.js';

export function settings(address, token) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.href !== url.origin+'/' || !/^[a-zA-Z0-9_-]{32,128}$/.test(token))
    throw Error('Проверь HTTPS-адрес сервера и токен');
  return {address:url.origin, token};
}

export async function exchange(config, code, name, value, tag) {
  const {address,token} = settings(config.address, config.token);
  const wire = await channel(code,true);
  const headers = {Authorization:'Bearer '+token};
  if (value) headers['If-Match'] = tag;
  const response = await fetch(address+'/'+name, {
    method:value?'PUT':'GET', headers, body:value?await wire.seal(value):undefined,
    credentials:'omit', cache:'no-store', redirect:'error', signal:AbortSignal.timeout(90000)
  });
  const etag=response.headers.get('etag');
  if (!value && response.status===404 && etag==='"empty"') return {etag};
  if (response.status===412) throw Error('Облако изменилось. Повтори сверку.');
  if (!response.ok || !etag) throw Error('Проверь сервер и токен');
  if (value) return;
  const data = await wire.open(await response.text());
  if (data.id!==name) throw Error('Не тот документ');
  return {etag,data};
}

// A delta always describes all progress differences from the encrypted plan.
// Replacing it does not depend on receiving previous updates in order.
export async function makeDelta(base, value, origin) {
  if(JSON.stringify(base.book.Deleted||[])!==JSON.stringify(value.book.Deleted||[]))return null;
  if (base.book.Projects.length!==value.book.Projects.length) return null;
  const items={}, trails={};
  for (const p of value.book.Projects) {
    const original=base.book.Projects.find(q=>q.SyncId===p.SyncId);
    if (!original || !!original.Completed!==!!p.Completed ||
        (original.CompletionChangedAt||0)!==(p.CompletionChangedAt||0)) return null;
    const before=await capture(original), after=await capture(p);
    if (before.plan!==after.plan) return null;
    if ((original.RowTrail??null)!==(p.RowTrail??null)) trails[p.SyncId]=p.RowTrail??null;
    if (JSON.stringify(before)!==JSON.stringify(after)) items[p.SyncId]=after;
  }

  return {id:'progress',origin,items,trails,activeId:value.book.Projects[value.book.Selected]?.SyncId,
    activeAt:value.book.ActiveAt||0,tone:value.tone,notices:value.notices};
}

export async function expandDelta(base, delta, origin) {
  if (delta.id!=='progress' || delta.origin!==origin) throw Error('Проверь версию плана');
  const next=structuredClone(base);
  for (const [id,snapshot] of Object.entries(delta.items)) {
    const p=next.book.Projects.find(q=>q.SyncId===id);
    if (!p || (await capture(p)).plan!==snapshot.plan) throw Error('План изменён');
    apply(p,snapshot);
  }
  for (const p of next.book.Projects) if (delta.trails && Object.hasOwn(delta.trails,p.SyncId))
    p.RowTrail=delta.trails[p.SyncId];
  if(delta.activeId!=null) {
    next.book.Selected=next.book.Projects.findIndex(p=>p.SyncId===delta.activeId);
    if(next.book.Selected<0) throw Error('Нет выбранного изделия');
    next.book.ActiveAt=delta.activeAt||0;
  }
  next.tone=delta.tone;
  next.notices=delta.notices;
  return next;
}

export function stateClient(config,code) {
  const {address,token}=settings(config.address,config.token);
  const wire=channel(code,true);
  let cache,writtenTag;
  function request(path,headers={},body,signal=AbortSignal.timeout(90000)) {
    return fetch(address+'/'+path,{method:body?'PUT':'GET',body,signal,credentials:'omit',
      cache:'no-store',redirect:'error',headers:{Authorization:'Bearer '+token,'X-Ryadok':'phone',...headers}});
  }
  return {
    get lastWrite(){return writtenTag;},
    async read(full=false,signal) {
      const headers=!full && cache?{'If-None-Match':cache.etag,'X-Base':cache.origin}:{};
      const response=await request('state',headers,undefined,signal);
      const etag=response.headers.get('etag');
      if(response.status===404 && etag==='"empty"') {cache=null; return {etag};}
      const fast=response.headers.get('x-delta')==='1';
      if(!full && response.status===304 && cache && cache.etag===etag) {
        cache.fast=fast;
        return cache;
      }
      if(!response.ok || !etag) throw Error('Проверь облако');
      const [cipher,patch]= (await response.text()).split('\n');
      const origin=response.headers.get('x-base')||'';
      const key=await wire;
      if(cipher && origin && await digest(new TextEncoder().encode(cipher))!==origin) throw Error('Данные повреждены');
      const base=cipher?await key.open(cipher):cache?.origin===origin?cache.base:null;
      if(base?.id!=='state') throw Error('Нет плана');
      const data=patch?await expandDelta(base,await key.open(patch),origin):base;
      return cache={etag,base,data,origin,fast};
    },
    async write(value,etag) {
      const delta=cache?.fast && cache.origin && await makeDelta(cache.base,value,cache.origin);
      const headers={'If-Match':etag};
      if(delta) Object.assign(headers,{'X-Base':cache.origin,'X-Delta':'1'});
      const cipher=await (await wire).seal(delta||value);
      const response=await request('state',headers,cipher);
      if(response.status===412) throw Error('Повторить сверку');
      if(!response.ok) throw Error('Запись не удалась');
      const next=response.headers.get('etag');
      if(!next) throw Error('Нет версии');
      writtenTag=next;
      cache=delta?{...cache,data:value,etag:next}:{etag:next,data:value,base:value,
        origin:await digest(new TextEncoder().encode(cipher)),fast:false};
    },
    async watch(signal) {
      if(!cache) return true;
      const response=await request('watch',{'If-None-Match':cache.etag},undefined,signal);
      if(response.status===304) return false;
      if(response.status!==200) throw Error('Нет уведомлений');
      return true;
    }
  };
}

function clean(p) {
  const out={Name:p.Name, SyncId:p.SyncId, RowTrail:p.RowTrail??null, Selected:p.Selected, Pages:[], LastPage:1,
    Upgraded:p.Upgraded, Parts:p.Parts.map(({Grid,OtherGrids,...part})=>part)};
  if(p.CompletionChangedAt) {
    out.Completed=!!p.Completed;
    out.CompletionChangedAt=p.CompletionChangedAt;
  }
  setTempos(out,tempos(p));
  return out;
}
function withLocalFiles(p,old) {
  const next = {...old,...clean(p)};
  if (!old) return next;
  next.Pages=old.Pages;
  next.LastPage=old.LastPage;
  for (const [i,t] of next.Parts.entries()) {
    const prev=old.Parts[i];
    if (prev && prev.Name===t.Name && prev.Key==t.Key) {
      t.Grid=prev.Grid;
      t.OtherGrids=prev.OtherGrids;
    }
  }
  return next;
}
// Merge independent clicks only within one uninterrupted run of simple increments.
export async function combineRows(p,q) {
  if (typeof p?.RowTrail!=='string' || typeof q?.RowTrail!=='string' || p.Selected!==q.Selected || p.RowTrail===q.RowTrail) return;
  const i=p.Selected, a=p.RowTrail.split(':'), b=q.RowTrail.split(':');
  if (a.slice(0,3).join(':')!==b.slice(0,3).join(':') || +a[0]!==i ||
      [a,b].some((v,j)=>v.length<4 || v.length>67 || +v[1]+v.length-3!==[p,q][j].Parts[i].Row ||
        v.slice(3).some(k=>!/^[0-9a-f]{32}$/.test(k)))) return;
  const left=await capture(p), right=await capture(q);
  delete left.tempo; delete right.tempo;
  left.rows[i][0]=right.rows[i][0]=0;
  if (JSON.stringify(left)!==JSON.stringify(right)) return;
  const ids=[...new Set([...b.slice(3),...a.slice(3)])];
  if (ids.length>64) return;
  const out=structuredClone(p), t=out.Parts[i], target=+a[1]+ids.length;
  if (target<Math.max(t.Row,q.Parts[i].Row) || t.Finished || t.Accepted || target>=(t.Goal||999999)) return;
  for (t.Row=Math.min(t.Row,q.Parts[i].Row);t.Row<target;t.Row++) if (stats(t).pause) return;
  out.RowTrail=ids.length===b.length-3?q.RowTrail:ids.length===a.length-3?p.RowTrail:
    [...a.slice(0,3),...ids].join(':');
  adjust(out);
  return out;
}

export async function mergeVault(book,prefs,remote,base,choose) {
  if (remote && (!valid(remote.book) || typeof remote.tone!=='boolean' || typeof remote.notices!=='boolean'))
    throw Error('Повреждённая копия');
  const next=structuredClone(book || {Projects:[],Selected:0});
  if(!next.Projects.length && remote?.book.Projects[remote.book.Selected]) next.Selected=remote.book.Selected;
  const versions={}, conflicts=[];
  let push=false, pull=false;
  function take(key,label,local,cloud,decrease=false) {
    const different=local!==cloud && cloud!==undefined;
    let receive=different && (local===undefined || local===base[key]);
    if (different && (decrease || !receive) && cloud!==base[key]) {
      const decision=choose(label);
      if(decision==null) {
        conflicts.push(key);
        if(base[key]!=null) versions[key]=base[key];
        return false;
      }
      receive=!decision;
    }
    versions[key]=receive?cloud:local;
    if (receive) pull=true;
    else if (local!==cloud) push=true;
    return receive;
  }
  const deleted=new Set([...(next.Deleted||[]),...(remote?.book.Deleted||[])]);
  if(deleted.size>10000 || [...deleted].some(k=>!uuid(k))) throw Error('Некорректное удаление');
  if(deleted.size) {
    const active=next.Projects[next.Selected];
    pull ||= deleted.size!==(next.Deleted||[]).length || next.Projects.some(p=>deleted.has(p.SyncId));
    push ||= deleted.size!==(remote?.book.Deleted||[]).length;
    next.Deleted=[...deleted].sort();
    next.Projects=next.Projects.filter(p=>!deleted.has(p.SyncId));
    next.Selected=next.Projects.indexOf(active);
    if(next.Selected<0){next.Selected=0; next.ActiveAt=0;}
  }
  const projects = new Map();
  for (const p of remote?.book.Projects || []) {
    if (!uuid(p.SyncId) || projects.has(p.SyncId)) throw Error('Проверь идентификаторы изделий');
    if(deleted.has(p.SyncId)){push=true;continue;}
    projects.set(p.SyncId,p);
  }
  const version=async p=>{
    if(!p) return;
    const snap=await capture(p);
    delete snap.tempo;
    return digest(new TextEncoder().encode(JSON.stringify(snap)+(p.RowTrail||'')));
  };
  for (const [i,p] of next.Projects.entries()) {
    const q=projects.get(p.SyncId);
    const local=await version(p), cloud=await version(q);
    const last=base[p.SyncId];
    const merged=last && local!==last && cloud!==last && await combineRows(p,q);
    if (merged) {
      next.Projects[i]=merged;
      const v=versions[p.SyncId]=await version(merged);
      pull ||= v!==local;
      push ||= v!==cloud;
      projects.delete(p.SyncId);
      continue;
    }
    const iRow=q ? p.Parts.findIndex((t,j)=>t.Row>q.Parts[j]?.Row) : -1;
    const label=iRow<0 ? p.Name : p.Name+' · '+p.Parts[iRow].Name+
      ' · провязано на телефоне '+p.Parts[iRow].Row+', в облаке '+q.Parts[iRow].Row;
    const decision=q && [p.SyncId,p.Selected,p.Parts[p.Selected].Row,q.Selected,q.Parts[q.Selected].Row].join(':');
    // A confirmed rollback applies only to the same unchanged phone snapshot.
    const approved=local===last && Array.isArray(remote?.book.Approved) && remote.book.Approved.includes(decision);
    if (take(p.SyncId,label,local,cloud,iRow>=0 && !approved)) next.Projects[i]=withLocalFiles(q,p);
    projects.delete(p.SyncId);
  }
  for (const p of projects.values()) {
    versions[p.SyncId]=await version(p);
    next.Projects.push(clean(p));
    pull=true;
  }
  if (!next.Projects.length) return null;
  // Match by ID, as the same project can have different list positions.
  const active=remote?.book.Projects[remote.book.Selected]?.SyncId;
  const remoteTime=remote?.book.ActiveAt||0, localTime=next.ActiveAt||0;
  const hereId=next.Projects[next.Selected]?.SyncId;
  if(active && !deleted.has(active) && (remoteTime>localTime || (remoteTime===localTime && (!localTime || active>hereId)))) {
    pull ||= active!==hereId || remoteTime!==localTime;
    next.Selected=next.Projects.findIndex(p=>p.SyncId===active);
    next.ActiveAt=remoteTime;
  } else if(active && (active!==hereId || remoteTime!==localTime)) push=true;
  // Resolve timing separately, even when both devices have identical rows.
  const cloudProjects=new Map((remote?.book.Projects||[]).map(p=>[p.SyncId,p]));
  for(const p of next.Projects){
    const here=book?.Projects.find(q=>q.SyncId===p.SyncId), there=cloudProjects.get(p.SyncId);
    if(!here || !there || conflicts.includes(p.SyncId)) continue;
    const localAt=here.CompletionChangedAt||0, cloudAt=there.CompletionChangedAt||0;
    if(localAt || cloudAt) {
      const status=cloudAt>localAt || (cloudAt===localAt && there.Completed) ? there : here;
      p.Completed=!!status.Completed;
      p.CompletionChangedAt=status.CompletionChangedAt;
      pull ||= !!here.Completed!==p.Completed || localAt!==p.CompletionChangedAt;
      push ||= !!there.Completed!==p.Completed || cloudAt!==p.CompletionChangedAt;
    }
    const a=tempos(here),b=tempos(there),merged=mergeTempos(a,b);
    pull ||= JSON.stringify(a)!==JSON.stringify(merged);
    push ||= JSON.stringify(b)!==JSON.stringify(merged);
    setTempos(p,merged);
  }
  const sound=(a,b)=>String(+!!a)+Number(!!b);
  const useRemote=take('sound','Уведомления',sound(prefs.tone,prefs.inc),remote && sound(remote.tone,remote.notices));
  const tone=useRemote?remote.tone:prefs.tone, notices=useRemote?remote.notices:prefs.inc;
  const keepSound=conflicts.includes('sound');
  return {next,pull,versions,tone,notices,conflicts,upload:push?{id:'state',
    tone:keepSound?remote.tone:tone,notices:keepSound?remote.notices:notices,
    book:{Selected:next.Selected,Deleted:next.Deleted||[],ActiveAt:next.ActiveAt||0,Projects:next.Projects.map(p=>
      clean(conflicts.includes(p.SyncId)?cloudProjects.get(p.SyncId):p))}}:null};
}

