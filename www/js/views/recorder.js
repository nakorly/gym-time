// Film a set without leaving the app (so it works in locked mode too).
// Prop the phone up, tap Start, walk to the bar: recording begins after a
// countdown and stops when you tap the screen. Picture only, no sound.

import { h, icon, openSheet } from '../dom.js';
import { uid } from '../store.js';
import { clips } from '../clips.js';

const COUNTDOWN = 10; // seconds to get from the phone to the bar
const MAX_SECONDS = 90;
const FORMATS = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

// Resolves the key of the saved clip (see clips.js), or null if abandoned.
export function recordClip(title) {
  return new Promise((resolve) => {
    let stream = null;
    let recorder = null;
    let timer = null;
    let facing = 'environment';
    let saved = null;

    const stopCamera = () => {
      clearInterval(timer);
      if (recorder?.state === 'recording') recorder.stop();
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };

    openSheet(
      (close) => {
        const view = h('video', { class: 'rec-view', autoplay: true, muted: true, playsinline: true, 'aria-label': 'Camera' });
        view.muted = true;
        const over = h('div', { class: 'rec-over' });
        const bar = h('div', { class: 'rec-bar' });
        const root = h('div', { class: 'rec' }, view, over, bar);

        const button = (label, cls, onclick) => h('button', { class: `btn ${cls}`, type: 'button', onclick }, label);
        const cancel = () => button('Cancel', 'btn-quiet', close);

        async function startCamera() {
          stopCamera();
          view.removeAttribute('src');
          view.loop = false;
          over.replaceChildren();
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } });
          } catch {
            over.replaceChildren(h('p', { class: 'rec-note' }, 'The camera is not available. You can still add a video from your gallery later, on the leaderboard.'));
            bar.replaceChildren(cancel());
            return;
          }
          view.srcObject = stream;
          over.replaceChildren(h('p', { class: 'rec-note' }, `Prop the phone up so the whole lift is in the picture. You get ${COUNTDOWN} seconds to walk to the bar.`));
          bar.replaceChildren(
            cancel(),
            button('Flip', 'btn-quiet', () => {
              facing = facing === 'environment' ? 'user' : 'environment';
              startCamera();
            }),
            button('Start', 'btn-primary', countdown));
        }

        function countdown() {
          let left = COUNTDOWN;
          const number = h('div', { class: 'rec-count', role: 'timer' }, String(left));
          over.replaceChildren(number);
          bar.replaceChildren(button('Cancel', 'btn-quiet', startCamera), button('Start now', 'btn-primary', record));
          timer = setInterval(() => {
            left -= 1;
            number.textContent = String(left);
            if (left <= 0) record();
          }, 1000);
        }

        function record() {
          clearInterval(timer);
          const chunks = [];
          const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
          recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 2_500_000 });
          recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
          recorder.onstop = () => review(new Blob(chunks, { type: (recorder.mimeType || mimeType || 'video/webm').split(';')[0] }));
          recorder.start(1000);
          navigator.vibrate?.(80);

          let seconds = 0;
          const clock = h('span', {}, '0:00');
          over.replaceChildren(h('button', { class: 'rec-stop', type: 'button', 'aria-label': 'Stop recording', onclick: () => recorder.stop() },
            h('span', { class: 'rec-dot' }), clock, h('small', {}, 'Tap anywhere to stop')));
          bar.replaceChildren();
          timer = setInterval(() => {
            seconds += 1;
            clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
            if (seconds >= MAX_SECONDS) recorder.stop();
          }, 1000);
        }

        function review(blob) {
          clearInterval(timer);
          stream?.getTracks().forEach((t) => t.stop());
          stream = null;
          view.srcObject = null;
          view.src = URL.createObjectURL(blob);
          view.loop = true;
          view.play().catch(() => {});
          over.replaceChildren();
          bar.replaceChildren(
            button('Retake', 'btn-quiet', startCamera),
            button('Keep it', 'btn-primary', async () => {
              const key = `clip-${uid()}`;
              await clips.put(key, blob);
              saved = key;
              close();
            }));
        }

        startCamera();
        return [h('div', { class: 'rec-title' }, icon('camera', 18), title), root];
      },
      {
        dismissable: false,
        full: true,
        onClose: () => {
          stopCamera();
          resolve(saved);
        },
      },
    );
  });
}
