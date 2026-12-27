import {channel, digest} from './transport.js';
import {capture} from './sync.js';
import {valid, uuid} from './core.js';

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

function clean(p) {
  return {Name:p.Name, SyncId:p.SyncId, Selected:p.Selected, Pages:[], LastPage:1,
    Upgraded:p.Upgraded, Parts:p.Parts.map(({Grid,OtherGrids,...part})=>part)};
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
export async function mergeVault(book,prefs,remote,base,choose) {
  if (remote && (!valid(remote.book) || typeof remote.tone!=='boolean' || typeof remote.notices!=='boolean'))
    throw Error('Повреждённая копия');
  const next=structuredClone(book || {Projects:[],Selected:0});
  const versions={};
  let push=false, pull=false;
  function take(key,label,local,cloud) {
    const different=local!==cloud && cloud!==undefined;
    let receive=different && (local===undefined || local===base[key]);
    if (different && !receive && cloud!==base[key]) receive=!choose(label);
    versions[key]=receive?cloud:local;
    if (receive) pull=true;
    else if (local!==cloud) push=true;
    return receive;
  }
  const projects = new Map();
  for (const p of remote?.book.Projects || []) {
    if (!uuid(p.SyncId) || projects.has(p.SyncId)) throw Error('Проверь идентификаторы изделий');
    projects.set(p.SyncId,p);
  }
  const version=async p=>p && digest(new TextEncoder().encode(JSON.stringify(await capture(p))));
  for (const [i,p] of next.Projects.entries()) {
    const q=projects.get(p.SyncId);
    if (take(p.SyncId,p.Name,await version(p),await version(q))) next.Projects[i]=withLocalFiles(q,p);
    projects.delete(p.SyncId);
  }
  for (const p of projects.values()) {
    versions[p.SyncId]=await version(p);
    next.Projects.push(clean(p));
    pull=true;
  }
  if (!next.Projects.length) return null;
  const sound=(a,b)=>String(+!!a)+Number(!!b);
  const useRemote=take('sound','Уведомления',sound(prefs.tone,prefs.inc),remote && sound(remote.tone,remote.notices));
  const tone=useRemote?remote.tone:prefs.tone, notices=useRemote?remote.notices:prefs.inc;
  return {next,pull,versions,tone,notices,upload:push?{id:'state',tone,notices,
    book:{Selected:next.Selected,Projects:next.Projects.map(clean)}}:null};
}
