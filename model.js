import {validCharts} from './jacquard.js';
export const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0')).join('');
export function part(name) {
  return {
    Name: name,
    Row: 0,
    Accepted: 0,
    Goal: 0,
    Initial: 0,
    Expected: 0,
    Cycles: [],
    Steps: [],
    Manual: false,
    Finished: false,
    ReturnToPrevious: false
  };
}
export function project(name, detail = 'Корпус') {
  return {
    SyncId: id(),
    Pages: [],
    Name: name,
    Selected: 0,
    Parts: [part(detail)],
    LastPage: 1,
    Upgraded: true
  };
}
export function current(b) {
  let p = b?.Projects[b.Selected];
  return [p, p?.Parts[p.Selected]];
}
export const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
export function valid(b) {
  if (!b || !Array.isArray(b.Projects) || !b.Projects[b.Selected] || b.Projects.length > 500) return false;
  return b.Projects.every(p => p && (!p.Asset || uuid(p.Asset)) && (!p.Pages || Array.isArray(p.Pages) && p.Pages.every(uuid)) && typeof p.Name === 'string' && Array.isArray(p.Parts) && p.Parts[p.Selected] && p.Parts.length <= 500 && p.Parts.every(t => t && validCharts(t) && typeof t.Name === 'string' && Number.isInteger(t.Initial ?? 0) && [t.Row, t.Goal].every(x => Number.isInteger(x) && x >= 0 && x <= 999999) && Array.isArray(t.Steps) && t.Steps.every(c => c && Number.isInteger(c.At) && c.At > 0) && Array.isArray(t.Cycles) && t.Cycles.every(c => c && Number.isInteger(c.Delta ?? 0) && [c.First, c.Every, c.Times].every(k => Number.isInteger(k) && k > 0 && k <= 999999))));
}
export const done = (c, r) => r < c.First ? 0 : Math.min(c.Times, 1 + Math.floor((r - c.First) / c.Every));
export const next = (c, r) => c.First + done(c, r) * c.Every;
export const ended = t => t.Finished || t.Row >= (t.Goal || 999999);
export const row = t => t.Row + Number(!ended(t));
export function stats(t) {
  const at = row(t),
    live = t.Cycles.reduce((a, c) => a + (c.Locked ? done(c, t.Row) * c.Delta : 0), t.Initial);
  const active = t.Cycles.filter(c => done(c, t.Row) < c.Times).sort((a, b) => next(a, t.Row) - next(b, t.Row));
  const now = active.filter(c => !ended(t) && next(c, t.Row) === at),
    after = now.reduce((n, c) => n + (c.Locked ? c.Delta : 0), live);
  const cue = ended(t) ? null : t.Steps.find(c => c.At === at),
    pause = cue?.Pause && t.Accepted !== at;
  let msg = '';
  return {
    at,
    live,
    after,
    active,
    now,
    cue,
    pause,
    msg
  };
}
