import {row} from './model.js';
export { $, esc, btn };
const $ = s => document.querySelector(s),
  esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[c]);
const btn = (a, t, c = 'wide', i = '', projectId) => '<button' +
  (projectId ? ' data-project="' + esc(projectId) + '"' : '') +
  (a === 'minus' ? ' aria-label="На ряд назад"' : a === 'plus' ? ' aria-label="Отметить ряд провязанным"' : '') + ' class="' + c + '" data-a="' + a + '" data-i="' + i + '">' + t + '</button>';

export function projectList(book, archive) {
  const projects = book?.Projects || [];
  const done = projects.filter(q => q.Completed).length;
  const tabs = '<div class="project-tabs">' +
    btn('list', 'В работе · ' + (projects.length - done), archive ? 'plain' : 'wine') +
    btn('archive', 'Завершённые · ' + done, archive ? 'wine' : 'plain') + '</div>';
  const entries = projects.map((q, i) => {
    if (!!q.Completed !== archive) return '';
    const t = q.Parts[q.Selected], active = i === book.Selected;
    const entry = btn('pick', esc(q.Name) + '<small>' + esc(t.Name) + ' · ряд ' + row(t) + '</small>',
      'entry wide ' + (active ? 'active' : ''), i, q.SyncId);
    if (archive) return entry + btn('resumeProject', 'Вернуть в работу', 'wide mint', i, q.SyncId);
    return entry + (active ? btn('finishProject', 'Завершить изделие', 'wide mint', i, q.SyncId) : '');
  }).join('');
  return tabs + (entries || '<p>' + (archive ? 'Завершённых изделий пока нет' : 'Нет изделий в работе') + '</p>');
}
