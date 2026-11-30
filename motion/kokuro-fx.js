/* ==========================================================================
   KOKURO FX  (v1): the storefront's tactile motion system.

   Built on the ideas in Sakuga VFX (https://github.com/finktheartist/sakuga-vfx, MIT):
   ordinary controls that squash and overshoot on springs, with drawn effects (smoke,
   impact bursts, slashes, crystal chips, speed lines, accent wedges) and sound-effect
   lettering on one canvas over the page. This file re-implements that vocabulary for
   Kokuro: ivory, crimson and black instead of lavender and pink, claw slashes, and
   katakana lettering set in the brand serif (Human Mode) or in woof words (Furry Mode).

   Everything is delegated, so existing components need no per-component wiring.
   Opt in or tune with attributes:

     data-fx="hit|btn|btn2|chip|swatch|icon|step|card|nav|none"   force a reaction level
     data-fx="landing"        dust puffs when a revealed block lands (scroll)

   API (window.KokuroFX): burst puff shards slash lines ticks ring kira wob sfx check
                          toast(msg) celebrate(el) shake(el) kick(el) impact(mode) fly(...)

   Rules (from Sakuga, kept): springs not easings for anything the hand moves; things leave
   by shrinking, never by fading; squash keeps volume; state changes never wait on effects;
   effects follow intent (big on commits, quiet on browsing).
   Tiers (shared with KokuroMotion): none = reduced motion, nothing moves; lite = squash and
   wedges only; full = everything.
   ========================================================================== */
(function () {
  'use strict';
  if (window.KokuroFX) return;
  var doc = document, root = doc.documentElement;

  /* ---------- tier ---------- */
  var reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  var coarse = matchMedia('(pointer: coarse)').matches;
  function tier() {
    if (reduceMQ.matches) return 'none';
    var K = window.KokuroMotion;
    if (K && K.tier) return K.tier();
    var n = navigator;
    return (n.connection && n.connection.saveData) || (n.deviceMemory && n.deviceMemory <= 2) || (n.hardwareConcurrency && n.hardwareConcurrency <= 2) ? 'lite' : 'full';
  }
  var T = tier();
  reduceMQ.addEventListener && reduceMQ.addEventListener('change', function () { T = tier(); });
  var on = function () { return T !== 'none'; };
  var rich = function () { return T === 'full'; };
  var S = function () { return coarse ? 0.8 : 1; };

  /* ---------- math ---------- */
  var TAU = Math.PI * 2;
  var clamp = function (v, a, b) { return Math.min(b === undefined ? 1 : b, Math.max(a === undefined ? 0 : a, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var rnd = function (a, b) { return b === undefined ? Math.random() * (a === undefined ? 1 : a) : a + Math.random() * (b - a); };
  var out = function (t) { return 1 - Math.pow(1 - t, 3); };
  var inn = function (t) { return t * t * t; };
  var back = function (t) { return 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2); };

  // A spring: what makes a control overshoot and settle instead of stopping dead.
  function Spring(x, k, d) { this.x = x; this.v = 0; this.to = x; this.k = k; this.d = d; }
  Spring.prototype.step = function (dt) {
    if (!(dt > 0)) return this.x;
    for (var n = Math.ceil(dt / 0.008), h = dt / n; n--;) { this.v += (-this.k * (this.x - this.to) - this.d * this.v) * h; this.x += this.v * h; }
    return this.x;
  };

  /* ---------- palette (follows the theme) ---------- */
  var P = { fill: '#F5F2ED', shade: '#8E1119', line: '#0B0B0B', accent: '#D71925', ink: '#0B0B0B' };
  var W = { hit: 'ドン', click: 'カチッ', skid: 'ズザッ', swish: 'シュッ', rumble: 'ゴゴゴ', pop: 'ポン' };
  function theme() {
    var furry = !!doc.querySelector('[data-theme="furry"]');
    P.shade = furry ? '#6B2D3C' : '#8E1119';
    W.hit = furry ? 'ワン!' : 'ドン'; W.click = furry ? 'ポン' : 'カチッ'; W.pop = furry ? 'ワフ' : 'ポン';
    return furry;
  }
  function fontStack() {
    var v = '';
    try { v = getComputedStyle(root).getPropertyValue('--k-font-jp').trim(); } catch (e) {}
    return (v ? v + ',' : '') + '"Noto Serif JP","Yu Mincho","Hiragino Mincho ProN","Noto Sans JP",serif';
  }

  /* ---------- canvas + clock ---------- */
  var cv = null, g = null, dpr = 1, live = [], dirty = false, running = false, lastMs = 0;
  var frames = new Set();
  function size() { dpr = Math.min(2, window.devicePixelRatio || 1); if (cv) { cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr); } }
  function ensure() {
    if (cv || !doc.body) return !!cv;
    cv = doc.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483001';
    doc.body.appendChild(cv); g = cv.getContext('2d'); size();
    return true;
  }
  window.addEventListener('resize', size, { passive: true });
  function start() { if (running) return; running = true; lastMs = performance.now(); requestAnimationFrame(loop); }
  function loop(ms) {
    var dt = clamp((ms - lastMs) / 1000, 0, 0.034); lastMs = ms;
    frames.forEach(function (f) { f(dt); });
    paint(dt);
    if (!frames.size && !live.length && !dirty) { running = false; return; }
    requestAnimationFrame(loop);
  }
  function paint(dt) {
    if (!cv) return;
    if (!live.length) { if (dirty) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); dirty = false; } return; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); g.lineJoin = g.lineCap = 'round';
    live = live.filter(function (p) { return !p.dead && (p.t += dt) < p.life; });
    for (var i = 0; i < live.length; i++) { var p = live[i]; g.save(); p.draw(p.t / p.life, p.t, dt); g.restore(); }
    dirty = true;
  }
  function add(life, draw) {
    if (!on() || !ensure()) return null;
    if (live.length > 140) return null; // hard cap: never let a mash of clicks pile up
    var p = { t: 0, life: life, draw: draw };
    live.push(p); start(); return p;
  }
  function later(ms, fn) { setTimeout(fn, ms); }

  /* ---------- drawing primitives (two tones and a line) ---------- */
  function blob(cs, lw, o) {
    o = o || {}; lw = lw || 1.5;
    var u = new Path2D(); cs.forEach(function (c) { if (c[2] > 0.3) { u.moveTo(c[0] + c[2], c[1]); u.arc(c[0], c[1], c[2], 0, TAU); } });
    g.save(); g.lineWidth = lw * 2; g.strokeStyle = P.line; g.stroke(u); g.restore();
    g.save(); g.clip(u); g.fillStyle = P.shade; g.fillRect(-1e4, -1e4, 2e4, 2e4);
    var r = cs[0] ? cs[0][2] : 8, lx = o.lx === undefined ? -1 : o.lx, deep = o.deep || 1;
    g.save(); g.translate(lx * r * 0.2 * deep, -r * 0.26 * deep); g.fillStyle = P.fill; g.fill(u); g.restore();
    if (o.arcs) { g.strokeStyle = P.line; g.lineWidth = lw * 0.75; g.beginPath(); cs.forEach(function (c) { if (c[2] > 3) { g.moveTo(c[0] + Math.cos(-2.7) * c[2], c[1] + Math.sin(-2.7) * c[2]); g.arc(c[0], c[1], c[2], -2.7, -0.5); } }); g.stroke(); }
    g.restore();
  }
  function shape(path, lw, off, fill) {
    lw = lw || 1.5; off = off === undefined ? 3 : off;
    g.save(); g.lineWidth = lw * 2; g.strokeStyle = P.line; g.stroke(path); g.restore();
    g.save(); g.clip(path); g.fillStyle = P.shade; g.fillRect(-1e4, -1e4, 2e4, 2e4); g.translate(-off * 0.7, -off); g.fillStyle = fill || P.fill; g.fill(path); g.restore();
  }

  /* ---------- effects ---------- */
  // smoke puff: lobes swell with overshoot, roll, shrink away
  function puff(x, y, o) {
    o = o || {}; var n = o.n || 5, size = (o.size || 13) * S(), vx = o.vx || 0, vy = o.vy === undefined ? -18 : o.vy, life = o.life || 0.8, spread = o.spread || 1;
    var lobes = []; for (var i = 0; i < n; i++) lobes.push({ a: (i / n) * TAU + rnd(0.6), d: rnd(0.25, 0.9) * size * spread, r: rnd(0.55, 1) * size, ph: rnd(TAU), sp: rnd(0.6, 1.3) });
    lobes.unshift({ a: 0, d: 0, r: size, ph: 0, sp: 1 });
    add(life, function (k, t) {
      var grow = back(clamp(t / 0.22)), die = 1 - inn(clamp((k - 0.55) / 0.45)), px = x + vx * out(k) * life, py = y + vy * out(k) * life;
      blob(lobes.map(function (l) { return [px + Math.cos(l.a + t * 0.9 * l.sp) * l.d * (0.5 + out(k) * 0.9), py + Math.sin(l.a + t * 0.9 * l.sp) * l.d * (0.5 + out(k) * 0.9) - out(k) * 5 * l.sp, l.r * grow * die * (1 + Math.sin(t * 9 + l.ph) * 0.05)]; }), 1.5, { lx: 0.5, arcs: size > 6.5, deep: 1.5 });
    });
  }
  // the impact star: crimson needles, a shadow star, an ivory star on top; leaves by thinning
  function burst(x, y, o) {
    o = o || {}; var r = (o.r || 44) * S(), spikes = o.spikes || 13, life = o.life || 0.34, j = [], i;
    for (i = 0; i < spikes * 2; i++) j.push(i % 2 ? rnd(0.34, 0.5) : rnd(0.75, 1.15));
    var rot = rnd(TAU), pins = []; for (i = 0; i < 8; i++) pins.push({ a: i / 8 * TAU + rnd(0.5), l: rnd(1.25, 1.75), w: rnd(0.03, 0.055) });
    function star(R, turn, inner) { var p = new Path2D(); j.forEach(function (m, i2) { var a = rot + turn + (i2 / j.length) * TAU, rr = R * (i2 % 2 ? m * (inner || 1) : m); p[i2 ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr); }); p.closePath(); return p; }
    add(life, function (k) {
      var R = r * out(clamp(k / 0.3)), hollow = 1 + inn(clamp((k - 0.35) / 0.65)) * 1.3, r0 = R * 0.6 * Math.min(1.9, hollow);
      g.save(); g.fillStyle = P.accent; g.beginPath();
      pins.forEach(function (n) { var l = R * n.l; if (l <= r0) return; g.moveTo(x + Math.cos(n.a - n.w) * r0, y + Math.sin(n.a - n.w) * r0); g.lineTo(x + Math.cos(n.a) * l, y + Math.sin(n.a) * l); g.lineTo(x + Math.cos(n.a + n.w) * r0, y + Math.sin(n.a + n.w) * r0); });
      g.fill(); g.restore();
      var big = star(R * 1.16, 0.19, hollow); g.save(); g.fillStyle = P.shade; g.fill(big); g.strokeStyle = P.line; g.lineWidth = 1.2; g.stroke(big); g.restore();
      shape(star(R * 0.84, 0, hollow), 1.4, 3);
    });
  }
  // crystal chips, tumbling and falling
  function shards(x, y, o) {
    o = o || {}; var n = Math.round((o.n || 7) * (rich() ? 1 : 0.5)), speed = (o.speed || 190) * S(), size = (o.size || 5) * S(), life = o.life || 0.75, dir = o.dir === undefined ? -Math.PI / 2 : o.dir, arc = o.arc || Math.PI, grav = o.grav || 420;
    for (var i = 0; i < n; i++) (function () {
      var a = dir + rnd(-arc, arc) / 2, v = speed * rnd(0.5, 1.15), s = size * rnd(0.6, 1.4), spin = rnd(-7, 7);
      var pts = [[-1.4, 0.1], [-0.6, -0.7], [1.2, -0.45], [1.5, 0.15], [0.4, 0.75]].map(function (q) { return [q[0] * rnd(0.8, 1.2), q[1] * rnd(0.8, 1.2)]; });
      add(life * rnd(0.7, 1), function (k, t) {
        var px = x + Math.cos(a) * v * t, py = y + Math.sin(a) * v * t + grav * t * t, sc = s * (1 - inn(clamp((k - 0.6) / 0.4)));
        g.translate(px, py); g.rotate(spin * t + a);
        var p = new Path2D(); pts.forEach(function (q, qi) { p[qi ? 'lineTo' : 'moveTo'](q[0] * sc, q[1] * sc); }); p.closePath(); shape(p, 1.1, sc * 0.45, P.fill);
      });
    })();
  }
  function ring(x, y, o) {
    o = o || {}; var rx = (o.rx || 40) * S(), ry = (o.ry === undefined ? 12 : o.ry) * S(), life = o.life || 0.5, w = o.w || 5, col = o.col || P.fill;
    add(life, function (k) { var s = out(k), lw = w * (1 - k); g.beginPath(); g.ellipse(x, y, rx * (0.3 + s), ry * (0.3 + s), 0, 0, TAU); g.strokeStyle = P.line; g.lineWidth = lw + 2.4; g.stroke(); g.strokeStyle = col; g.lineWidth = lw; if (lw > 0.3) g.stroke(); });
  }
  // a slash: a crescent whose head races ahead and whose tail catches up (the claw cut)
  function slash(x, y, o) {
    o = o || {}; var len = (o.len || 110) * (o.big ? 1 : S()), ang = o.ang === undefined ? -0.5 : o.ang, life = o.life || 0.42, thick = (o.thick || 15) * (o.big ? 1 : S()), c = o.col || P.accent;
    var R = len * 0.9, cx = x - Math.cos(ang - Math.PI / 2) * R * 0.86, cy = y - Math.sin(ang - Math.PI / 2) * R * 0.86, a0 = ang - Math.PI / 2 - 0.62, sweep = 1.24;
    add(life, function (k) {
      var head = out(clamp(k / 0.42)), tail = inn(clamp((k - 0.22) / 0.78)); if (head - tail < 0.01) return;
      function cres(Tk) { var p = new Path2D(), N = 26, i; for (i = 0; i <= N; i++) { var u = lerp(tail, head, i / N), a = a0 + sweep * u; p[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * R, cy + Math.sin(a) * R); } for (i = N; i >= 0; i--) { var q = i / N, u2 = lerp(tail, head, q), a2 = a0 + sweep * u2, rr = R - Tk * Math.pow(Math.sin(q * Math.PI), 0.7); p.lineTo(cx + Math.cos(a2) * rr, cy + Math.sin(a2) * rr); } p.closePath(); return p; }
      g.save(); g.fillStyle = c; g.fill(cres(thick)); g.restore(); g.fillStyle = P.fill; g.fill(cres(thick * 0.42));
      g.strokeStyle = P.line; g.lineWidth = 1.3; g.stroke(cres(thick));
    });
  }
  // speed lines: strokes that shoot one way and thin away
  function lines(x, y, o) {
    o = o || {}; var n = Math.round((o.n || 7) * (rich() ? 1 : 0.5)), dir = o.dir === undefined ? Math.PI : o.dir, len = (o.len || 46) * S(), spread = (o.spread || 26) * S(), life = o.life || 0.3;
    for (var i = 0; i < n; i++) (function () {
      var off = rnd(-spread, spread), l = len * rnd(0.5, 1.3), d = rnd(0, 0.25), w = rnd(1, 2.6);
      add(life, function (k) { var kk = clamp((k - d) / (1 - d)), a = out(kk), b = inn(kk), px = x - Math.sin(dir) * off, py = y + Math.cos(dir) * off; g.strokeStyle = o.col || P.line; g.lineWidth = w * (1 - b); if (kk <= 0) return; g.beginPath(); g.moveTo(px + Math.cos(dir) * l * b * 1.4, py + Math.sin(dir) * l * b * 1.4); g.lineTo(px + Math.cos(dir) * l * (0.2 + a * 1.2), py + Math.sin(dir) * l * (0.2 + a * 1.2)); g.stroke(); });
    })();
  }
  // accent wedges that point at something and fly off it
  function ticks(x, y, o) {
    o = o || {}; var n = o.n || 3, r = (o.r || 16) * S(), len = (o.len || 9) * S(), dir = o.dir === undefined ? -0.9 : o.dir, life = o.life || 0.4, fan = o.fan || 0.42;
    add(life, function (k) {
      var a = out(clamp(k / 0.5)), b = inn(clamp((k - 0.4) / 0.6)); g.save(); g.fillStyle = P.accent; g.beginPath();
      for (var i = 0; i < n; i++) { var an = dir + (i - (n - 1) / 2) * fan, r0 = r + len * b * 1.25, r1 = r + len * a * 1.25, hw = 0.07 + 2.2 / (r1 + 8); if (r1 - r0 < 0.6) continue; g.moveTo(x + Math.cos(an) * r0, y + Math.sin(an) * r0); g.lineTo(x + Math.cos(an - hw) * r1, y + Math.sin(an - hw) * r1); g.lineTo(x + Math.cos(an + hw) * r1, y + Math.sin(an + hw) * r1); g.closePath(); }
      g.fill(); g.restore();
    });
  }
  // two little arcs beside something that has just stopped
  function wob(x, y, o) {
    o = o || {}; var dir = o.dir || 1, r = (o.r || 16) * S(), life = o.life || 0.45;
    add(life, function (k) { g.strokeStyle = P.fill; g.lineWidth = 2.2 * (1 - k); if (g.lineWidth < 0.2) return; g.beginPath(); [0, 7].forEach(function (d) { var rr = r + d + out(k) * 8, c = dir > 0 ? 0 : Math.PI; g.moveTo(x - dir * r + Math.cos(c - 0.45) * rr, y + Math.sin(c - 0.45) * rr); g.arc(x - dir * r, y, rr, c - 0.45, c + 0.45); }); g.stroke(); });
  }
  // a four-pointed glint
  function kira(x, y, o) {
    o = o || {}; var r = (o.r || 9) * S(), life = o.life || 0.6;
    add(life, function (k, t) { var s = r * Math.pow(Math.sin(k * Math.PI), 0.6), q = s * 0.16, p = new Path2D(); g.translate(x, y); g.rotate(Math.sin(t * 3) * 0.2); p.moveTo(0, -s); p.quadraticCurveTo(q, -q, s * 0.7, 0); p.quadraticCurveTo(q, q, 0, s); p.quadraticCurveTo(-q, q, -s * 0.7, 0); p.quadraticCurveTo(-q, -q, 0, -s); g.save(); g.fillStyle = P.fill; g.fill(p); g.restore(); g.strokeStyle = P.accent; g.lineWidth = 2; g.stroke(p); });
  }
  // a tick that draws itself (confirmation)
  function check(x, y, o) {
    o = o || {}; var s = (o.size || 30) * S(), life = o.life || 0.9;
    add(life, function (k) {
      var draw = out(clamp(k / 0.32)), die = 1 - inn(clamp((k - 0.7) / 0.3)), sc = s * die; if (sc < 1) return;
      var p0 = [-0.9, 0.05], p1 = [-0.28, 0.62], p2 = [1, -0.7], pts = [p0, p1, p2], tot = 0.8 + 1.5, upto = draw * tot, i = 0; g.translate(x, y); g.lineCap = 'round';
      function seg(a, b, from, to) { return [lerp(a[0], b[0], from), lerp(a[1], b[1], from), lerp(a[0], b[0], to), lerp(a[1], b[1], to)]; }
      var d1 = Math.min(1, upto / 0.8), d2 = clamp((upto - 0.8) / 1.5), path = new Path2D(); path.moveTo(p0[0] * sc, p0[1] * sc); path.lineTo(lerp(p0[0], p1[0], d1) * sc, lerp(p0[1], p1[1], d1) * sc); if (d2 > 0) path.lineTo(lerp(p1[0], p2[0], d2) * sc, lerp(p1[1], p2[1], d2) * sc);
      g.strokeStyle = P.line; g.lineWidth = sc * 0.42; g.stroke(path); g.strokeStyle = P.accent; g.lineWidth = sc * 0.26; g.stroke(path);
    });
  }
  // sound-effect lettering: lands oversized, wobbles while it stays, shrinks out
  function sfx(word, x, y, o) {
    if (!rich()) return; o = o || {}; var sz = (o.size || 64) * (o.big ? 1 : S()), rot = o.rot === undefined ? -0.14 : o.rot, life = o.life || 0.95;
    var sp = new Spring(0.2, 520, 17); sp.to = 1; var lastT = 0, font = '900 ' + sz + 'px ' + fontStack();
    add(life, function (k, t) {
      var sc = sp.step(t - lastT) * (1 - inn(clamp((k - 0.86) / 0.14))); lastT = t; if (sc < 0.02) return;
      g.translate(x + Math.sin(t * 31) * 0.8, y + Math.cos(t * 27) * 0.8); g.rotate(rot + Math.sin(t * 6) * 0.03); g.scale(sc, sc);
      g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.lineWidth = sz * 0.2; g.strokeStyle = P.line; g.strokeText(word, sz * 0.05, sz * 0.05);
      g.fillStyle = P.accent; g.fillText(word, sz * 0.05, sz * 0.05);          // offset crimson print plate
      g.strokeText(word, 0, 0); g.fillStyle = o.col || P.fill; g.fillText(word, 0, 0);
    });
  }

  /* ---------- element motion: press, release, kick ---------- */
  var PRESS = '.k-btn,.k-chip,.k-swatch,.k-link,.kcw-btn,.kcw-step button,.kcw-x,.kcw-thumb,.kcw-rm,.kd-step button,.kd-th,.kh-icon,.kh-link,.kh-logo,.kh-mode,.sp-view button,.kfl-cat,.kfp-tab,.kfp-x,.kcc-media';
  var PARAMS = { hit: { low: 0.8, wide: 0.55 }, btn: { low: 0.84, wide: 0.5 }, btn2: { low: 0.88, wide: 0.45 }, chip: { low: 0.86, wide: 0.5 }, swatch: { low: 0.78, wide: 0.5 }, icon: { low: 0.78, wide: 0.5 }, step: { low: 0.8, wide: 0.5 }, card: { low: 0.975, wide: 0.3 }, nav: { low: 0.9, wide: 0.4 } };
  var states = new WeakMap(), activeSt = new Set();
  function levelOf(el) {
    var a = el.getAttribute('data-fx'); if (a) return a;
    if (el.matches('.kcc-media,.kcw-thumb,.kd-th')) return 'card';
    if (el.matches('.k-chip,.kfl-cat')) return 'chip';
    if (el.matches('.k-swatch')) return 'swatch';
    if (el.matches('.kh-link,.k-link,.kh-logo,.kcw-rm')) return 'nav';
    if (el.matches('.kh-icon,.kcw-x,.kfp-x,.kfp-tab,.kh-mode,.sp-view button')) return 'icon';
    if (el.matches('.kd-step button,.kcw-step button')) return 'step';
    if (el.matches('.k-btn,.kcw-btn')) {
      if (el.getAttribute('type') === 'submit') return 'btn';   // form submits: the big moment is the confirmation, not the click (it may fail validation)
      if (/add to cart|place order|start a commission|submit|checkout|send|obviously/i.test((el.textContent || '').trim())) return 'hit';
      if (el.matches('.k-btn--ghost,.kcw-ghost')) return 'btn2';
      return 'btn';
    }
    return 'btn2';
  }
  function stOf(el, level) {
    var s = states.get(el);
    if (!s) { s = { el: el, y: new Spring(1, 520, 15), p: new Spring(1, 300, 12), r: new Spring(0, 260, 10), low: 0.84, wide: 0.5 }; states.set(el, s); }
    var q = PARAMS[level] || PARAMS.btn; s.low = q.low; s.wide = q.wide; return s;
  }
  function wake(s) { activeSt.add(s); frames.add(stepPress); start(); }
  function stepPress(dt) {
    activeSt.forEach(function (s) {
      var y = s.y.step(dt), p = s.p.step(dt), r = s.r.step(dt);
      var still = Math.abs(y - 1) < 0.001 && Math.abs(s.y.v) < 0.01 && Math.abs(p - 1) < 0.001 && Math.abs(s.p.v) < 0.01 && Math.abs(r) < 0.02 && Math.abs(s.r.v) < 0.1;
      if (still || !s.el.isConnected) { s.el.style.scale = ''; s.el.style.rotate = ''; activeSt.delete(s); }
      else { s.el.style.scale = ((1 + (1 - y) * s.wide) * p).toFixed(4) + ' ' + (y * p).toFixed(4); s.el.style.rotate = r.toFixed(3) + 'deg'; }
    });
    if (!activeSt.size) frames.delete(stepPress);
  }
  function busyOK(el) { return !el.hasAttribute('data-k-run') && !el.disabled && el.getAttribute('aria-disabled') !== 'true'; }
  var held = null;
  doc.addEventListener('pointerdown', function (e) {
    if (!on() || (e.button && e.button !== 0)) return;
    var el = e.target.closest && e.target.closest(PRESS); if (!el || !busyOK(el)) return;
    var lv = levelOf(el); if (lv === 'none') return;
    var s = stOf(el, lv); s.y.to = s.low; held = el; wake(s);
  }, true);
  function letGo() { if (!held) return; var s = states.get(held); if (s) { s.y.to = 1; wake(s); } held = null; }
  doc.addEventListener('pointerup', letGo, true);
  doc.addEventListener('pointercancel', letGo, true);
  doc.addEventListener('pointerout', function (e) { if (held && !held.contains(e.relatedTarget)) letGo(); }, true);
  // a kick: pop up and wobble (used by clicks, and anything that should "react")
  function kick(el, amt) {
    if (!on() || !el) return; var s = stOf(el, el.matches && el.matches(PRESS) ? levelOf(el) : 'btn');
    s.y.to = 1; s.y.x = Math.min(s.y.x, 0.9); s.p.v += (amt || 3.2); s.r.v += rnd(-45, 45); wake(s);
  }
  // quick one-shot animations on elements the framework owns (WAAPI: no leftover inline style)
  function pop(el, strong) {
    if (!on() || !el || !el.animate) return;
    try { el.animate(strong ? [{ scale: '1' }, { scale: '1.45 .7' }, { scale: '.86 1.2' }, { scale: '1.1 .95' }, { scale: '1' }] : [{ scale: '1' }, { scale: '1.25 .85' }, { scale: '.94 1.08' }, { scale: '1' }], { duration: strong ? 520 : 380, easing: 'cubic-bezier(.3,1.4,.5,1)' }); } catch (e) {}
  }
  function shake(el) {
    if (!on() || !el || !el.animate) return;
    try { el.animate([{ translate: '0 0' }, { translate: '-9px 0' }, { translate: '8px 0' }, { translate: '-6px 0' }, { translate: '4px 0' }, { translate: '-2px 0' }, { translate: '0 0' }], { duration: 440, easing: 'cubic-bezier(.3,.7,.4,1)' }); } catch (e) {}
  }
  var pt = function (el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, l: r.left, t: r.top, r: r.right, b: r.bottom }; };

  /* ---------- reactions on click ---------- */
  var lastClick = { x: 0, y: 0 };
  function flash(el) { if (!el.classList) return; el.classList.add('kfx-inv'); later(70, function () { el.classList.remove('kfx-inv'); }); }
  doc.addEventListener('click', function (e) {
    if (!on()) return;
    var el = e.target.closest && e.target.closest(PRESS); if (!el || !busyOK(el)) return;
    theme();
    var lv = levelOf(el); if (lv === 'none') return;
    var c = pt(el), x = e.detail ? e.clientX : c.x, y = e.detail ? e.clientY : c.y; lastClick = { x: x, y: y };
    kick(el, lv === 'hit' ? 4.5 : lv === 'card' ? 1 : 3);
    if (!e.detail) { var s = stOf(el, lv); s.y.x = s.low; s.y.to = 1; wake(s); }   // keyboard activation still gets the press
    var rr = rich();
    if (lv === 'hit') {
      flash(el); burst(x, y, { r: 46 });
      ticks(x, y, { n: 3, r: 28, dir: -0.9 }); ticks(x, y, { n: 2, r: 30, dir: 2.3, fan: 0.5 });
      if (rr) {
        puff(c.l + 10, c.b - 4, { size: 11, vx: -26, vy: -8, n: 4 }); puff(c.r - 10, c.b - 4, { size: 11, vx: 26, vy: -8, n: 4 });
        sfx(W.hit, clamp(x + 56, 60, innerWidth - 60), Math.max(54, y - 52), { size: 54 });
      }
      if (/add to cart/i.test(el.textContent || '')) addToCart(c);
    } else if (lv === 'btn') {
      ticks(x, y, { n: 3, r: 20, dir: -0.9 }); if (rr) puff(x, c.b - 2, { size: 8, vy: -10, n: 3, life: 0.6 });
    } else if (lv === 'btn2') {
      ticks(x, y, { n: 3, r: 18, dir: -0.9 });
    } else if (lv === 'chip') {
      ticks(x, y, { n: 2, r: 14, len: 7, dir: -1.2 });
    } else if (lv === 'swatch') {
      ring(c.x, c.y, { rx: 20, ry: 20, life: 0.45, w: 3 }); kira(c.x + 10, c.y - 10, { r: 8 });
    } else if (lv === 'icon') {
      if (rr) puff(x, y, { size: 6, n: 3, vy: -8, life: 0.55 }); ticks(x, y, { n: 3, r: 16, len: 7 });
    } else if (lv === 'step') {
      ticks(x, y, { n: 2, r: 14, len: 7, dir: -1.2 });
    }
    // gallery + colour changes: a claw wipe across the product photo
    if (el.closest && el.closest('.kd-grid') && el.matches('.kd-th,.k-swatch')) { later(40, wipeStage); }
  }, true);
  function wipeStage() {
    var img = doc.querySelector('.kd-stage img'); if (!img || !img.animate) return;
    try { img.animate([{ clipPath: 'polygon(0 0,0 0,-18% 100%,0 100%)', scale: '1.08' }, { clipPath: 'polygon(0 0,118% 0,100% 100%,-18% 100%)', scale: '1' }], { duration: 520, easing: 'cubic-bezier(.2,.9,.25,1)' }); } catch (e) {}
    var r = pt(img.closest('.kd-stage') || img); slash(r.l + r.w * 0.4, r.t + r.h * 0.5, { len: r.w * 0.8, ang: -0.6, life: 0.4, thick: 18, big: true });
  }

  /* ---------- add to cart: the product flies into the cart ---------- */
  function cartTarget() {
    var lines = doc.querySelectorAll('.kcw-line');
    var th = lines.length ? lines[lines.length - 1].querySelector('.kcw-thumb') : null;
    var el = th || doc.querySelector('.kcw-title') || doc.querySelector('.kh-icon[aria-label^="View cart"]');
    if (!el) return null; var r = pt(el);
    return { x: clamp(r.x, 40, innerWidth - 40), y: clamp(r.y, 90, innerHeight - 90), el: th };
  }
  function addToCart(from) {
    if (!rich()) return;
    var img = doc.querySelector('.kd-stage img'), src = img ? img.currentSrc || img.src : '';
    var cartBtn = doc.querySelector('.kh-icon[aria-label^="View cart"]');
    later(260, function () {                                   // after the drawer has sprung open and the line exists
      var t0 = cartTarget() || (cartBtn && pt(cartBtn)); if (!t0) return;
      fly({ x: from.x, y: from.y }, src, cartTarget, function (tg) {
        var T2 = tg || t0; theme();
        burst(T2.x, T2.y, { r: 34, life: 0.3 }); ring(T2.x, T2.y, { rx: 36, ry: 36, life: 0.5, w: 4 }); ticks(T2.x, T2.y, { n: 4, r: 30, dir: -1.2, fan: 0.6 });
        puff(T2.x, T2.y + 20, { size: 9, n: 4, vy: -14 });
        if (T2.el) pop(T2.el, true);
        var cnt = doc.querySelector('.kh-count'); if (cnt) pop(cnt, true);
        var ic = doc.querySelector('.kh-icon[aria-label^="View cart"]'); if (ic) kick(ic, 3);
      });
    });
  }
  function fly(a, src, targetFn, done) {
    var el = doc.createElement('div'); el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:0;top:0;width:76px;height:96px;margin:-48px 0 0 -38px;z-index:2147483000;pointer-events:none;border:2px solid ' + P.accent + ';background:#1A1A1A center/cover no-repeat;clip-path:polygon(12% 0,100% 0,88% 100%,0 100%);will-change:transform';
    if (src) el.style.backgroundImage = 'url("' + src.replace(/"/g, '%22') + '")';
    doc.body.appendChild(el);
    var t = 0, dur = 0.66, trail = 0, tg = targetFn() || { x: a.x, y: a.y - 200 };
    function pos(u, tgt) { var cx = (a.x + tgt.x) / 2 + (tgt.x < a.x ? -60 : 60), cy = Math.min(a.y, tgt.y) - 170, i = 1 - u; return [i * i * a.x + 2 * i * u * cx + u * u * tgt.x, i * i * a.y + 2 * i * u * cy + u * u * tgt.y]; }
    function step(dt) {
      t += dt; tg = targetFn() || tg; var k = clamp(t / dur), u;
      if (k < 0.16) u = -0.05 * Math.sin(k / 0.16 * Math.PI); else u = inn((k - 0.16) / 0.84) * 0.6 + out((k - 0.16) / 0.84) * 0.4 * (k > 0.7 ? 1 : 0.2);
      u = clamp(u, -0.06, 1);
      var p = pos(u, tg), q = pos(clamp(u + 0.02, 0, 1), tg), ang = Math.atan2(q[1] - p[1], q[0] - p[0]), spd = Math.hypot(q[0] - p[0], q[1] - p[1]) / Math.max(dt, 0.008);
      var stretch = k < 0.16 ? 1 : 1 + clamp(spd / 2600, 0, 0.8), antic = k < 0.16 ? Math.sin(k / 0.16 * Math.PI) : 0, shrink = 1 - 0.55 * clamp(k - 0.2) / 0.8;
      el.style.transform = 'translate(' + p[0].toFixed(1) + 'px,' + p[1].toFixed(1) + 'px) rotate(' + ang.toFixed(3) + 'rad) scale(' + (stretch * shrink * (1 - antic * 0.12)).toFixed(3) + ',' + (shrink / stretch * (1 + antic * 0.2)).toFixed(3) + ') rotate(' + (-ang).toFixed(3) + 'rad)';
      trail += dt; if (trail > 0.055 && k > 0.2 && k < 0.95) { trail = 0; puff(p[0], p[1], { size: 4.5, n: 3, vy: -6, life: 0.4 }); }
      if (k >= 1) { frames.delete(step); el.remove(); done && done(tg); }
    }
    frames.add(step); start();
  }

  /* ---------- toast: streaks in, lands in dust, leaves by shrinking ---------- */
  var toastEl = null, toastTimer = 0;
  function toast(msg, ms) {
    if (!doc.body) return;
    if (!toastEl) {
      toastEl = doc.createElement('div'); toastEl.className = 'kfx-toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite'); doc.body.appendChild(toastEl);
    }
    toastEl.textContent = msg; toastEl.style.display = 'block'; clearTimeout(toastTimer);
    var r = toastEl.getBoundingClientRect(); theme();
    if (on() && toastEl.animate) {
      toastEl.animate([{ translate: '0 90px', scale: '1.5 .55' }, { translate: '0 -8px', scale: '.94 1.1', offset: 0.55 }, { translate: '0 2px', scale: '1.03 .97', offset: 0.78 }, { translate: '0 0', scale: '1' }], { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1)' });
      later(250, function () { var b = pt(toastEl); puff(b.l + 14, b.b - 4, { size: 10, vx: -30, vy: -6, n: 4 }); puff(b.r - 14, b.b - 4, { size: 10, vx: 30, vy: -6, n: 4 }); sfx(W.skid, b.l + 6, b.t - 18, { size: 34 }); });
    }
    toastTimer = setTimeout(function () {
      if (on() && toastEl.animate) { var a = toastEl.animate([{ scale: '1' }, { scale: '1.06 .9', offset: 0.2 }, { scale: '0 0' }], { duration: 300, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' }); a.onfinish = function () { toastEl.style.display = 'none'; a.cancel(); }; }
      else toastEl.style.display = 'none';
    }, ms || 2600);
  }

  /* ---------- big moments ---------- */
  function celebrate(el) {
    if (!on() || !el) return; theme();
    var r = el.getBoundingClientRect(), x = clamp(r.left + Math.min(r.width, 360) * 0.32, 80, innerWidth - 80), y = clamp(r.top + 56, 100, innerHeight - 120);
    burst(x, y, { r: 96, spikes: 15, life: 0.45 });
    ticks(x, y, { n: 5, r: 70, len: 18, dir: -1.2, fan: 0.5 });
    shards(x, y, { n: 12, speed: 280, arc: Math.PI * 1.4 });
    later(80, function () { slash(x - 30, y + 20, { len: 220, ang: -0.55, life: 0.5, thick: 22, big: true }); });
    later(160, function () { slash(x + 30, y + 50, { len: 200, ang: 0.4, life: 0.5, thick: 18, big: true }); });
    if (rich()) { sfx(W.hit, clamp(x + 150, 90, innerWidth - 90), Math.max(70, y - 20), { size: 110, life: 1.1, big: false }); puff(x - 60, y + 40, { size: 16, vx: -40, vy: -12 }); puff(x + 60, y + 40, { size: 16, vx: 40, vy: -12 }); }
    check(x, y, { size: 34 });
    pop(el, true);
  }
  function fail(el) {
    if (!on() || !el) return; theme(); var r = el.getBoundingClientRect(); shake(el);
    wob(r.left + 20, r.top + 40, { dir: -1, r: 18 }); wob(r.left + 60, r.top + 40, { dir: 1, r: 18 });
    sfx(W.skid, clamp(r.left + 120, 80, innerWidth - 80), Math.max(60, r.top), { size: 64 });
  }
  // a route change: the claw cuts across the wipe as it uncovers the new page
  function impact(mode) {
    if (!rich()) return; theme(); var w = innerWidth, h = innerHeight, big = mode === 'theme', L = Math.min(w, 1000);
    slash(w * 0.18, h * 0.7, { len: L, ang: -0.52, life: big ? 0.7 : 0.5, thick: big ? 44 : 30, big: true });
    later(70, function () { slash(w * 0.34, h * 0.86, { len: L * 0.8, ang: -0.46, life: 0.5, thick: 24, big: true, col: P.fill }); });
    lines(w * 0.08, h * 0.5, { dir: 0, n: big ? 16 : 9, len: 300, spread: h * 0.38, life: 0.45, col: P.fill });
    if (big) sfx(W.hit, w / 2, h / 2, { size: Math.min(w * 0.6, 420), big: true, life: 1.1 });
  }
  function wrapMotion() {
    var K = window.KokuroMotion; if (!K || K._fx) return; K._fx = 1;
    var orig = K.transition;
    K.transition = function (o) {
      o = o || {}; var sw = o.swap;
      o.swap = function () { try { sw && sw(); } finally { try { impact(o.mode); } catch (e) {} } };
      return orig.call(K, o);
    };
    K.pulse = function (sel) { var l = doc.querySelectorAll(sel); for (var i = 0; i < l.length; i++) pop(l[i], true); };
  }

  /* ---------- text inputs: dust off the caret ---------- */
  var mctx = null, lastType = 0;
  function caretX(inp) {
    try {
      var cs = getComputedStyle(inp), r = inp.getBoundingClientRect(); mctx = mctx || doc.createElement('canvas').getContext('2d');
      mctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      var w = mctx.measureText(inp.value.slice(0, inp.selectionStart || inp.value.length)).width;
      return clamp(r.left + parseFloat(cs.paddingLeft) + w - inp.scrollLeft, r.left + 6, r.right - 6);
    } catch (e) { return null; }
  }
  doc.addEventListener('input', function (e) {
    var el = e.target; if (!rich() || coarse || !el.matches || !el.matches('input.k-field,.kh-search input,input[type=search]')) return;
    if (el.type && !/^(text|email|tel|search|url)$/.test(el.type)) return;
    var n = performance.now(); if (n - lastType < 70) return; lastType = n;
    var x = caretX(el); if (x === null) return; var r = el.getBoundingClientRect(); theme();
    puff(x, r.top + r.height * 0.72, { size: 4.5, n: 3, vy: -9, vx: rnd(-8, 8), life: 0.5 });
  }, true);

  /* ---------- observers: form feedback, dialogs, counters, loading ---------- */
  var POP_SEL = '.kh-count,.kd-price,.cg-t span:last-child,.kck-t span:last-child,.kcw-sub b,.kd-step output,.kcw-step output,.kcw-total,.cg-r span:last-child,.kck-r span:last-child,.kck-num';
  var invTimer = 0, invSeen = 0;
  function onAdded(n) {
    if (n.nodeType !== 1) return;
    var m;
    if (n.matches('.kcw-panel') || (m = n.querySelector && n.querySelector('.kcw-panel'))) {
      var pn = m || n; later(120, function () { var r = pt(pn); lines(r.l + 6, r.t + r.h * 0.5, { dir: 0, n: 10, len: 150, spread: r.h * 0.34, life: 0.4, col: P.fill }); if (rich()) { puff(r.l + 4, r.b - 30, { size: 14, vx: -20, vy: -10 }); } });
    }
    if (n.matches('.kfp') || n.querySelector && n.querySelector('.kfp-panel')) { later(260, function () { var p = doc.querySelector('.kfp-panel'); if (!p) return; var r = pt(p); theme(); burst(r.l + 20, r.t + 14, { r: 26, life: 0.3 }); sfx(W.pop, r.l + 10, r.t - 14, { size: 40 }); wob(r.l - 6, r.t + 30, { dir: -1 }); }); }
    var d = n.matches('.kq-done,.kck-done') ? n : (n.querySelector && n.querySelector('.kq-done,.kck-done'));
    if (d) { if (d.getAttribute('role') === 'alert') fail(d); else celebrate(d); }
  }
  var mo = new MutationObserver(function (list) {
    if (!on()) return;
    var invalid = false;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m.type === 'attributes') {
        if (m.attributeName === 'aria-invalid' && m.target.getAttribute('aria-invalid') === 'true') { shake(m.target); invalid = true; var r = m.target.getBoundingClientRect(); ticks(r.right - 10, r.top + r.height / 2, { n: 3, r: 14, dir: 0, fan: 0.5 }); }
        else if (m.attributeName === 'aria-pressed' && m.target.getAttribute('aria-pressed') === 'true' && m.target.matches('.k-chip,.k-swatch')) { pop(m.target); }
        continue;
      }
      if (m.type === 'childList') {
        for (var j = 0; j < m.addedNodes.length; j++) onAdded(m.addedNodes[j]);
        var host = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (host) { var b = host.closest && host.closest('button'); if (b) busyCheck(b); var pp = host.closest && host.closest(POP_SEL); if (pp && m.addedNodes.length && m.removedNodes.length) pop(pp); }
      } else if (m.type === 'characterData') {
        var h = m.target.parentElement; if (h) { var b2 = h.closest('button'); if (b2) busyCheck(b2); var p2 = h.closest(POP_SEL); if (p2) pop(p2); }
      }
    }
    if (invalid) { clearTimeout(invTimer); invTimer = setTimeout(function () { toast('Check the highlighted fields'); }, 140); }
  });
  function startObserving() {
    if (!doc.body) return;
    mo.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-invalid', 'aria-pressed'] });
    wrapMotion(); heroIntro(); landings();
  }

  // loading state: a button that says "Sending" gets a barber-pole of claw stripes and a rumble of pebbles
  function busyCheck(b) {
    var busy = /^\s*sending/i.test(b.textContent || '');
    if (busy === b.classList.contains('kfx-busy')) return;
    b.classList.toggle('kfx-busy', busy);
    if (!busy || !rich()) return;
    theme();
    (function rumble(n) {
      if (!b.isConnected || !b.classList.contains('kfx-busy') || n > 30) return;
      var r = b.getBoundingClientRect();
      shards(r.left + rnd(0.15, 0.85) * r.width, r.bottom - 4, { n: 1, speed: 70, size: 3, dir: -Math.PI / 2, arc: 0.8, grav: 260, life: 0.5 });
      if (n % 6 === 0) sfx(W.rumble, r.left + r.width / 2, r.top - 20, { size: 32, life: 0.8, rot: -0.05 });
      later(130, function () { rumble(n + 1); });
    })(0);
  }

  /* ---------- scroll: dust where a revealed block lands ---------- */
  function landings() {
    if (!rich() || !('IntersectionObserver' in window)) return;
    var seen = new WeakSet(), io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting || seen.has(e.target)) return; seen.add(e.target); io.unobserve(e.target);
        var el = e.target; later(900, function () { if (!el.isConnected) return; var r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return; theme(); puff(r.left + 14, r.bottom - 2, { size: 11, vx: -30, vy: -8, n: 4 }); ticks(r.left + 8, r.bottom - 6, { n: 3, r: 12, dir: -2.4, fan: 0.5 }); });
      });
    }, { threshold: 0.7 });
    function scan() { doc.querySelectorAll('[data-fx="landing"]').forEach(function (el) { if (!el._fxl) { el._fxl = 1; io.observe(el); } }); }
    scan(); new MutationObserver(function () { scan(); }).observe(doc.body, { childList: true, subtree: true });
  }
  // the first thing a visitor sees: the headline lands with a claw cut and a thud
  var introDone = false;
  function heroIntro() {
    if (!rich() || introDone) return;
    var tries = 0;
    (function look() {
      var h = doc.querySelector('#hp-h1'); if (!h) { if (++tries < 16) later(250, look); return; }
      introDone = true;
      later(1250, function () {
        var lines2 = h.querySelectorAll('.l'), ln = lines2.length ? lines2[lines2.length - 1] : h, rg = doc.createRange(); rg.selectNodeContents(ln);
        var r = rg.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) return; theme();
        var wx = Math.min(innerWidth - 80, r.right + 70), wy = r.top + r.height * 0.3;
        slash(r.left - 30, r.top + r.height * 0.55, { len: Math.min(560, innerWidth * 0.8), ang: -0.34, life: 0.55, thick: 30, big: true });
        later(90, function () { burst(r.right + 10, r.top + r.height * 0.45, { r: 52 }); sfx(W.hit, wx, wy, { size: innerWidth < 600 ? 56 : 84 }); shards(r.right + 10, r.top + r.height * 0.45, { n: 8, dir: -0.3 }); });
        later(150, function () { puff(r.left + 10, r.bottom - 14, { size: 13, vx: -30, vy: -10 }); puff(r.right - 10, r.bottom - 14, { size: 13, vx: 30, vy: -10 }); });
      });
    })();
  }

  /* ---------- CSS ---------- */
  var css = [
    '.kfx-toast{display:none;position:fixed;left:0;right:0;margin-inline:auto;width:fit-content;bottom:max(24px,env(safe-area-inset-bottom));z-index:2147483000;max-width:min(92vw,420px);padding:14px 22px 14px 18px;background:var(--k-bg,#0B0B0B);color:var(--k-ink,#F5F2ED);border:1px solid var(--k-line-strong,#3A3A3A);border-left:4px solid var(--k-accent,#D71925);font:700 13px/1.4 var(--k-font-body,sans-serif);letter-spacing:.12em;text-transform:uppercase;clip-path:polygon(0 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%);pointer-events:none}',
    '.kfx-inv{background:var(--k-cream,#F5F2ED)!important;color:var(--k-on-cream,#0B0B0B)!important}',
    '.k-btn.kfx-busy:disabled,.kcw-btn.kfx-busy:disabled{background:var(--k-accent,#D71925)!important;color:var(--k-on-accent,#F5F2ED)!important;position:relative;overflow:hidden}',
    '.kfx-busy::after{content:"";position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(110deg,transparent 0 14px,rgba(11,11,11,.3) 14px 28px);background-size:56px 100%;animation:kfx-stripe .55s linear infinite}',
    '@keyframes kfx-stripe{to{background-position:56px 0}}',
    '@media (hover:hover) and (prefers-reduced-motion:no-preference){.kcc-media::after{content:"";position:absolute;inset:-10% -30%;pointer-events:none;background:linear-gradient(105deg,transparent 42%,rgba(245,242,237,.34) 47%,rgba(215,25,37,.55) 51%,transparent 57%);translate:-130% 0}.kcc:hover .kcc-media::after{translate:130% 0;transition:translate .75s cubic-bezier(.2,.8,.2,1)}}',
    '@media (hover:hover) and (prefers-reduced-motion:no-preference){.kh-link>span{display:inline-block;transition:translate .38s cubic-bezier(.3,1.8,.5,1)}.kh-link:hover>span{translate:0 -3px}.kh-icon svg{transition:rotate .4s cubic-bezier(.3,1.8,.5,1)}.kh-icon:hover svg{rotate:-9deg}}',
    '.k-field:focus{box-shadow:0 3px 0 var(--k-accent,#D71925);transition:box-shadow .3s cubic-bezier(.3,1.6,.5,1)}',
    '@media (prefers-reduced-motion:no-preference){',
    '.kcw-panel{animation:kfx-drawer .66s cubic-bezier(.2,.9,.25,1) both!important;transform-origin:100% 50%}',
    '@keyframes kfx-drawer{0%{transform:translateX(105%) skewX(-9deg)}52%{transform:translateX(-2.6%) skewX(2.6deg)}76%{transform:translateX(.9%) skewX(-.7deg)}100%{transform:none}}',
    '.kfp-panel{animation:kfx-pop .72s cubic-bezier(.2,.9,.3,1) both!important;transform-origin:100% 100%}',
    '@keyframes kfx-pop{0%{opacity:0;transform:translateY(34px) scale(.7,.5) rotate(3deg)}42%{opacity:1;transform:translateY(-9px) scale(1.04,1.1) rotate(-1deg)}70%{transform:translateY(2px) scale(.99,.97)}100%{transform:none}}',
    '.kfp-tab{animation:kfx-pop .6s cubic-bezier(.2,.9,.3,1) both!important}',
    '}'
  ].join('\n');
  var st = doc.createElement('style'); st.id = 'kfx-css'; st.textContent = css; (doc.head || root).appendChild(st);

  /* ---------- boot ---------- */
  try { if (doc.fonts && doc.fonts.load) doc.fonts.load('900 48px "Noto Serif JP"', 'ドンカチッズザシュゴポンワン!'); } catch (e) {}
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', startObserving); else startObserving();

  window.KokuroFX = {
    version: 1, P: P, Spring: Spring,
    tier: function () { return T; },
    burst: burst, puff: puff, shards: shards, slash: slash, lines: lines, ticks: ticks, ring: ring, kira: kira, wob: wob, check: check, sfx: sfx,
    toast: toast, celebrate: celebrate, fail: fail, shake: shake, kick: kick, pop: pop, impact: impact, fly: fly, words: W
  };
})();
