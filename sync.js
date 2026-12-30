import {lineFor} from './jacquard.js';
import { id, uuid, adjust, valid } from './core.js';
import { legacy, legacyRule } from './tonight.js';
import { channel, transport, digest, fragments, collect } from './transport.js';
export { channel, transport };
const encoder = new TextEncoder();
// Keep the field order in sync with ProgressLink.PlanVersion.
async function planVersion(p) {
  const fields = [p.Name, p.Parts.length],
    old = legacy(p);
  for (const t of p.Parts) {
    const r = t.Rule,
      dependent = (old ? legacyRule(t) : r)?.RowsFrom != null;
    fields.push(t.Name, t.Key, t.Note, t.Page, t.Initial ?? 0, t.Expected ?? 0, +!!t.Manual, dependent ? 0 : t.Goal, +!!r);
    if (r) fields.push(r.RowsFrom, r.Offset ?? 0, r.FinishOn, r.MinRows ?? 0, r.SkipTo);
    if(t.Charts?.length){
      fields.push('chart86',t.Charts.length);
      for(const c of t.Charts) fields.push(c.Name,c.First,c.Last,c.Repeat,+c.DoubleKnit,+c.Round,+c.Reverse,c.Palette,c.Cells);
    }
    fields.push(t.Steps.length);
    for (const c of t.Steps) fields.push(c.At, c.Title, c.Amount, c.How, +!!c.Pause);
    fields.push(t.Cycles.length);
    for (const c of t.Cycles) fields.push(c.Name, c.First, c.Every, c.Times, c.Delta ?? 0, +!!c.Locked);
  }
  const data = fields.map(v => String(v ?? '')).map(s => s.length + ':' + s).join('');
  return (await digest(encoder.encode(data))).slice(0, 24);
}
// Same shape and tie-break as ProgressLink. An untouched default is not an edit.
const tempoKeys=['StitchTempo','PairTempo'];
function checked(slots){
  if(slots==null) return null;
  if(!Array.isArray(slots) || slots.length!==2 || slots.some(a=>!Array.isArray(a) ||
      a.length && (a.length<2 || a.length>7 || !Number.isSafeInteger(a[0]) || a[0]<0 || a[0]>8640000000000000 ||
      a.slice(1).some(x=>!Number.isInteger(x) || x<500 || x>30000)))) throw Error('Проверь темп вязания');
  return slots;
}
export function tempos(p){
  const slots=tempoKeys.map((key,i)=>{
    const t=p[key];
    if(!t) return [];
    if(!Array.isArray(t.samples) || t.samples.length>5 || ![t.seconds,...t.samples].every(v=>Number.isFinite(v) && v>=.5 && v<=30)) throw Error('Проверь темп вязания');
    if(!t.updated && !t.samples.length && t.seconds===(i?4:2)) return [];
    return [t.updated??0,...[t.seconds,...t.samples].map(x=>Math.round(x*1000))];
  });
  return slots.some(a=>a.length)?checked(slots):null;
}
export function setTempos(p,slots){
  checked(slots);
  tempoKeys.forEach((key,i)=>{
    const a=slots?.[i];
    if(a?.length) p[key]={updated:a[0],seconds:a[1]/1000,samples:a.slice(2).map(x=>x/1000)};
    else delete p[key];
  });
}
export function mergeTempos(a,b){
  checked(a);checked(b);
  if(!a || !b) return a??b??null;
  return a.map((x,i)=>{
    const y=b[i];
    if(!x.length || !y.length) return x.length?x:y;
    if(x[0]!==y[0]) return x[0]>y[0]?x:y;
    if(x.length!==y.length) return x.length>y.length?x:y;
    const k=x.findIndex((v,j)=>v!==y[j]);
    return k<0 || x[k]>y[k]?x:y;
  });
}
export async function capture(p) {
  const names = p.Parts.map(t => t.Name).join('\n');
  return {
    plan: await planVersion(p),
    layout: (await digest(encoder.encode(names))).slice(0, 20),
    tempo: tempos(p),
    part: p.Selected,
    rows: p.Parts.map(t => {
      const row=[t.Row,t.Accepted||0,(t.Finished?1:0)+(t.ReturnToPrevious?2:0)];
      const pos=!t.Finished && t.Row<(t.Goal||999999) && lineFor(t)?.pos;
      if(pos) row.push(pos);
      return row;
    })
  };
}
export const same = (a, b) => a?.layout === b?.layout && a?.part === b?.part && JSON.stringify(a?.rows) === JSON.stringify(b?.rows);
export function decide(base, phone, pc) {
  if (phone.layout !== pc.layout) return 'layout';
  if (same(phone, pc)) return 'equal';
  if (same(base, pc)) return 'send';
  if (same(base, phone)) return 'receive';
  return 'ask';
}
export function apply(p, s) {
  if (!Number.isInteger(s.part) || !p.Parts[s.part] || !Array.isArray(s.rows) || s.rows.length !== p.Parts.length) throw Error('Проверь этапы');
  if(s.tempo!=null) setTempos(p,s.tempo);
  s.rows.forEach((v, i) => {
    if (!Array.isArray(v) || ![3,4].includes(v.length) || !v.every(x => Number.isInteger(x) && x >= 0 && x <= 999999) || v[2] > 3) throw Error('Проверь ряды');
    const t = p.Parts[i];
    if(v.length===4 && !lineFor(t,v[0]+1)?.runs[v[3]]) throw Error('Проверь группу жаккарда');
    if(t.Charts?.length || v.length===4) {
      t.ChartGroup=v[3]||0;
      t.ChartRow=v.length===4?v[0]+1:0;
    }
    t.Row = v[0];
    t.Accepted = v[1];
    t.Finished = !!(v[2] & 1);
    t.ReturnToPrevious = !!(v[2] & 2);
  });
  p.Selected = s.part;
  adjust(p);
  if (p.Parts.some(t => t.Goal && t.Row > t.Goal)) throw Error('Ряды выходят за границы этапа');
}
// Preserve local attachments, reading position and grid marks. Never map rows
// across moved or renamed steps, or shorten a goal below the local count.
function cueAt(t, row) {
  const c = t.Steps.find(c => c.At === row);
  return c && JSON.stringify([c.Title ?? '', c.How ?? '', c.Amount ?? '', !!c.Pause]);
}
function mergePlan(p, plan, progress) {
  if (p.Parts.length !== plan.Parts.length || p.Parts.some((t, i) => {
    const next = plan.Parts[i];
    return t.Name !== next.Name || (t.Key || '') !== (next.Key || '');
  })) return 'Разные этапы';
  const next = {
    ...p,
    Name: plan.Name,
    Parts: plan.Parts.map((t, i) => ({
      ...t,
      Grid: p.Parts[i].Grid, OtherGrids: p.Parts[i].OtherGrids
    }))
  };
  try {
    apply(next, progress);
  } catch {
    return 'Цель меньше числа рядов';
  }
  return next;
}
export function progress({
  read,
  commit,
  status
}) {
  let heartbeat,partial,
    incoming,
    wire,
    ws,
    session,
    remote,
    seen = 0,
    epoch = 0,
    queued,
    backoff,
    timeout,
    echo;
  let alternative = false,
    attempt = 0,
    probe;
  let conflicts = [],
    sent = {},
    chain = Promise.resolve(),
    waiting = false;
  const active = () => !document.hidden && navigator.onLine !== false;
  function stop() {
    partial = incoming = null;
    epoch++;
    clearTimeout(heartbeat);
    clearTimeout(probe);
    clearTimeout(queued);
    clearTimeout(backoff);
    clearTimeout(timeout);
    clearTimeout(echo);
    if (ws) ws.close();
    ws = wire = remote = null;
    conflicts = [];
    sent = {};
    timeout = null;
    waiting = false;
  }
  function retry(reason = 'Нет связи · сохранено здесь') {
    stop();
    status(reason);
    alternative = !alternative;
    if (active()) backoff = setTimeout(start, ++attempt % 2 ? 1000 : 30000);
  }
  async function publish(data) {
    const n = epoch,
      stale = () => n !== epoch || data.session !== session || data.kind === 'put' && (partial || remote);
    try {
      for (const part of fragments(data)) {
        if (part.seq) await new Promise(resolve => setTimeout(resolve, 95));
        if (stale()) return;
        const body = await wire.seal(part);
        if (stale()) return;
        ws.publish(body);
        if (part.kind === 'putPart') {
          clearTimeout(timeout);
          timeout = setTimeout(hello, 24000);
        }
      }
    } catch (e) {
      if (n === epoch) {
        if (e.message === 'Слишком много этапов') {
          clearTimeout(timeout);
          status(e.message);
        } else retry('Не удалось отправить · сохранено здесь');
      }
    }
  }
  function hello() {
    partial = incoming = null;
    session = id();
    seen = 0;
    remote = null;
    sent = {};
    clearTimeout(timeout);
    timeout = null;
    waiting = true;
    status('Проверяю связь…');
    clearTimeout(echo);
    echo = setTimeout(() => {
      if (waiting) retry('Нет ответа · сохранено здесь');
    }, 14000);
    publish({
      kind: 'hello',
      session
    });
  }
  function schedule() {
    clearTimeout(queued);
    if (!wire) return;
    if (remote) {
      status('Сверяю…');
      queued = setTimeout(() => run(), 380);
    } else if (waiting) status('Сохранено · жду ПК');
  }
  function receiveStatePart(m) {
    if (m.session !== session || !Number.isSafeInteger(m.order) || m.order <= seen || !uuid(m.transfer) || !m.rev) return;
    const r = !partial || m.order > partial.order ? {
      order: m.order,
      transfer: m.transfer,
      rev: m.rev,
      parts: [],
      got: 0
    } : partial;
    if (m.order !== r.order || m.rev !== r.rev) return;
    const state = collect(r, m);
    if (state === undefined) return;
    partial = r;
    remote = incoming = null;
    waiting = false;
    clearTimeout(echo);
    clearTimeout(timeout);
    timeout = setTimeout(hello, 14000);
    if (state && state.kind === 'state' && state.session === session && state.rev === r.rev && state.seq === r.order) return state;
  }
  function receivePlan(m) {
    const r = incoming;
    if (!r || m.session !== session || m.rev !== r.state.rev || m.transfer !== r.transfer || remote !== r.state) return;
    try {
      const b = collect(r, m);
      if (b === undefined) return;
      status('Получаю изделия · ' + Math.floor(100 * r.got / r.total) + '%');
      clearTimeout(timeout);
      if (b === false) {
        timeout = setTimeout(hello, 12000);
        return;
      }
      incoming = null;
      timeout = null;
      if (!valid(b) || b.Projects.length !== r.need.length || new Set(b.Projects.map(p => p.SyncId)).size !== r.need.length || b.Projects.some(p => !r.need.includes(p.SyncId) || p.Asset || p.Pages?.length)) throw Error();
      remote.plans = [...(remote.plans || []), ...b.Projects];
      run();
    } catch {
      status('План не прочитан · нажми «Сверить сейчас»');
    }
  }
  function run(approved) {
    const n = epoch;
    chain = chain.then(async () => {
      if (n !== epoch || !remote) return;
      const src = read(),
        rev = src.seq,
        m = remote;
      const book = structuredClone(src.book || {
          Projects: [],
          Selected: 0
        }),
        base = structuredClone(src.base || {}),
        out = {},
        issues = [];
      let changed = false,
        shared = 0,
        rowsOnly = false;
      const need = [],
        local = new Map(),
        plans = new Map((m.plans || []).map(p => [p.SyncId, p]));
      for (const p of book.Projects) if (uuid(p.SyncId) && m.items[p.SyncId]) local.set(p.SyncId, await capture(p));
      if (n !== epoch || m !== remote || rev !== read().seq) return;
      for (const [k, r] of Object.entries(m.items)) {
        if (!uuid(k)) continue;
        const l = local.get(k);
        if (!r.plan) rowsOnly = true;
        if (!plans.has(k) && (!l || r.plan && l.plan !== r.plan && l.layout === r.layout)) need.push(k);
      }
      if (need.length && !m.active) {
        status('Открой Рядок 8.4 на ПК');
        return;
      }
      if (need.length) {
        if (incoming?.state === m) return;
        // 64 UUIDs plus headers fit the legacy encrypted plans request.
        const batch = need.slice(0, 64);
        const transfer = id();
        incoming = {
          state: m,
          transfer,
          need: batch,
          parts: [],
          got: 0
        };
        status('Получаю изделия с ПК…');
        clearTimeout(timeout);
        timeout = setTimeout(hello, 15000);
        await publish({
          kind: 'plans',
          session,
          rev: m.rev,
          transfer,
          need: batch
        });
        return;
      }
      for (const [k, p] of plans) {
        const snap = await capture(p),
          r = m.items[k];
        if (!same(snap, r) || r.plan && snap.plan !== r.plan) throw Error('План изменился');
        if (!local.has(k)) {
          book.Projects.push(structuredClone(p));
          local.set(k, snap);
          changed = true;
        }
      }
      if (!src.book) book.Selected = Math.max(0, book.Projects.findIndex(p => p.SyncId === m.active));
      if (!book.Projects.length) {
        status('На ПК нет изделий');
        return;
      }
      for (const p of book.Projects) {
        const k = p.SyncId,
          r = m.items[k];
        if (!uuid(k) || !r) continue;
        const l = local.get(k);
        const issue = {
          key: k,
          phone: l,
          pc: r,
          name: p.Name,
          parts: p.Parts.map(t => t.Name)
        };
        if (l.layout !== r.layout) {
          issues.push({
            ...issue,
            blocked: 'Разные этапы'
          });
          continue;
        }
        if (r.plan && l.plan !== r.plan) {
          const plan = plans.get(k),
            merged = mergePlan(p, plan, l);
          if (typeof merged === 'string') {
            issues.push({
              ...issue,
              blocked: merged
            });
            continue;
          }
          // An old baseline has no content version. Require consent in that case too.
          const cueChanged = p.Parts.some((t, i) => t.Accepted && cueAt(t, t.Accepted) !== cueAt(plan.Parts[i], t.Accepted));
          const confirmed = approved?.key === k && approved.phone.plan === l.plan && same(approved.phone, l) && approved.pc === r;
          if ((base[k]?.plan !== l.plan || cueChanged) && !confirmed) {
            issues.push({
              ...issue,
              plan: true,
              cueChanged
            });
            continue;
          }
          Object.assign(p, merged);
          changed = true;
          l.plan = r.plan;
          if (base[k]) base[k].plan = r.plan;
        }
        if (sent[k] && same(sent[k], r)) base[k] = r;
        const how = decide(base[k], l, r);
        shared++;
        if (how === 'ask') {
          issues.push(issue);
          continue;
        }
        const tempo=mergeTempos(l.tempo,r.tempo);
        const pushTempo=Object.hasOwn(r,'tempo') && JSON.stringify(tempo)!==JSON.stringify(r.tempo);
        const pullTempo=JSON.stringify(tempo)!==JSON.stringify(l.tempo);
        if(how==='receive'){
          apply(p,{...r,tempo});
          changed=true;
        }else if(pullTempo){
          setTempos(p,tempo);
          changed=true;
        }
        if(how!=='send') base[k]=r;
        if(pushTempo || how==='send') {
          const selected=how==='receive'?r:l;
          out[k]={...selected,tempo};
          if(!r.plan) delete out[k].plan;
        }

      }
      if (n !== epoch || m !== remote || rev !== read().seq) return;
      if (changed && !valid(book)) throw Error();
      if (changed || JSON.stringify(base) !== JSON.stringify(src.base || {})) commit(book, base, changed);
      conflicts = issues.sort((a, b) => Number(!!a.blocked) - Number(!!b.blocked));
      if (Object.keys(out).length) {
        sent = out;
        remote = null;
        status('Отправляю…');
        clearTimeout(timeout);
        timeout = setTimeout(() => {
          timeout = null;
          hello();
        }, 24000);
        await publish({
          kind: 'put',
          rev: m.rev,
          session,
          items: out
        });
      } else {
        sent = {};
        clearTimeout(heartbeat);
        if(!issues.length) heartbeat=setTimeout(()=>{
          if(n===epoch && active() && remote===m && !incoming && !partial && !conflicts.length) hello();
        },30000);
        const first = issues[0];
        status(first ? first.blocked || (first.plan ? 'Планы различаются' : 'Выбери прогресс') : !shared ? 'Нет общих изделий' : shared < book.Projects.length ? 'Часть синхронна' : rowsOnly ? 'Только ряды · обнови ПК' : 'Синхронно');
      }
    }).catch(e => {
      if (n === epoch) status(e.message === 'Редактирование' ? 'Закрой редактор' : 'Проверь копии');
    });
    return chain;
  }
  async function start() {
    stop();
    const code = localStorage.getItem('pair81');
    if (!code) {
      status('');
      return;
    }
    if (!active()) {
      status('Сохранено здесь');
      return;
    }
    const n = epoch;
    status(alternative ? 'Подключаюсь · shiftr.io' : 'Подключаюсь · EMQX');
    try {
      const c = await channel(code);
      if (n !== epoch) return;
      wire = c;
      probe = setTimeout(() => {
        if (n === epoch) retry('Сервер не ответил');
      }, 16000);
      ws = transport(c.topic, () => {
        if (n === epoch) {
          clearTimeout(probe);
          hello();
        }
      }, async text => {
        if (n !== epoch) return;
        try {
          let m = await c.open(text);
          if (n !== epoch) return;
          if (m.kind === 'hello' && m.session === session && waiting) {
            status(alternative ? 'Жду ПК · shiftr.io' : 'Жду ПК · EMQX');
            return;
          }
          if (m.kind === 'statePart') {
            m = receiveStatePart(m);
            if (!m) return;
          }
          if (m.kind === 'plan') return receivePlan(m);
          if (m.kind === 'ready') return hello();
          if (m.kind !== 'state' || m.session !== session || !m.items || !Number.isSafeInteger(m.seq) || m.seq <= seen || m.seq < partial?.order || !m.rev) return;
          if (Object.keys(m.items).length > 500) {
            stop();
            status('Слишком много изделий');
            return;
          }
          attempt = 0;
          clearTimeout(echo);
          clearTimeout(timeout);
          timeout = null;
          waiting = false;
          partial = incoming = null;
          seen = m.seq;
          delete m.plans;
          remote = m;
          run();
        } catch {}
      }, () => {
        if (n === epoch) retry(alternative ? 'Нет связи · shiftr.io' : 'Нет связи · EMQX');
      }, alternative);
    } catch {
      if (n === epoch) retry();
    }
  }
  async function choose(issue, mine) {
    const src = read(),
      p = src.book.Projects.find(q => q.SyncId === issue.key);
    const l = p && (await capture(p));
    if (!l || issue.blocked || src.seq !== read().seq || l.plan !== issue.phone.plan || !same(l, issue.phone) || remote?.items[issue.key] !== issue.pc || !conflicts.includes(issue)) throw Error('Данные изменились, открой настройки заново');
    if (issue.plan) return mine ? undefined : run(issue);
    const base = {
      ...src.base,
      [issue.key]: mine ? issue.pc : l
    };
    commit(src.book, base, false);
    await run();
  }
  return {
    start,
    stop,
    schedule,
    choose,
    issue: () => conflicts[0]
  };
}

