import { $, btn } from './ui.js';
export function createScanner({
  popup,
  syncPanel,
  problem,
  stopMic
}) {
  let scanning = null;
  function stopScan() {
    const s = scanning;
    if (!s) return;
    scanning = null;
    clearTimeout(s.timer);
    clearTimeout(s.limit);
    s.stream?.getTracks().forEach(t => t.stop());
    s.video.srcObject = null;
  }
  function hideScanner() {
    if (scanning) syncPanel();
  }
  window.addEventListener('pagehide', hideScanner);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hideScanner();
  });
  async function scanQR() {
    if (localStorage.getItem('pair81')) return syncPanel();
    stopMic();
    popup('Сканировать QR-код', '<video id="qrVideo" muted playsinline autoplay style="display:block;margin:auto;width:min(100%,40vh,330px);aspect-ratio:1;object-fit:cover;border-radius:20px;background:#232121"></video><p role="status" id="qrHint">Разреши доступ к камере. Звук не нужен.</p>' + btn('sync81', 'Отмена', 'wide plain'));
    const video = $('#qrVideo'),
      hint = $('#qrHint');
    const s = scanning = {
      video
    };
    function fail(text) {
      if (scanning !== s) return;
      syncPanel();
      problem(Error(text));
    }
    s.limit = setTimeout(() => fail('Камера выключена. Попробуй ещё раз или вставь код вручную.'), 60000);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: {
            ideal: 'environment'
          },
          width: {
            ideal: 1280
          }
        },
        audio: false
      });
      if (scanning !== s) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      s.stream = stream;
      stream.getVideoTracks()[0].onended = () => fail('Камера отключилась. Запусти сканер снова.');
      video.muted = true;
      video.srcObject = stream;
      await Promise.all([video.play(), import('./jsQR.js')]);
      if (scanning !== s) return;
      hint.textContent = 'Помести QR-код с ПК целиком в кадр. Подключение начнётся автоматически.';
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d', {
          willReadFrequently: true
        });
      const size = canvas.width = canvas.height = 600;
      function frame() {
        if (scanning !== s) return;
        try {
          if (video.readyState >= 2) {
            const w = video.videoWidth,
              h = video.videoHeight,
              n = Math.min(w, h);
            ctx.drawImage(video, (w - n) / 2, (h - n) / 2, n, n, 0, 0, size, size);
            const qr = window.jsQR(ctx.getImageData(0, 0, size, size).data, size, size, {
              inversionAttempts: 'dontInvert'
            });
            if (qr) {
              if (/^[A-Za-z0-9_-]{21}[AQgw]$/.test(qr.data)) {
                syncPanel();
                const form = $('#pairform');
                if (form) {
                  form.elements.key.value = qr.data;
                  form.requestSubmit ? form.requestSubmit() : form.querySelector('button').click();
                }
                return;
              }
              hint.textContent = 'Этот код не подходит. Покажи QR-код из окна синхронизации Рядка на ПК.';
            }
          }
          s.timer = setTimeout(frame, 180);
        } catch {
          fail('Не удалось прочитать изображение. Открой сканер ещё раз.');
        }
      }
      frame();
    } catch (e) {
      fail(e.name === 'NotAllowedError' ? 'Разреши доступ к камере для Рядка и попробуй снова. Можно также вставить код вручную.' : 'Не удалось запустить сканер. Проверь доступ к камере и открой Рядок с интернетом.');
    }
  }
  return {
    stopScan,
    scanQR,
    get active() {
      return scanning !== null;
    }
  };
}
