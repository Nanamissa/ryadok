export { $, esc, btn };
const $ = s => document.querySelector(s),
  esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[c]);
const btn = (a, t, c = 'wide', i = '') => '<button' +
  (a === 'minus' ? ' aria-label="На ряд назад"' : a === 'plus' ? ' aria-label="Отметить ряд провязанным"' : '') + ' class="' + c + '" data-a="' + a + '" data-i="' + i + '">' + t + '</button>';
