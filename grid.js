import { current, ended, stats, row } from './core.js';
import { $ } from './ui.js';
export function paintGrid(book, viewer, body) {
  if (!viewer || !$('#readrow')) return;
  let [p, t] = current(book),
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
  const strip = $('#jac');
  if (strip) strip.hidden = true;
  band.hidden = true;
  band.replaceChildren();
  const repeat = $('#canvas .rapport');
  repeat.hidden = true;
  canvas.style.overflow = 'hidden';
  band.style.boxShadow = '0 0 0 100vmax rgba(27,18,24,' + ((p.Shade ?? 45)/100) + ')';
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
  if (strip && Number.isInteger(g.Columns) && g.Columns > 0 && g.Columns <= 1000)
    jacquard(strip,viewer,g,i,t.Row);
  if (g.RepeatRows > 0) {
    const start = Math.floor(i / g.RepeatRows) * g.RepeatRows;
    const length = Math.min(g.RepeatRows, g.Rows - start);
    Object.assign(repeat.style, {
      left: band.style.left, width: band.style.width,
      top: 100 * (g.Y + g.H * (g.Top ? start : g.Rows-start-length) / g.Rows) + '%',
      height: 100 * g.H * length / g.Rows + '%'
    });
    repeat.hidden = false;
  }
  if (p.FollowRow !== false) requestAnimationFrame(() => (band.firstElementChild || band).scrollIntoView({
    block: 'nearest',
    inline: 'nearest'
  }));
}
export function mark(t, viewer, form, showDoc, problem) {
  if ($('#jac')) $('#jac').hidden = true;
  const c = $('#canvas'),
    band = $('#canvas i');
  $('#problem').textContent = 'Проведи по диагонали сетки, от угла до угла.';
  band.replaceChildren();
  band.style.boxShadow = 'none';
  $('#canvas .rapport').hidden = true;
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
      form('Разметка', [['Строк в сетке', 12, 'number', 1, 1000], ['Начать с ряда', row(t), 'number'], ['Раппорт, рядов (0 — нет)',0,'number',0,1000]], (Rows, First, RepeatRows) => {
        if (t.Grid) (t.OtherGrids ??= []).push(t.Grid);
        t.Grid = {
          ...r,
          Rows,
          First,
          RepeatRows: Math.min(Rows,RepeatRows),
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

const distance = (a,b) => Math.max(...a.map((v,k)=>Math.abs(v-b[k])));
export function readRuns(g,i,back,pixel) {
  const n = g.Columns, y = g.Top ? i : g.Rows-1-i;
  let colors = Array.from({length:n},(_,x)=>pixel(back ? x : n-1-x,y));
  if (g.DoubleKnit) {
    const a = colors[0];
    let b = a;
    // Include other rows for solid stripes.
    for (let r=0;r<g.Rows;r+=Math.max(1,Math.floor(g.Rows/100)))
      for (let x=0;x<n;x+=Math.max(1,Math.floor(n/100))) {
        const c = pixel(x,r);
        if (distance(c,a)>distance(b,a)) b=c;
      }
    for (const c of colors) if (distance(c,a)>distance(b,a)) b=c;
    if (distance(a,b)<45) return [];
    colors = colors.map(c => (distance(c,a)<=distance(c,b)) !== back ? a : b);
    colors.other = c => c===a ? b : a;
  }
  const runs=[];
  colors.forEach((c,x)=>{
    const last=runs.at(-1);
    if (last && distance(last.c,c)<45) last.end++;
    else runs.push({start:x,end:x+1,c,other:colors.other?.(c)});
  });
  return runs;
}
function jacquard(strip,view,g,i,row) {
  const src = $('#canvas canvas, #canvas img');
  if (!src || src.tagName==='IMG' && !src.naturalWidth) return;
  const back = !g.Round && (row+1-g.First)%2===1;
  if (view.sample !== src) {
    const tmp=document.createElement('canvas');
    const w=tmp.width=src.naturalWidth||src.width, h=tmp.height=src.naturalHeight||src.height;
    const ctx=tmp.getContext('2d');
    ctx.fillStyle='white';
    ctx.fillRect(0,0,w,h);
    ctx.drawImage(src,0,0);
    const data=ctx.getImageData(0,0,w,h).data;
    view.sample=src;
    view.pixel=(x,y)=>{
      const u=Math.floor((g.X+g.W*(x+.5)/g.Columns)*w);
      const v=Math.floor((g.Y+g.H*(y+.5)/g.Rows)*h);
      const k=(v*w+u)*4;
      return [data[k],data[k+1],data[k+2]];
    };
  }
  strip.hidden=false;
  const runs=readRuns(g,i,back,view.pixel);
  if (!runs.length) {
    strip.textContent='Не удалось различить два цвета. Проверь разметку.';
    return;
  }
  const j=Math.max(0,runs.findIndex(r=>r.end>(g.StitchRow===row ? g.Stitch : 0)));
  const r=runs[j], n=g.Columns;
  const chip=c=>'<span style="background:rgb('+c.join(',')+')"></span>';
  const move=(pos,label,cls='')=>'<button class="'+cls+'" data-a="jacMove" data-i="'+(pos??0)+'" '+(pos==null?'disabled':'')+'>'+label+'</button>';
  const cells=[];
  for(let k=Math.max(0,j-3);k<=Math.min(runs.length-1,j+3);k++){
    const run=runs[k];
    cells.push(move(run.start,chip(run.c)+(run.end-run.start),k===j?'active':''));
  }
  const x=back?r.start:n-r.end;
  $('#canvas i').innerHTML='<em style="left:'+100*x/n+'%;width:'+100*(r.end-r.start)/n+'%"></em>';
  strip.innerHTML='<div class="yarns">'+(back?cells:cells.reverse()).join('')+'</div>'+
    '<div class="line">'+move(runs[j-1]?.start,'Назад')+'<strong>'+
    (back?'→ ':'← ')+(g.DoubleKnit?'Пар':'Петель')+' × '+(r.end-r.start)+'<br>'+
    (r.other?'лиц. '+chip(r.c)+' изн. '+chip(r.other):chip(r.c))+
    ' '+(r.start+1)+'–'+r.end+' / '+n+'</strong>'+move(runs[j+1]?.start,'Далее','wine')+'</div>';
  const list=strip.firstElementChild, active=list.querySelector('.active');
  list.scrollLeft=active.offsetLeft+(active.offsetWidth-list.clientWidth)/2;
}
