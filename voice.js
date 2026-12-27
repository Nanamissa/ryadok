const words = ['мяу', 'минус ряд', 'дальше', 'плюс ряд'],
  actions = [1, -1, 2, 1];
let generation = 0,
  ctx,
  stream,
  loop,
  source;
export function stop() {
  generation++;
  cancelAnimationFrame(loop);
  stream?.getTracks().forEach(x => x.stop());
  stream = null;
  source?.disconnect();
  source = null;
  ctx?.close().catch(() => {});
  ctx = null;
}
function envelope(v) {
  const a = v.map((w,i) => 2*w + (v[i-1] ?? w) + (v[i+1] ?? w));
  const norm = Math.hypot(...a) || 1;
  return a.map(w => w/norm);
}
function dist(x, y) {
  const sx=x.map(envelope), sy=y.map(envelope);
  let a = Array(y.length + 1).fill(1e6);
  a[0] = 0;
  for (const [k,v] of x.entries()) {
    const b = [1e6];
    for (let j = 0; j < y.length; j++) {
      let q = 1;
      for (let i = 0; i < v.length; i++) q -= .6*v[i]*y[j][i] + .4*sx[k][i]*sy[j][i];
      b.push(q + Math.min(a[j], a[j + 1] + .09, b[j] + .09));
    }
    a = b;
  }
  return (a[y.length] + Math.abs(x.length - y.length) * .16) / Math.max(x.length, y.length);
}
function directionScore(x, samples) {
  const first=v=>v.slice(0,Math.ceil(v.length/2));
  const [a,b]=samples.map(y=>.45*dist(x,y)+.55*dist(first(x),first(y))+
    .22*Math.min(.35,Math.abs(x.length-y.length)/Math.max(x.length,y.length))).sort((a,b)=>a-b);
  return a+.2*Math.min(.10,b-a);
}
function recognize(x, refs) {
  const scores = words.slice(0,refs.length/3).map((_, i) => {
    const [a, b] = refs.slice(i * 3, i * 3 + 3).map(y => dist(x, y)).sort((a, b) => a - b);
    return {
      word: words[i], nearest: a,
      score: .7*a + .3*b,
      action: actions[i]
    };
  });
  if (scores.length===4) {
    const [meow,minus,next,plus]=scores;
    const best=Math.min(plus.score,minus.score);
    if (best<.36 && Math.abs(plus.score-minus.score)<.14 && Math.min(meow.score,next.score)-best>.08) {
      const up=directionScore(x,refs.slice(9)), down=directionScore(x,refs.slice(3,6));
      if (up<.38 && down-up>=.03 && plus.score<.40) return plus;
      if (down<.34 && up-down>=.055 && minus.score<.36) return minus;
      return null;
    }
    scores.splice(plus.score<meow.score?0:3,1);
  }
  scores.sort((a,b)=>a.score-b.score);
  if (scores[0].action === -1 && scores.slice(1).some(s => s.nearest - scores[0].score < .065)) return 0;
  return scores[0].score < (scores[0].action === 1 ? .40 : .36) && scores[1].score - scores[0].score > .06 ? scores[0] : null;
}
export function match(x,refs) {
  return recognize(x,refs)?.action || 0;
}
export async function listen(train, step, display, blocked = () => false, fail = stop) {
  stop();
  const run = generation;
  let refs = [];
  if (train!==true) try {
    refs = JSON.parse(localStorage.getItem('sounds8') || '[]');
  } catch {}
  if (!Array.isArray(refs) || ![9,12].includes(refs.length)) refs = [];
  if (train==='plus') refs=refs.slice(0,9);
  const target=!train && refs.length===9 ? 9 : 12;
  const ask = () => display('Скажи «' + words[Math.floor(refs.length / 3)] + '» · ' + (refs.length % 3 + 1) + ' из 3');
  let lastAction = -Infinity,
    lastCommand = 0;
  function phrase(x, t) {
    if (refs.length < target) {
      const count = refs.length % 3;
      if (count && refs.slice(-count).every(y => dist(x,y) > .49 ||
          Math.max(x.length,y.length) > 2.2*Math.min(x.length,y.length))) {
        if (count === 1) refs.pop();
        return display('Образцы разные · повтори «'+words[Math.floor(refs.length/3)]+'» обычным голосом');
      }
      refs.push(x);
      if (refs.length < target) return ask();
      try {
        localStorage.setItem('sounds8', JSON.stringify(refs));
      } catch {
        display('Обучено до закрытия страницы');
        return;
      }
      display('Обучено · слушаю');
      return;
    }
    const result = recognize(x,refs), command=result?.action;
    if (!command) return display('Не разобрала · повтори');
    if (lastCommand === command && t - lastAction < 1600) return display('Повтор пропущен · слушаю');
    lastAction = t;
    lastCommand = command;
    display('Слушаю · ' + result.word);
    step(command);
  }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  await ctx.resume();
  if (run !== generation) return;
  const input = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true
    },
    video: false
  });
  if (run !== generation || document.hidden) {
    input.getTracks().forEach(x => x.stop());
    if (run === generation) fail('Микрофон выключен');
    return;
  }
  stream = input;
  for (const track of input.getTracks()) track.onended = () => {
    if (run === generation) fail('Микрофон отключён. Включи заново.');
  };
  const a = ctx.createAnalyser();
  a.fftSize = 2048;
  a.smoothingTimeConstant = 0;
  source = ctx.createMediaStreamSource(stream);
  source.connect(a);
  const buf = new Float32Array(2048),
    freq = new Float32Array(1024);
  let noise = .002,
    frames = [],
    quiet = 0,
    last = 0,
    skip = false;
  if (refs.length < target) ask();else display('Слушаю');
  function tick(t) {
    if (!ctx || run !== generation) return;
    loop = requestAnimationFrame(tick);
    if (t - last < 24) return;
    last = t;
    if (blocked()) {
      frames = [];
      quiet = 0;
      skip = false;
      return;
    }
    a.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((v, w) => v + w * w, 0) / buf.length);
    if (rms > (frames.length ? Math.max(.0025, noise * 1.8) : Math.max(.004, noise * 2.4))) {
      quiet = 0;
      if (skip) {
        noise = .97 * noise + .03 * rms;
        return;
      }
      a.getFloatFrequencyData(freq);
      let v = [],
        lo = 4;
      for (let i = 1; i <= 24; i++) {
        const hi = Math.ceil((100 + 6900 * (i / 24) ** 1.8) * 2048 / ctx.sampleRate);
        v.push(Math.max(-105, ...freq.slice(lo, hi)));
        lo = hi;
      }
      const avg = v.reduce((x, y) => x + y) / 24,
        z = v.map(w => w - avg),
        norm = Math.hypot(...z) || 1;
      frames.push(z.map(w => w / norm));
      if (frames.length > 80) {
        skip = true;
        frames = [];
      }
    } else {
      noise = .97 * noise + .03 * rms;
      if (++quiet >= 9) {
        if (frames.length >= 5) phrase(frames, t);
        frames = [];
        skip = false;
      }
    }
  }
  loop = requestAnimationFrame(tick);
}
