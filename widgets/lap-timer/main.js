// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Pit Wall's theme and icons, shared by every widget in the pack.
var PW = (function () {
  var root = document.documentElement;
  var PAL = { red: '#FF4D2E', blue: '#4DB8FF', yellow: '#FFCC1F', green: '#3BE07A' };
  function rgb(hex) {
    var h = String(hex || '#FF4D2E').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var ac = f.palette === 'custom' ? (f.accent || PAL.red) : (PAL[f.palette] || PAL.red);
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--ac', ac);
    set('--ai', lum(rgb(ac)) > 0.18 ? '#101216' : '#FFFFFF');
    set('--pl', String((+f.plateOpacity || 88) / 100));
    set('--k', String((+f.textSize || 100) / 100));
  }
  Kit.onFields(theme);

  var G = {
    follow: '', host: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    mod: 'M12 3l8 3v6c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V6z', vip: 'M12 3l9 9-9 9-9-9z',
    sub: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z', none: 'M8 12h8',
    chat: 'M4 5h16v11H11l-5 4v-4H4z M8 9h8M8 12h5'
  };
  var ROLE = { host: '#ff8f7a', mod: '#3be07a', vip: '#ffcc1f', sub: '#a45cff', none: '#59616b' };
  // kind colours: follow green, sub violet, donation amber, cheer sky, raid team colour, redeem white
  var COL = { follow: '#3be07a', sub: '#a45cff', paid: '#ffcc1f', cheer: '#4db8ff', raid: 'var(--ac)', redeem: '#f2f4f6' };
  var RECENT_COL = { follow: '#3be07a', sub: '#a45cff', paid: '#ffcc1f', cheer: '#4db8ff', raid: '#ff8f7a', redeem: '#f2f4f6' };
  function icon(name, size, sw, col) {
    return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" style="stroke:' + col + ';stroke-width:' + sw + '" aria-hidden="true"><path d="' + (G[name] || '') + '"/></svg>';
  }
  var NAMES = ['#ff9a85', '#3be07a', '#c7a3ff', '#ffcc1f', '#4db8ff', '#ffb36b'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  function months(e) { var m = /(\d+)\s*months?/i.exec(e.headline || ''); return m ? +m[1] : 0; }
  function detail(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'FOLLOW';
      case 'sub': return months(e) ? 'SUB ' + months(e) + ' MO' : 'SUB';
      case 'paid': return a || 'DONATION';
      case 'cheer': return (e.paid && e.paid.amount != null ? e.paid.amount + ' BITS' : a).toUpperCase();
      case 'raid': return 'RAID ' + ((e.kind && e.kind.viewers) || 0);
      case 'redeem': return 'REDEEM';
      default: return '';
    }
  }
  return { icon: icon, ROLE: ROLE, COL: COL, RECENT_COL: RECENT_COL, nameColour: nameColour, detail: detail, months: months };
})();

// Pit Wall lap timer: this lap's time, its sectors with the timing-screen colours (violet: the best
// that sector has been, green: quicker than the lap before, amber: slower), the gap to the best
// lap, and best, last and average. Buttons (give them hotkeys in Lightair's Automation):
// start, split (a sector is done; the last one ends the lap), pause, restart lap, reset.
// State lives in Lightair's storage, so it survives the page reloading.
var VIOLET = '#a45cff', GREEN = '#3be07a', AMBER = '#ffcc1f', GREY = '#3a414a';
function el(id) { return document.getElementById(id); }
function arr(k) { var v = Kit.get(k, []); return Array.isArray(v) ? v : []; }
function sectors() { return Math.max(2, Math.min(4, Math.round(+Kit.fields().sectors || 3))); }
function running() { return !!Kit.get('running', false); }
function elapsed() { return running() ? Date.now() - (+Kit.get('lapStart', Date.now())) : (+Kit.get('elapsed', 0) || 0); }
// 92481 -> "1:32.481", 28114 -> "28.114" (short), -81 -> "-0.081"
function lapText(ms) { ms = Math.max(0, Math.round(ms)); var m = Math.floor(ms / 60000), s = (ms % 60000) / 1000; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); }
function secText(ms) { return (Math.max(0, ms) / 1000).toFixed(3); }
function deltaText(ms) { return (ms <= 0 ? '-' : '+') + (Math.abs(ms) / 1000).toFixed(3); }
function sum(a) { return a.reduce(function (x, y) { return x + (y || 0); }, 0); }

var holdUntil = 0, held = null; // a finished lap, shown for a few seconds
function draw() {
  var f = Kit.fields(), n = sectors(), now = Date.now();
  var isHold = held && now < holdUntil;
  if (held && !isHold) held = null;
  var splits = isHold ? held.splits : arr('splits').slice(0, n), sc = isHold ? held.sc : arr('sc');
  var e = elapsed(), run = running(), lap = Math.max(1, +Kit.get('lap', 1) || 1);
  el('lap').textContent = (f.lapWord || 'Lap') + ' ' + (isHold ? lap - 1 : lap);
  var live = el('live');
  live.className = 'lab' + (run && !isHold ? ' pulse' : ' dim');
  live.textContent = isHold ? 'Lap complete' : run ? 'Sector ' + Math.min(n, splits.length + 1) + ' live' : e > 0 ? 'Paused' : 'Ready';
  var t = el('t'), dl = el('dl');
  t.textContent = lapText(isHold ? held.time : e);
  t.className = isHold ? 'hold' : '';
  // gap to the best lap: at the last sector line crossed (or, after the lap, to the best before it)
  var dtxt = '', neg = false;
  if (isHold && held.delta != null) { dtxt = deltaText(held.delta); neg = held.delta <= 0; }
  else if (!isHold) {
    var ref = arr('bestRef'), i = splits.length - 1;
    if (i >= 0 && ref[i] != null) { var d = sum(splits.slice(0, i + 1)) - ref[i]; dtxt = deltaText(d); neg = d <= 0; }
  }
  dl.textContent = dtxt; dl.className = 'dl' + (dtxt ? (neg ? ' neg' : ' pos') : '');
  var cells = '';
  for (var s = 0; s < n; s++) {
    var done = splits[s] != null;
    cells += '<div class="cell"><span class="lab">S' + (s + 1) + '</span><b>' + (done ? secText(splits[s]) : '--.---') + '</b><i style="background:' + (done ? (sc[s] || GREEN) : GREY) + '"></i></div>';
  }
  el('sec').innerHTML = cells;
  var best = Kit.get('best', null), last = Kit.get('last', null), cnt = +Kit.get('laps', 0), tot = +Kit.get('total', 0);
  el('best').textContent = best != null ? lapText(best) : '-:--.---';
  el('last').textContent = last != null ? lapText(last) : '-:--.---';
  el('avg').textContent = cnt ? lapText(tot / cnt) : '-:--.---';
}

function finishLap(time, splits, sc) {
  var best = Kit.get('best', null), ref = arr('bestRef');
  var delta = best != null ? time - best : null;
  if (best == null || time < best) {
    Kit.put('best', time);
    var cum = [], acc = 0;
    splits.forEach(function (x) { acc += x; cum.push(acc); });
    Kit.put('bestRef', cum);
  }
  Kit.put('last', time);
  Kit.put('laps', (+Kit.get('laps', 0)) + 1);
  Kit.put('total', (+Kit.get('total', 0)) + time);
  Kit.put('prevSectors', splits);
  held = { time: time, delta: delta, splits: splits, sc: sc };
  holdUntil = Date.now() + Math.max(1, +Kit.fields().hold || 6) * 1000;
  Kit.put('lap', (+Kit.get('lap', 1) || 1) + 1);
  Kit.put('splits', []); Kit.put('sc', []);
  Kit.put('lapStart', Date.now());
}

lightair.on('button', function (name) {
  var now = Date.now(), n = sectors();
  if (name === 'start' && !running()) {
    Kit.put('lapStart', now - (+Kit.get('elapsed', 0) || 0));
    Kit.put('running', true);
    if (Kit.get('lap', null) == null) Kit.put('lap', 1);
  }
  if (name === 'pause' && running()) { Kit.put('elapsed', elapsed()); Kit.put('running', false); }
  if (name === 'restartLap') { Kit.put('splits', []); Kit.put('sc', []); Kit.put('elapsed', 0); Kit.put('lapStart', now); held = null; }
  if (name === 'reset') {
    ['running', 'elapsed', 'lapStart', 'lap', 'splits', 'sc', 'best', 'bestRef', 'last', 'laps', 'total', 'prevSectors', 'bestSectors'].forEach(function (k) { Kit.put(k, null); });
    held = null;
  }
  if (name === 'split' && running()) {
    var e = elapsed(), splits = arr('splits').slice(0, n), sc = arr('sc').slice(0, n), i = splits.length;
    var dur = e - sum(splits), bests = arr('bestSectors').slice(), prev = arr('prevSectors');
    var col = bests[i] == null || dur < bests[i] ? VIOLET : prev[i] != null && dur <= prev[i] ? GREEN : AMBER;
    if (bests[i] == null || dur < bests[i]) bests[i] = dur;
    Kit.put('bestSectors', bests);
    splits.push(dur); sc.push(col);
    if (splits.length >= n) finishLap(e, splits, sc);
    else { Kit.put('splits', splits); Kit.put('sc', sc); }
  }
  draw();
});
lightair.on('storage', draw);
Kit.onFields(draw);
setInterval(draw, 50);
