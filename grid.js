import { current, ended, stats, row } from './core.js';
import { $ } from './ui.js';
export function paintGrid(book, viewer, body) {
  if (!viewer || !$('#readrow')) return;
  let [, t] = current(book),
    {
      at,
      pause
    } = stats(t);
  $('#readrow').textContent = (ended(t) ? 'Готово · ' : 'Ряд ') + at;
  let b = body.querySelector('[data-a=plus],[data-a=confirm]');
  b.dataset.a = pause ? 'confirm' : 'plus';
  b.setAttribute('aria-label', pause ? 'Дальше' : 'Отметить ряд провязанным');
  b.textContent = pause ? 'Дальше' : '+';
  b.disabled = ended(t);
  let g = t.Grid,
    canvas = $('#canvas'),
    band = $('#canvas i');
  if (!band) return;
  canvas.style.width = viewer.scale * 100 + '%';
  band.hidden = true;
  if (!g || g.Page !== viewer.num || at < g.First || ended(t) || !g.Loop && at - g.First >= g.Rows) return;
  let i = (at - g.First) % g.Rows;
  $('#readrow').textContent += ' · ' + (i + 1) + '/' + g.Rows + (g.Round || (at - g.First) % 2 === 0 ? ' ←' : ' →');
  Object.assign(band.style, {
    left: g.X * 100 + '%',
    width: g.W * 100 + '%',
    top: 100 * (g.Y + g.H * (g.Top ? i : g.Rows - i - 1) / g.Rows) + '%',
    height: 100 * g.H / g.Rows + '%'
  });
  band.hidden = false;
  requestAnimationFrame(() => band.scrollIntoView({
    block: 'nearest',
    inline: 'nearest'
  }));
}
export function mark(t, viewer, form, showDoc, problem) {
  const c = $('#canvas'),
    band = $('#canvas i');
  $('#problem').textContent = 'Проведи по диагонали сетки, от угла до угла.';
  c.style.touchAction = 'none';
  c.oncontextmenu = e => e.preventDefault();
  function point(e) {
    let r = c.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  }
  c.onpointerdown = e => {
    e.preventDefault();
    c.setPointerCapture(e.pointerId);
    let [x, y] = point(e),
      r;
    c.onpointermove = v => {
      let [a, b] = point(v);
      r = {
        X: Math.min(a, x),
        Y: Math.min(b, y),
        W: Math.abs(a - x),
        H: Math.abs(b - y)
      };
      band.hidden = false;
      Object.assign(band.style, {
        left: r.X * 100 + '%',
        top: r.Y * 100 + '%',
        width: r.W * 100 + '%',
        height: r.H * 100 + '%'
      });
    };
    c.onpointerup = () => {
      c.onpointermove = null;
      if (!r || r.W < .02 || r.H < .02) return;
      let num = viewer.num;
      form('Разметка', [['Строк в сетке', 12, 'number', 1, 1000], ['Начать с ряда', row(t), 'number']], (Rows, First) => {
        t.Grid = {
          ...r,
          Rows,
          First,
          Page: num,
          Loop: $('#loop').checked,
          Top: $('#top').checked,
          Round: $('#round').checked
        };
        setTimeout(() => showDoc(num).catch(problem), 50);
      });
      $('#form button').insertAdjacentHTML('beforebegin', '<label><input id="loop" type="checkbox" checked> Повторять</label><label><input type="checkbox" id="top"> Сверху вниз</label><label><input type="checkbox" id="round"> По кругу</label>');
    };
  };
}
