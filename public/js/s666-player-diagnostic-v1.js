/*
   s666-player-diagnostic-v1.js
   666SOUNDsDESIGn WebRadio — read-only Player-Diagnose.

   Aktiv nur mit ?s666diag=1 in der URL.
   Es werden Events und das Promise von HTMLMediaElement.play protokolliert;
   die Wiedergabe-Logik, Quellen, Transport, EQ/Boost und das Audio-Graph
   werden nicht verändert. Der Kopfzeilen-Button einklappen schließt das Panel.

   Bewusst: keine Stream-/Transport-Änderung, kein Autoplay, kein Retry.
*/
(function () {
  'use strict';

  if (window.__S666_PLAYER_DIAG__ === true) return;
  if (location.search.indexOf('s666diag=1') === -1) return;

  window.__S666_PLAYER_DIAG__ = true;

  var MAX_LINES = 120;
  var lines = [];
  var attached = new WeakSet();
  var panel = null;
  var wrap = null;
  var body = null;
  var countEl = null;

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function ts() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds());
  }

  function clip(value, max) {
    var s = String(value == null ? '' : value);
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  function state(audio) {
    if (!audio) return { audio: false };
    return {
      src: clip(audio.currentSrc || audio.src, 180),
      paused: audio.paused,
      readyState: audio.readyState,
      networkState: audio.networkState,
      error: audio.error ? audio.error.code : 0,
      muted: audio.muted,
      volume: audio.volume
    };
  }

  function render() {
    if (!body) return;
    body.textContent = lines.join('\n');
    body.scrollTop = body.scrollHeight;
    if (countEl) countEl.textContent = String(lines.length);
  }

  function push(kind, data) {
    var suffix = '';
    if (data !== undefined) {
      suffix = typeof data === 'string' ? ' ' + data : ' ' + JSON.stringify(data);
    }
    var line = ts() + ' ' + kind + suffix;
    lines.push(line);
    if (lines.length > MAX_LINES) lines.shift();
    if (window.console && console.log) console.log('[S666DIAG]', line);
    render();
  }

  function button(label, action) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'padding:4px 7px;border:1px solid rgba(255,255,255,.25);border-radius:6px;' +
      'background:rgba(255,255,255,.04);color:#dfe7ff;font:600 10px/1.2 ui-monospace,monospace;cursor:pointer';
    b.addEventListener('click', function () { action(b); });
    return b;
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (err) { /* ignore */ }
    document.body.removeChild(ta);
  }

  function copyLog() {
    var text = 'S666 PLAYER DIAG\n' + new Date().toISOString() + '\n' + location.href + '\n\n' + lines.join('\n');
    var done = function (ok) { push(ok ? 'COPY-OK' : 'COPY-FAIL', ''); };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }).catch(function () {
        fallbackCopy(text);
        done(true);
      });
    } else {
      fallbackCopy(text);
      done(true);
    }
  }

  function buildPanel() {
    if (panel) return;

    panel = document.createElement('div');
    panel.id = 's666DiagPanel';
    panel.setAttribute('aria-label', 'Player-Diagnose');
    panel.style.cssText = 'position:fixed;right:max(10px,env(safe-area-inset-right));' +
      'bottom:max(10px,env(safe-area-inset-bottom));z-index:2147483000;' +
      'width:min(360px,calc(100vw - 20px));font:11px/1.35 ui-monospace,SFMono-Regular,Consolas,monospace;' +
      'color:#e9f2ff;background:rgba(5,8,20,.96);border:1px solid rgba(56,241,255,.55);border-radius:10px;' +
      'box-shadow:0 12px 40px rgba(0,0,0,.55);overflow:hidden';

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 's666DiagToggle';
    toggle.textContent = 'DIAG 0';
    toggle.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;' +
      'padding:8px 10px;border:0;border-bottom:1px solid rgba(56,241,255,.25);cursor:pointer;' +
      'background:rgba(22,255,243,.10);color:#bffcff;font:700 11px/1.2 ui-monospace,monospace;letter-spacing:.08em';

    var head = document.createElement('span');
    head.textContent = 'PLAYER-DIAGNOSTIK';
    countEl = document.createElement('span');
    countEl.textContent = '0';
    countEl.style.cssText = 'padding:1px 5px;border:1px solid rgba(56,241,255,.45);border-radius:999px;background:rgba(0,0,0,.25)';
    toggle.appendChild(head);
    toggle.appendChild(countEl);

    wrap = document.createElement('div');
    wrap.id = 's666DiagWrap';
    wrap.style.cssText = 'display:none;padding:8px 10px 10px;';

    body = document.createElement('pre');
    body.id = 's666DiagBody';
    body.style.cssText = 'margin:0 0 8px;max-height:34vh;overflow:auto;white-space:pre-wrap;word-break:break-word;' +
      'font:10px/1.35 ui-monospace,monospace;color:#d8f7ff';

    var bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
    bar.appendChild(button('Kopieren', function () { copyLog(); }));
    bar.appendChild(button('Leeren', function () { lines.length = 0; render(); push('CLEARED', 'log'); }));
    bar.appendChild(button('Schließen', function () { if (panel) panel.style.display = 'none'; }));

    wrap.appendChild(body);
    wrap.appendChild(bar);
    panel.appendChild(toggle);
    panel.appendChild(wrap);
    document.body.appendChild(panel);

    toggle.addEventListener('click', function () {
      var expanded = wrap.style.display !== 'block';
      wrap.style.display = expanded ? 'block' : 'none';
      toggle.textContent = 'DIAG ' + lines.length + (expanded ? ' ▲' : ' ▼');
    });

    render();
  }

  function attachAudio(audio) {
    if (!audio || attached.has(audio)) return;
    attached.add(audio);

    push('AUDIO-ATTACH', { src: clip(audio.src || audio.currentSrc, 160) });

    audio.addEventListener('play', function () { push('EVENT-play', state(audio)); }, true);
    audio.addEventListener('playing', function () { push('EVENT-playing', state(audio)); }, true);
    audio.addEventListener('pause', function () { push('EVENT-pause', state(audio)); }, true);
    audio.addEventListener('stalled', function () { push('EVENT-stalled', state(audio)); }, true);
    audio.addEventListener('suspend', function () { push('EVENT-suspend', state(audio)); }, true);
    audio.addEventListener('abort', function () { push('EVENT-abort', state(audio)); }, true);
    audio.addEventListener('emptied', function () { push('EVENT-emptied', state(audio)); }, true);
    audio.addEventListener('error', function () { push('EVENT-error', state(audio)); }, true);
    audio.addEventListener('waiting', function () { push('EVENT-waiting', state(audio)); }, true);
    audio.addEventListener('canplay', function () { push('EVENT-canplay', state(audio)); }, true);

    if (typeof audio.play === 'function' && !audio.play.__s666Diag) {
      var original = audio.play;
      var wrapped = function () {
        push('PLAY-REQUEST', state(audio));
        var result;
        try {
          result = original.apply(audio, arguments);
        } catch (err) {
          push('PLAY-THREW', String((err && err.message) || err));
          return Promise.reject(err);
        }
        if (result && typeof result.then === 'function') {
          return result.then(function () {
            push('PLAY-OK', state(audio));
            return result;
          }).catch(function (err) {
            push('PLAY-FAIL', String((err && err.message) || err));
            throw err;
          });
        }
        return result;
      };
      wrapped.__s666Diag = true;
      audio.play = wrapped;
    }
  }

  function scan(node) {
    if (!node) return;
    if (node.nodeType === 1 || node.nodeType === 9) {
      if (node.tagName === 'AUDIO') attachAudio(node);
      if (node.querySelectorAll) {
        Array.prototype.forEach.call(node.querySelectorAll('audio'), attachAudio);
      }
    }
  }

  function life() {
    push('LIFE', {
      visibility: document.visibilityState,
      focused: !document.hasFocus(),
      audios: document.querySelectorAll('audio').length
    });
  }

  function start() {
    buildPanel();
    push('DIAG-READY', { ua: clip(navigator.userAgent, 180), href: location.href });
    scan(document);

    try {
      new MutationObserver(function (mutations) {
        mutations.forEach(function (mutation) {
          Array.prototype.forEach.call(mutation.addedNodes || [], function (node) {
            if (node.nodeType === 1) scan(node);
          });
        });
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch (err) { /* ignore */ }

    document.addEventListener('visibilitychange', life);
    window.addEventListener('pageshow', life);
    window.addEventListener('focus', life);

    document.addEventListener('click', function (event) {
      var target = event.target;
      var el = target && target.closest ? target.closest('button, [role="button"]') : null;
      if (!el) return;
      var label = (el.id || '') + ' ' + (el.textContent || '');
      if (/play|start|primary/i.test(label)) {
        push('CLICK', { id: el.id || '', text: clip((el.textContent || '').trim(), 60), disabled: !!el.disabled });
      }
    }, true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();