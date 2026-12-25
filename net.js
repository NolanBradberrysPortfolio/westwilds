/* The line between two phones, for the game (openworld/net/NetLinkPage.gd asks window.net). WebRTC with two channels: "sure" (always arrives,
   in order) and "fast" (may lose, newest wins). PeerJS only introduces the two; everything after that goes from phone to phone, or through a
   relay when the phone networks do not let them. Addresses and passwords: online.json, beside this file (made by build.py, never in git). */
(() => {
  const PRE = 'westwilds-6-', FAST = 900, LIMIT = 60000;
  let settings = null, peer = null, sure = null, fast = null, state = 'idle', turn = 0, inbox = [], run = 0, held = -1, heard = 0;
  const say = s => { state = s; };
  const lib = () => window.Peer ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'peerjs.min.js'; s.onload = () => window.Peer ? ok() : no(new Error('no Peer')); s.onerror = () => no(new Error('blocked')); document.head.append(s);
  });
  async function config() {
    if (!settings) { const r = await fetch('online.json', { cache: 'no-store' }); settings = r.ok ? await r.json() : {}; }
    let ice = settings.ice || [{ urls: 'stun:stun.l.google.com:19302' }];
    if (settings.passwords) try {                       /* short-lived relay passwords, fresh for each game */
      const r = await fetch(settings.passwords, { method: 'POST' });
      if (r.ok) ice = ice.concat((await r.json()).iceServers || []);
    } catch (e) { console.warn('no relay password', e); }
    return { iceServers: ice, iceTransportPolicy: settings.relayOnly || location.hash.includes('relay') ? 'relay' : 'all' };
  }
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 4096) s += String.fromCharCode(...u8.subarray(i, i + 4096)); return btoa(s); };
  const raw = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  function got(kind, data) {
    if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) return;                    /* only bytes are ours */
    const u8 = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (u8.length > LIMIT || inbox.length > 600) return;
    heard = performance.now(); inbox.push(kind + b64(u8));
  }
  function line(c, mine) {
    if (sure && sure !== c) try { sure.close(); } catch (e) {}
    sure = c; fast = null;
    const open = () => {
      if (mine !== run || sure !== c) return;
      c.dataChannel.binaryType = 'arraybuffer';
      const f = c.peerConnection.createDataChannel('fast', { negotiated: true, id: FAST, ordered: false, maxRetransmits: 0 });
      f.binaryType = 'arraybuffer';
      f.onmessage = e => got('f', e.data);
      f.onopen = () => { if (sure !== c) return; fast = f; inbox = []; heard = performance.now(); turn++; say('open'); };        /* both channels: now it is a line */
    };
    c.on('open', open); if (c.open) open();
    c.on('data', d => { if (sure === c) got('s', d); });
    const end = () => { if (sure === c && mine === run) { sure = fast = null; say('lost'); } };
    c.on('close', end); c.on('error', end);
    c.peerConnection && c.peerConnection.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(c.peerConnection.connectionState)) end(); });
  }
  async function start(code, host) {
    if (host && held === run && peer && !peer.destroyed && peer.id === PRE + code) {      /* the room is still ours: giving the code back and asking for it again could lose it */
      const c = sure; sure = fast = null; inbox = []; if (c) try { c.close(); } catch (e) {}
      say('waiting'); return;
    }
    const mine = ++run;
    stop(); say('waiting');
    try {
      await lib(); const cfg = await config();
      if (mine !== run) return;
      held = mine; const id = PRE + code, p = peer = new window.Peer(host ? id : undefined, { debug: 0, config: cfg, ...(settings.signal || {}) });
      p.on('open', () => { if (mine === run && !host) line(p.connect(id, { reliable: true, serialization: 'raw' }), mine); });
      p.on('connection', c => {
        if (mine !== run || !host) return c.close();
        if (sure && fast && fast.readyState === 'open' && sure.peer !== c.peer && state === 'open' && performance.now() - heard < 4000) return c.close();        /* two only; but a line gone silent makes room for the friend who comes back */
        line(c, mine);
      });
      p.on('error', e => {
        if (mine !== run || state === 'open') return;
        say(e.type === 'peer-unavailable' ? 'failed: code' : e.type === 'unavailable-id' ? 'failed: taken' : 'failed: network');
      });
      p.on('disconnected', () => setTimeout(() => { if (mine === run && !p.destroyed) try { p.reconnect(); } catch (e) {} }, 1500));
      setTimeout(() => { if (mine === run && !host && state === 'waiting') say('failed: network'); }, 20000);
    } catch (e) { console.warn(e); if (mine === run) say('failed: network'); }
  }
  function stop() {
    const p = peer; peer = sure = fast = null; inbox = [];
    if (p) try { p.destroy(); } catch (e) {}
  }
  window.net = {
    host(code) { start(String(code), true); },
    join(code) { start(String(code), false); },
    leave() { const mine = ++run; setTimeout(() => { if (mine === run) stop(); }, 200); say('idle'); },        /* the last word still gets out */
    state: () => state,
    turn: () => turn,
    send(text, safe) {
      const c = safe ? sure && sure.dataChannel : fast;
      if (!c || c.readyState !== 'open' || !safe && c.bufferedAmount > 6000) return;        /* a full pipe: old places are worth nothing */
      try { c.send(raw(text)); } catch (e) {}
    },
    poll() { const t = inbox.join('\n'); inbox = []; return t; },
    asked() { const m = location.hash.match(/room=([A-Z]{5})/); return m ? m[1] : ''; },        /* the page was opened with a link that names a room */
    copy(code) {
      const url = location.href.split('#')[0] + '#room=' + code;
      navigator.clipboard ? navigator.clipboard.writeText(url).catch(() => prompt('Your link', url)) : prompt('Your link', url);
    },
  };
  addEventListener('pagehide', () => stop());
})();
