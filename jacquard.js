// Rows are stored in knitting order, each viewed from the front, left to right.
export function validCharts(t) {
  if (t.Charts == null) return true;
  let end = 0;
  return Array.isArray(t.Charts) && t.Charts.length <= 150 && t.Charts.every(c => {
    if (!c || typeof c.Name !== 'string' || !c.Name.trim() || c.Name.length>40 ||
        ![c.First,c.Last,c.Repeat].every(Number.isInteger) || c.First<=end || c.Last<c.First ||
        c.Last>999999 || c.Repeat<1 || c.Repeat>1000 ||
        ![c.DoubleKnit,c.Round,c.Reverse].every(x=>typeof x==='boolean') ||
        typeof c.Palette!=='string' || c.Palette.length>1200 ||
        typeof c.Cells!=='string' || c.Cells.length>512000) return false;
    end=c.Last;
    const palette=c.Palette.split('|'), rows=c.Cells.split('/');
    return palette.length>=2 && palette.length<=(c.DoubleKnit?2:26) &&
      palette.every(s=>/^#[0-9a-f]{6}:[^|:]{1,32}$/i.test(s) && s.slice(8).trim()) &&
      rows.length<=c.Last-c.First+1 && rows[0].length*c.Repeat<=1000 &&
      rows.every(s=>s.length===rows[0].length && /^[A-Z]+$/.test(s) &&
        [...s].every(x=>x.charCodeAt(0)-65<palette.length));
  });
}
export function lineFor(t,at=t.Row+1) {
  const c=t.Charts?.find(c=>c.First<=at && at<=c.Last);
  if (!c) return null;
  const rows=c.Cells.split('/'), offset=at-c.First, index=offset%rows.length;
  const back=c.Reverse!==(!c.Round && offset%2===1);
  const yarns=c.Palette.split('|').map(s=>({hex:s.slice(0,7),name:s.slice(8)}));
  const raw=rows[index].repeat(c.Repeat), n=raw.length, runs=[];
  for(let k=0;k<n;k++){
    const x=back?k:n-1-k, code=raw.charCodeAt(x)-65;
    const id=c.DoubleKnit && back?1-code:code;
    if(runs.at(-1)?.id===id) runs.at(-1).end++;
    else runs.push({id,start:k,end:k+1});
  }
  const pos=t.ChartRow===at && Number.isInteger(t.ChartGroup) && runs[t.ChartGroup]?t.ChartGroup:0;
  const r=runs[pos], count=r.end-r.start, front=yarns[r.id], rear=c.DoubleKnit?yarns[1-r.id]:null;
  const speech=rear?'Пар '+count+'. Лицевая '+front.name+', изнаночная '+rear.name:front.name+', '+count;
  return {c,rows,index,back,yarns,n,runs,pos,r,count,front,rear,speech};
}

export function rowSummary(line,spoken=false) {
  const keys=line.yarns.map(y=>y.name[0].toUpperCase());
  if(new Set(keys).size!==keys.length) keys.forEach((_,i)=>keys[i]=String.fromCharCode(65+i));
  const tokens=line.runs.map(r=>(r.end-r.start)+(spoken?' '+line.yarns[r.id].name:keys[r.id]));
  const blocks=[];
  for(let i=0;i<tokens.length;){
    let reps=1;
    while(i+2*reps+1<tokens.length && tokens[i]===tokens[i+2*reps] && tokens[i+1]===tokens[i+2*reps+1]) reps++;
    if(reps>=3){
      blocks.push(spoken?'Повторить '+reps+' раз. '+tokens[i]+', '+tokens[i+1]+'. Конец повтора':
        '('+tokens[line.back?i:i+1]+' '+tokens[line.back?i+1:i]+')×'+reps);
      i+=2*reps;
    }else blocks.push(tokens[i++]);
  }
  return {blocks,text:blocks.join(spoken?'. ':'  '),keys};
}
export function chartPanel(line,esc,btn,zoom,whole,controls="",paced=false) {
  const {c,rows,index,back,yarns,n,runs,pos,r,count,front,rear}=line;
  const left=back?r.start:n-r.end;
  const swatch=y=>'<i style="background:'+y.hex+'"></i>'+esc(y.name);
  const labels=rear?'Лиц. '+swatch(front)+' · Изн. '+swatch(rear):swatch(front);
  let grid='';
  for(let y=Math.min(index+2,rows.length-1);y>=Math.max(index-2,0);y--){
    let cells='';
    for(let x=0;x<n;x++){
      const code=rows[y].charCodeAt(x%rows[y].length)-65;
      cells+='<i style="background:'+yarns[code].hex+'"></i>';
    }
    const highlight=whole?'':y===index?'<b style="left:'+left*zoom+'px;width:'+count*zoom+'px"></b>':'';
    const arrow=y===index?'<span class="rowStart '+(back?'left':'right')+'" aria-label="'+(back?'Начало слева':'Начало справа')+'">'+(back?'→':'←')+'</span>':'';
    grid+='<div class="'+(y===index?'focus':'')+'">'+arrow+cells+highlight+'</div>';
  }
  if(whole){
    const summary=rowSummary(line);
    return '<section id="chart86" class="whole" style="--cols:'+n+'">'+
      '<strong>'+esc(c.Name)+' · '+(index+1)+'/'+rows.length+'</strong>'+
      '<small>Схема с лица · '+(back?'ИС →':'ЛС ←')+(c.Round?' · по кругу':'')+'</small>'+
      '<div class="fabric">'+grid+'</div>'+
      '<small>'+yarns.map((y,i)=>esc(summary.keys[i])+' — '+esc(y.name)).join(' · ')+'</small>'+
      '<div class="sequence '+(back?'':'fromRight')+'" aria-live="polite"><span>'+(back?'→':'←')+'</span>'+
      summary.blocks.map(b=>'<span>'+esc(b)+'</span>').join('')+'</div>'+
      '<small>'+(rear?'Пар × '+n+' · указан цвет лицевой, изнаночная другим цветом':'Петель × '+n+' · в порядке вязания')+'</small>'+
      '<div class="line">'+btn('chartMode','По группам','mint')+(paced?'':btn('chartSay','Слушать ряд','plain'))+'</div>'+controls+'</section>';
  }
  return '<section id="chart86" style="--cell:'+zoom+'px">'+
    '<div class="line"><strong>'+esc(c.Name)+' · '+(index+1)+'/'+rows.length+'</strong>'+
    btn('chartMode','Весь ряд','plain')+btn('zoomChart','−','mint',-4)+btn('zoomChart','＋','mint',4)+'</div>'+
    '<small>Схема с лица · '+(back?'ИС →':'ЛС ←')+(c.Round?' · по кругу':'')+
    (c.Repeat>1?' · × '+c.Repeat:'')+'</small>'+
    '<div class="fabric">'+grid+'</div>'+
    '<div aria-live="polite"><strong>'+labels+'</strong><br>'+
    (rear?'Пар':'Петель')+' × '+count+' · '+(r.start+1)+'–'+r.end+' из '+n+'</div>'+
    '<div class="line">'+btn('chartStep','Назад','mint',-1)+btn('chartSay','Слушать','plain')+
    btn('chartStep','Дальше','wine',1)+'</div>'+
    '<small>Группа '+(pos+1)+' из '+runs.length+(pos===runs.length-1?' · закончи ряд кнопкой «+»':'')+'</small></section>';
}
