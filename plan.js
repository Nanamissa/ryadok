import { stats, ended, id } from './model.js';
import { legacy, legacyRule, legacySkip } from './tonight.js';
function allowed(t, r) {
  return t.Row > 0 && t.Row >= (r?.MinRows || 0) && (!r?.FinishOn || t.Row % 2 === (r.FinishOn === 'odd' ? 1 : 0));
}
export function adjust(p) {
  const rule = legacy(p) ? legacyRule : t => t.Rule;
  for (const t of p.Parts) {
    const r = rule(t);
    if (!r?.RowsFrom) continue;
    const from = p.Parts.find(x => x.Key === r.RowsFrom);
    const goal = from?.Row + (r.Offset || 0);
    t.Goal = goal > 0 && goal <= 999999 && goal >= t.Row && allowed(from, rule(from)) ? goal : 0;
  }
}
export function finishChoice(p) {
  const t = p.Parts[p.Selected],
    old = legacy(p),
    r = old ? legacyRule(t) : t.Rule;
  if (t.Finished) return -1;
  if (t.Goal || !t.Row || stats(t).pause) throw Error('Сначала отметь ряд и подтверди подсказки.');
  if (!allowed(t, r)) throw Error('Нужно минимум ' + (r.MinRows || 1) + ' р.' + (!r.FinishOn ? '' : r.FinishOn === 'odd' ? ' Закончи на нечётном ряду.' : ' Закончи на чётном ряду.'));
  if (old) return legacySkip(p);
  if (!r?.SkipTo) return -1;
  const skip = p.Parts.findIndex(x => x.Key === r.SkipTo);
  if (skip <= p.Selected + 1) throw Error('Проверь ссылку skipTo.');
  return skip;
}
export function finish(p, skip = false) {
  const target = finishChoice(p),
    t = p.Parts[p.Selected];
  if (t.Finished) t.Finished = false;else if (!p.Parts[p.Selected + 1]?.Note) t.Finished = true;else {
    p.Selected = skip && target >= 0 ? target : p.Selected + 1;
    p.Parts[p.Selected].ReturnToPrevious = false;
  }
}
export function trackRow(p, oldPart, oldRow, increment) {
  const part=p.Selected, row=p.Parts[part].Row;
  if (part===oldPart && oldRow===row) return;
  const token=()=>id().replaceAll('-', '');
  if (!increment || part!==oldPart || row!==oldRow+1) {
    p.RowTrail=[part,row,token()].join(':');
    return;
  }
  const trail=(p.RowTrail ?? '').split(':');
  if (trail.length<3 || +trail[0]!==part || +trail[1]!==oldRow-trail.length+3)
    p.RowTrail=[part,oldRow,p.RowTrail==null?'start':token()].join(':');
  else if (trail.length>=67) p.RowTrail=[part,oldRow,trail.at(-1)].join(':');
  p.RowTrail+=':'+token();
}

export function step(p, delta) {
  if (![-1, 1, 2].includes(delta)) return false;
  const t = p.Parts[p.Selected],
    s = stats(t);
  if (delta === -1 && t.Row === 0) {
    const before = p.Parts[p.Selected - 1];
    if (!t.ReturnToPrevious || !before?.Goal || before.Row !== before.Goal) return false;
    t.ReturnToPrevious = false;
    p.Selected--;
    before.Row--;
    if(before.Charts?.length) before.ChartGroup=before.ChartRow=0;
    before.Accepted = 0;
    adjust(p);
    return true;
  }
  if (delta === 1 && (s.pause || ended(t))) return false;
  if (delta === 2) {
    if (!s.pause) return false;
    t.Accepted = s.at;
    return true;
  }
  t.Row += delta;
  if(t.Charts?.length) t.ChartGroup=t.ChartRow=0;
  t.Accepted = 0;
  t.Finished = false;
  adjust(p);
  const u = p.Parts[p.Selected + 1];
  if (delta > 0 && t.Note && t.Goal && t.Row === t.Goal && u?.Note) {
    u.ReturnToPrevious = u.Row === 0;
    p.Selected++;
  }
  return true;
}
export function events(p, changed = false) {
  const t = p.Parts[p.Selected],
    s = stats(t),
    nextPart = p.Parts[p.Selected + 1],
    list = [];
  if (ended(t)) return list;
  const title = s.cue?.Title || '';
  if (s.pause || changed || s.cue && !t.Steps.some(c => c.At === s.at - 1 && c.Title === title)) {
    const name = title || t.Name;
    if (!s.cue?.Pause || s.pause || changed) list.push(['tech', (changed ? 'Новый этап. ' : '') + name + (s.cue?.Amount ? '. ' + s.cue.Amount : '') + (s.pause ? '. Проверь инструкцию и нажми «Дальше».' : '')]);
  }
  if (s.now.length) list.push(['inc', 'Ряд ' + s.at + '. ' + s.now.map(c => c.Name).join('. ')]);
  const upcoming = t.Steps.find(c => c.At === s.at + 1);
  if (s.at === t.Goal && t.Note && nextPart?.Note) list.push(['early', 'После этого ряда — ' + nextPart.Name]);else if (upcoming && (upcoming.Pause || !s.cue && upcoming.Title)) list.push(['early', 'Следующий ряд — ' + upcoming.Title]);
  return list;
}
