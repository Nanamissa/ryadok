import { valid, id, uuid } from './core.js';
export { recovery, readLocal, writeLocal, readUpdate, saveState, attachmentKeys, removeUnused, normalize, upload, load };
const recovery = [],
  blocked = new Set();
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function decode(key, raw) {
  const value = JSON.parse(raw);
  if (!record(value) || (key === 'ryadok8' ? value.book !== null && !valid(value.book) : !Object.values(value).every(x => typeof x === 'boolean'))) throw Error('Повреждены данные ' + key);
  return value;
}
function readLocal(key, fallback) {
  let raw;
  try {
    raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    return decode(key, raw);
  } catch {
    const label = key === 'ryadok8' ? 'Изделия' : 'Настройки';
    try {
      if (raw == null) throw Error();
      const backup = key + '.damaged.' + id();
      localStorage.setItem(backup, raw);
      if (localStorage.getItem(backup) !== raw) throw Error();
      recovery.push(label + ': повреждённые данные сохранены в резервной копии.');
    } catch {
      blocked.add(key);
      recovery.push(label + ': не удалось создать копию. Запись отключена.');
    }
    return fallback;
  } finally {
    original.set(key, raw);
  }
}
const original = new Map();
function writeLocal(key, value) {
  if (blocked.has(key)) throw Error('Запись отключена. Освободи место и открой приложение снова.');
  if (localStorage.getItem(key) !== original.get(key)) throw Error('Данные изменились. Обнови страницу.');
  const raw = JSON.stringify(value);
  try {
    localStorage.setItem(key, raw);
  } catch {
    throw Error('Мало места. Сохрани копию в настройках.');
  }
  original.set(key, raw);
}
function readUpdate(key, raw) {
  const value = decode(key, raw);
  original.set(key, raw);
  return value;
}
const db = new Promise((res, rej) => {
  const a = indexedDB.open('ryadok8', 1);
  a.onupgradeneeded = () => a.result.createObjectStore('files');
  a.onerror = () => rej(a.error);
  a.onsuccess = () => res(a.result);
});
async function file(key, val) {
  const d = await db;
  return new Promise((ok, no) => {
    const tx = d.transaction('files', val === undefined ? 'readonly' : 'readwrite'),
      st = tx.objectStore('files'),
      a = val === undefined ? st.get(key) : st.put(val, key);
    tx.oncomplete = () => ok(a.result);
    tx.onabort = () => no(tx.error);
  });
}
let snapshotDay;
function saveState(state, book, problem) {
  if (localStorage.getItem('ryadok8') !== original.get('ryadok8')) {
    file('backup', structuredClone(book)).catch(problem);
    throw Error('Закрой вторую вкладку и обнови страницу.');
  }
  const previous = original.get('ryadok8');
  const seq = id();
  writeLocal('ryadok8', {
    ...state,
    seq
  });
  state.seq = seq;
  if (previous && !blocked.has('ryadok8')) {
    const day = Math.floor(Date.now()/86400000);
    if (day !== snapshotDay) {
      let old;
      try { old=decode('ryadok8',previous).book; } catch { return; }
      if (old) {
        snapshotDay=day;
        const key='daily-'+day%7;
        file(key).then(last=>last?.day===day ? null : file(key,{day,book:old}))
          .catch(()=>{snapshotDay=null; problem(Error('Автокопия не сохранена'));});
      }
    }
  }
}
function attachmentKeys(b) {
  return new Set(b?.Projects?.flatMap(p => [p.Asset, ...(p.Pages || [])])?.filter(uuid));
}
async function removeUnused(keys, currentBook) {
  if (!keys.size) return;
  const d = await db;
  await new Promise((ok, no) => {
    const tx = d.transaction('files', 'readwrite'),
      st = tx.objectStore('files'),
      backup = st.get('backup');
    tx.oncomplete = ok;
    tx.onabort = () => no(tx.error);
    backup.onsuccess = () => {
      try {
        const saved = decode('ryadok8', localStorage.getItem('ryadok8'));
        for (const source of [saved.book, saved.base, currentBook(), backup.result]) {
          for (const key of attachmentKeys(source)) keys.delete(key);
        }
        for (const key of keys) st.delete(key);
      } catch {
        tx.abort();
      }
    };
  });
}
function normalize(b) {
  const used = new Set();
  for (const p of b.Projects) {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(p.SyncId) || used.has(p.SyncId)) p.SyncId = id();
    used.add(p.SyncId);
    p.Pages ??= [];
    for (let t of p.Parts) if (t.Grid) for (let k of ['X', 'Y', 'W', 'H']) t.Grid[k] = +t.Grid[k].toFixed(6);
  }
}
async function upload(blob) {
  const k = id();
  await file(k, blob);
  return k;
}
async function load(k) {
  const b = await file(k);
  if (!b) throw Error('Прикрепи файл ещё раз');
  return b;
}
