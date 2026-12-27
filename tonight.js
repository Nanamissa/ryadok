export function legacy(p) {
  return !p.Parts.some(t => t.Rule) && p.Parts.some(t => t.Key === 'back') && p.Parts.some(t => t.Key === 'front') && p.Parts.some(t => t.Initial === 77 && t.Expected === 119) && p.Parts.some(t => t.Expected === 278);
}
export function legacyRule(t) {
  if (t.Key === 'back') return {
    MinRows: 18,
    FinishOn: 'odd'
  };
  if (t.Key === 'front') return {
    RowsFrom: 'back',
    Offset: -17
  };
}
export function legacySkip(p) {
  const next = p.Parts[p.Selected + 1];
  if (next?.Goal !== 13 || next.Initial !== 278) return -1;
  const hem = p.Parts.findIndex((t, i) => i > p.Selected && t.Initial === 278 && t.Expected === 272);
  if (hem < 0) throw Error('Выбери нижнюю планку через «План».');
  return hem;
}
