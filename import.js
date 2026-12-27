import {validCharts} from './jacquard.js';
import { part, project } from './model.js';
const attr = (e, k) => e.getAttribute(k) ?? '';
function req(e, k, max) {
  const v = attr(e, k).trim();
  if (!v || v.length > max) throw Error('Проверь поле ' + k);
  return v;
}
function num(e, k, min = 0, max = 999999) {
  const v = req(e, k, 10);
  if (!/^[+-]?[0-9]+$/.test(v) || +v < min || +v > max) throw Error('Недопустимое число в поле ' + k);
  return +v;
}
function schema(e, name, attrs, children = false) {
  if (e.tagName !== name || e.namespaceURI || [...e.attributes].some(a => !attrs.split(' ').includes(a.name)) || !children && e.children.length || [...e.childNodes].some(n => [3, 4].includes(n.nodeType) && n.data.trim())) throw Error('Неизвестное поле или раздел в ' + e.tagName);
}
const extra = 'rowsFrom offset minRows finishOn skipTo';
function rule(e, t) {
  const has = k => e.hasAttribute(k);
  if (!extra.split(' ').some(has)) return;
  const r = t.Rule = {};
  if (has('rowsFrom')) r.RowsFrom = req(e, 'rowsFrom', 40);
  if (has('offset')) r.Offset = num(e, 'offset', -999999);
  if (has('minRows')) r.MinRows = num(e, 'minRows', 1);
  if (has('finishOn')) r.FinishOn = req(e, 'finishOn', 4);
  if (has('skipTo')) r.SkipTo = req(e, 'skipTo', 40);
  if (t.Goal || has('offset') && !r.RowsFrom || r.RowsFrom && (r.MinRows || r.FinishOn || r.SkipTo) || r.FinishOn && !['odd', 'even'].includes(r.FinishOn)) throw Error('Проверь правила этапа ' + t.Name);
}
function links(parts) {
  if (!parts.some(t => t.Rule)) return;
  const keys = new Map();
  parts.forEach(({
    Key: k
  }, i) => {
    if (k == null) return;
    if (!k || k.trim() !== k || k.length > 40 || keys.has(k)) throw Error('Проверь ключи этапов');
    keys.set(k, i);
  });
  parts.forEach(({
    Rule: r
  }, i) => {
    if (r?.RowsFrom && !(keys.get(r.RowsFrom) < i) || r?.SkipTo && !(keys.get(r.SkipTo) > i + 1)) throw Error('Проверь ссылки между этапами');
  });
}
export function parsePlan(raw) {
  if (raw.length > 512000 || raw.includes('<!DOCTYPE')) throw Error('Проверь размер и формат XML');
  const xml = new DOMParser().parseFromString(raw, 'application/xml'),
    root = xml.documentElement;
  if (xml.doctype || xml.querySelector('parsererror')) throw Error('Ошибка XML');
  schema(root, 'ryadok', 'version name', true);
  const version = num(root, 'version', 1, 3),
    p = project(req(root, 'name', 40)),
    names = new Set();
  if (!root.children.length || root.children.length > 150) throw Error('Нужно от 1 до 150 этапов.');
  p.Parts = Array.from(root.children, e => {
    schema(e, 'part', 'name rows start end page note manual key' + (version >= 2 ? ' ' + extra : ''), true);
    const t = {
      ...part(req(e, 'name', 40)),
      Key: e.getAttribute('key'),
      Note: req(e, 'note', 3000),
      Page: req(e, 'page', 20),
      Initial: num(e, 'start', 0, 99999),
      Expected: num(e, 'end', 0, 99999),
      Goal: num(e, 'rows'),
      Manual: !!num(e, 'manual', 0, 1)
    };
    if (names.has(t.Name.toUpperCase())) throw Error('Дублируется этап ' + t.Name);
    names.add(t.Name.toUpperCase());
    if (!t.Goal && !t.Manual) throw Error(t.Name + ' — нужен ручной контроль длины.');
    rule(e, t);
    let changes = new Map(),
      count = 0;
    for (let a of e.children) {
      if (version===3 && a.tagName==='chart') {
        schema(a,'chart','name first last repeat double round reverse palette cells');
        (t.Charts??=[]).push({
          Name:req(a,'name',40),First:num(a,'first',1),Last:num(a,'last',1,t.Goal||999999),
          Repeat:num(a,'repeat',1,1000),DoubleKnit:!!num(a,'double',0,1),
          Round:!!num(a,'round',0,1),Reverse:!!num(a,'reverse',0,1),
          Palette:req(a,'palette',1200),Cells:req(a,'cells',512000)
        });
        continue;
      }
      if (a.tagName === 'cue') {
        schema(a, 'cue', 'at title amount how pause');
        if (attr(a, 'how').length > 46) throw Error('Проверь поле how');
        let At = num(a, 'at', 1);
        if (At > (t.Goal || 999999) || t.Steps.some(c => c.At === At)) throw Error('Проверь проходы');
        t.Steps.push({
          At,
          Title: req(a, 'title', 26),
          Amount: req(a, 'amount', 32),
          How: attr(a, 'how'),
          Pause: !!num(a, 'pause', 0, 1)
        });
        continue;
      }
      schema(a, 'action', 'name first every times delta');
      let c = {
        Name: req(a, 'name', 32),
        First: num(a, 'first', 1),
        Every: num(a, 'every', 1),
        Times: num(a, 'times', 1, 9999),
        Delta: num(a, 'delta', -99999, 99999),
        Locked: true
      };
      if ((count += c.Times) > 10000 || c.First + c.Every * (c.Times - 1) > (t.Goal || 999999)) throw Error('Проверь повторы');
      for (let j = 0; j < c.Times; j++) {
        let i = c.First + j * c.Every;
        changes.set(i, (changes.get(i) || 0) + c.Delta);
      }
      t.Cycles.push(c);
    }
    let sum = t.Initial;
    for (let [, v] of [...changes].sort((a, b) => a[0] - b[0])) {
      sum += v;
      if (sum < 0 || sum > 99999) throw Error('Ошибка петель');
    }
    if (sum !== t.Expected) throw Error('Петли не сходятся · ' + t.Name);
    if (!validCharts(t)) throw Error('Проверь цвета, ширину и ряды жаккарда');
    return t;
  });
  links(p.Parts);
  return p;
}
