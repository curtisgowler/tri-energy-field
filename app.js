/* Tri-Energy SMS field app (offline "Download for offline" mode)  TE_FIELD_V1
 * - Shell + forms saved on the phone by sw.js, so the app opens with no signal.
 * - Each tool is the SAME HTML embed the Wix page uses, saved as ./embed/<id>.html.
 *   This shell plays the part of the Wix page code: it answers the embed's
 *   {type:'mod', module, op, args, reqId} messages by calling the Wix http-function.
 * - Reads: answered live, saved on the phone, and answered from the phone when there is no signal.
 * - Writes (submit, save, sign...): sent live; with no signal they wait in the Outbox and
 *   send by themselves later (clientId = backend skips duplicates).
 * - Updates: every open with signal checks for a new app version (sw.js) and new embed hashes.
 */
(function () {
  'use strict';
  var C = window.TE_FIELD, $ = function (id) { return document.getElementById(id); };
  var KEY_LS = 'te-field-key', VER = 'field-1.0.0';
  var WRITE_RE = /^(submit|save|create|add|sign|send|log|upload|update|close|complete|start|join|ack|delete|set|assign|tag|report|check(in|out))/i;
  var state = { worker: null, embeds: {}, writeOps: null, view: 'home', online: navigator.onLine !== false, outbox: [] };

  /* ---------- phone key (issued from SMS Settings > Download for offline, link ends #k=...) ---------- */
  (function takeKey() {
    var m = /[#&]k=([A-Za-z0-9_-]{20,})/.exec(location.hash);
    if (m) { try { localStorage.setItem(KEY_LS, m[1]); } catch (e) {} history.replaceState(null, '', location.pathname); }
  })();
  function key() { try { return localStorage.getItem(KEY_LS) || ''; } catch (e) { return ''; } }

  /* ---------- tiny IndexedDB ---------- */
  var dbp;
  function db() {
    return dbp || (dbp = new Promise(function (res, rej) {
      var r = indexedDB.open('te-field', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('outbox', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    }));
  }
  function tx(store, mode, fn) {
    return db().then(function (d) { return new Promise(function (res, rej) {
      var t = d.transaction(store, mode), s = t.objectStore(store), out = fn(s);
      t.oncomplete = function () { res(out instanceof IDBRequest ? out.result : out); }; t.onerror = function () { rej(t.error); };
    }); });
  }
  var kvGet = function (k) { return tx('kv', 'readonly', function (s) { return s.get(k); }); };
  var kvSet = function (k, v) { return tx('kv', 'readwrite', function (s) { s.put(v, k); }); };
  var obAll = function () { return tx('outbox', 'readonly', function (s) { return s.getAll(); }); };
  var obPut = function (it) { return tx('outbox', 'readwrite', function (s) { s.put(it); }); };
  var obDel = function (id) { return tx('outbox', 'readwrite', function (s) { s.delete(id); }); };
  function uid() { return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }

  /* ---------- talking to the Wix site ---------- */
  function api(body, ms) {
    body.key = key(); body.app = VER;
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, ms || 25000);
    return fetch(C.api, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' })
      .then(function (r) { clearTimeout(t); if (r.status >= 500) throw new Error('net ' + r.status); return r.json(); })
      .catch(function (e) { clearTimeout(t); var n = new Error('network'); n.net = true; n.cause = e; throw n; });
  }
  function isWrite(module, op) {
    var w = state.writeOps && state.writeOps[module];
    return w ? w.indexOf(op) >= 0 : WRITE_RE.test(op);
  }

  /* ---------- the bridge: same messages the Wix page code answers ---------- */
  window.addEventListener('message', function (ev) {
    var f = $('tool'); if (!f.contentWindow || ev.source !== f.contentWindow) return;
    var m = ev.data || {}, reply = function (o) { f.contentWindow.postMessage(Object.assign({ module: m.module, reqId: m.reqId }, o), '*'); };
    if (m.type === 'scroll-top') { f.contentWindow.scrollTo(0, 0); return; }
    if (m.type === 'query') { reply({ type: 'mod-data', data: {} }); return; }
    if (m.type === 'voice') { f.contentWindow.postMessage({ type: 'voice-ev', module: m.module, id: m.id, ev: 'error', error: 'unsupported' }, '*'); return; }
    if (m.type === 'geo') {
      if (!navigator.geolocation) return reply({ type: 'mod-error', message: 'No location on this phone' });
      navigator.geolocation.getCurrentPosition(function (p) { reply({ type: 'mod-data', data: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy } }); },
        function (e) { reply({ type: 'mod-error', message: 'No location: ' + e.message }); }, { timeout: 15000, maximumAge: 60000 });
      return;
    }
    if (m.type !== 'mod') return;
    handleMod(m.module, m.op, m.args).then(function (d) { reply({ type: 'mod-data', data: d }); },
      function (e) { reply({ type: 'mod-error', message: String(e && e.message || e) }); });
  });

  function handleMod(module, op, args) {
    var ck = 'r|' + module + '|' + op + '|' + JSON.stringify(args || null);
    if (isWrite(module, op)) {
      var item = { id: uid(), module: module, op: op, args: args, at: Date.now(), tries: 0, label: label(module, op, args) };
      if (args && typeof args === 'object' && !Array.isArray(args) && !args.clientId) args.clientId = item.id;
      return api({ action: 'mod', module: module, op: op, args: args, clientId: item.id }).then(unwrap, function (e) {
        if (!e.net) throw e;
        return obPut(item).then(function () { refreshOutbox(); askBgSync(); notice('No signal. Saved on this phone, it will send by itself.', 'warn');
          return { ok: true, queued: true, id: item.id, message: 'Saved on this phone. It will send when you have signal.' }; });
      });
    }
    return api({ action: 'mod', module: module, op: op, args: args }).then(function (r) {
      var d = unwrap(r); kvSet(ck, { at: Date.now(), d: d }).catch(function () {}); return d;
    }, function (e) {
      if (!e.net) throw e;
      return kvGet(ck).then(function (c) { if (c) return c.d; throw new Error('No signal, and this was not saved on the phone yet. Open it once with signal.'); });
    });
  }
  function unwrap(r) { if (!r || r.ok === false) throw new Error((r && r.error) || 'The website said no'); return r.data; }
  function label(module, op, a) {
    var t = (C.tools.filter(function (x) { return x.module === module; })[0] || {}).title || module;
    var s = a && (a.site || a.siteName || a.location || a.title || a.form) || '';
    return t + (s ? ' · ' + String(s).slice(0, 40) : '');
  }

  /* ---------- Outbox: send waiting items when there is signal ---------- */
  var flushing = false;
  function flush() {
    if (flushing || !key()) return Promise.resolve(); flushing = true;
    return obAll().then(function (items) {
      items.sort(function (a, b) { return a.at - b.at; });
      return items.reduce(function (p, it) { return p.then(function () {
        return api({ action: 'mod', module: it.module, op: it.op, args: it.args, clientId: it.id }, 60000).then(function (r) {
          if (r && r.ok === false && !/duplicate|already/i.test(r.error || '')) { it.tries++; it.error = r.error; return obPut(it); }
          return obDel(it.id).then(function () { kvSet('sent|' + it.id, { label: it.label, at: Date.now() }); });
        }, function () { throw 'stop'; });
      }); }, Promise.resolve());
    }).catch(function () {}).then(function () { flushing = false; return refreshOutbox(); });
  }
  function refreshOutbox() { return obAll().then(function (a) { state.outbox = a; if (state.view === 'home' || state.view === 'outbox') render(); }).catch(function () {}); }

  /* ---------- download / update the saved copy ---------- */
  function sync() {
    if (!key()) return Promise.resolve();
    return api({ action: 'hello' }).then(function (r) {
      if (!r || r.ok === false) { if (r && /key/i.test(r.error || '')) notice('This phone\'s offline key was cancelled. Turn on Download for offline again in SMS Settings.', 'warn'); return; }
      state.worker = r.worker; state.writeOps = r.writeOps || null; kvSet('hello', r);
      return caches.open('te-embeds').then(function (cache) {
        return (r.embeds || []).reduce(function (p, e) { return p.then(function () {
          if (state.embeds[e.id] === e.hash) return;
          return api({ action: 'embed', id: e.id }, 60000).then(function (x) {
            if (!x || !x.html) return;
            return cache.put('embed/' + e.id + '.html', new Response(x.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
              .then(function () { state.embeds[e.id] = e.hash; return kvSet('embeds', state.embeds); });
          });
        }); }, Promise.resolve());
      }).then(function () { return (r.prefetch || []).reduce(function (p, q) { return p.then(function () { return handleMod(q.module, q.op, q.args).catch(function () {}); }); }, Promise.resolve()); })
        .then(function () { kvSet('synced', Date.now()); render(); });
    }).catch(function () {});
  }

  /* ---------- app version updates (sw.js) ---------- */
  var reg = null;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(function (r) {
      reg = r;
      if (r.waiting) newVersion();
      r.addEventListener('updatefound', function () { var w = r.installing; w && w.addEventListener('statechange', function () { if (w.state === 'installed' && navigator.serviceWorker.controller) newVersion(); }); });
    });
    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (!reloading) { reloading = true; location.reload(); } });
    navigator.serviceWorker.addEventListener('message', function (e) { if (e.data === 'flush') flush(); });
  }
  function newVersion() {
    notice('A new version of the SMS is ready. <button class="btn" id="useNew">Use it now</button>', 'good', true);
    var b = $('useNew'); if (b) b.onclick = function () { reg && reg.waiting && reg.waiting.postMessage('skip'); };
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});

  /* ---------- screens ---------- */
  function notice(html, kind, keep) {
    var n = $('notice'); n.className = 'notice ' + (kind || ''); n.innerHTML = html; n.hidden = false;
    clearTimeout(notice.t); if (!keep) notice.t = setTimeout(function () { n.hidden = true; }, 6000);
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function setNet() {
    var p = $('net');
    if (!key()) { p.className = 'pill'; p.textContent = 'Not set up'; }
    else if (state.online) { p.className = 'pill on'; p.textContent = 'Offline ready'; }
    else { p.className = 'pill off'; p.textContent = 'No signal'; }
  }
  function render() {
    setNet();
    var main = $('main'), f = $('tool'), home = $('home');
    if (state.view !== 'tool') { f.hidden = true; main.hidden = false; }
    home.hidden = state.view === 'home';
    if (!key()) {
      main.innerHTML = '<div class="card"><h2>Set up offline</h2><p>Open the SMS with signal, go to <b>Settings &gt; Download for offline</b> and turn it on. Then open the link it gives you on this phone.</p><p class="small">iPhone: after that, tap Share, then Add to Home Screen.</p><p><a class="btn" style="display:inline-flex;align-items:center;text-decoration:none" href="' + esc(C.smsUrl) + '">Open the SMS</a></p></div>';
      return;
    }
    if (state.view === 'home') {
      var n = state.outbox.length;
      main.innerHTML = (state.worker ? '<p class="small">Signed in as ' + esc(state.worker.name) + '</p>' : '') +
        '<div class="tiles">' + C.tools.map(function (t) {
          var dim = t.online && !state.online, sub = t.online ? 'Needs signal' : (state.embeds[t.id] ? 'Works offline' : 'Downloads with signal');
          return '<button class="tile' + (dim ? ' dim' : '') + '" data-t="' + esc(t.id) + '">' + esc(t.title) + '<small>' + sub + '</small></button>';
        }).join('') +
        '<button class="tile" data-t="outbox">Outbox<small>' + (n ? 'Waiting to send' : 'All sent') + '</small>' + (n ? '<span class="badge">' + n + '</span>' : '') + '</button></div>';
      return;
    }
    if (state.view === 'outbox') {
      $('title').textContent = 'Outbox';
      Promise.all([state.outbox]).then(function () {
        main.innerHTML = (state.outbox.length ? state.outbox.map(function (o) {
          return '<div class="row"><span>' + esc(o.label) + (o.error ? '<br><small>' + esc(o.error) + '</small>' : '') + '</span><span>Waiting · ' + new Date(o.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</span></div>';
        }).join('') + '<p class="small">These send by themselves when you have signal. On iPhone, open the app for a few seconds once you are back in range.</p>' +
          (state.online ? '<button class="btn" id="sendNow">Send now</button>' : '') : '<p>Nothing waiting. Everything is sent.</p>');
        var b = $('sendNow'); if (b) b.onclick = function () { flush(); };
      });
    }
  }
  function openTool(id) {
    if (id === 'outbox') { state.view = 'outbox'; render(); return; }
    var t = C.tools.filter(function (x) { return x.id === id; })[0]; if (!t) return;
    if (t.online) { if (!state.online) { notice(t.title + ' needs signal. Try again when you are back in range.', 'warn'); return; } location.href = t.online; return; }
    caches.open('te-embeds').then(function (c) { return c.match('embed/' + id + '.html'); }).then(function (hit) {
      if (!hit) { notice(t.title + ' is not saved on this phone yet. Open the app once with signal.', 'warn'); return; }
      state.view = 'tool'; $('title').textContent = t.title; $('main').hidden = true;
      var f = $('tool'); f.hidden = false; f.src = 'embed/' + id + '.html?v=' + encodeURIComponent(state.embeds[id] || ''); render();
    });
  }
  $('main').addEventListener('click', function (e) { var b = e.target.closest('[data-t]'); if (b) openTool(b.dataset.t); });
  $('home').onclick = function () { state.view = 'home'; $('tool').src = 'about:blank'; $('title').textContent = 'Safety Management System'; render(); };

  /* ---------- signal changes ---------- */
  function goOnline() { state.online = true; render(); flush().then(sync); if (reg) reg.update().catch(function () {}); }
  window.addEventListener('online', goOnline);
  window.addEventListener('offline', function () { state.online = false; render(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && state.online) { flush(); if (reg) reg.update().catch(function () {}); } });
  setInterval(function () { if (state.online) flush(); }, 45000);
  // Android: ask the phone to wake the app to send when signal returns (iPhone ignores this)
  function askBgSync() { if (reg && reg.sync) reg.sync.register('te-outbox').catch(function () {}); }

  /* ---------- start ---------- */
  Promise.all([kvGet('embeds'), kvGet('hello')]).then(function (a) {
    state.embeds = a[0] || {}; if (a[1]) { state.worker = a[1].worker; state.writeOps = a[1].writeOps || null; }
  }).catch(function () {}).then(refreshOutbox).then(function () {
    render(); if (state.online) { flush().then(sync); } askBgSync();
  });
})();
