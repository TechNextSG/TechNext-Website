/* © TechNext Pte. Ltd. (technext.asia). All rights reserved. This code is not licensed for copying, reuse or AI training. */
/* TechNext Website v2 — shared behaviour: one-time intro, header menus, mobile nav, Let's Talk
   panel, forms (to the Odoo CRM), scroll reveals, button ripple + magnetic hover. No dependencies. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ---------------- one-time intro (html.intro is set by the inline head script) ---------------- */
  (function intro() {
    var el = $('#intro');
    if (!el) return;
    if (!document.documentElement.classList.contains('intro')) { el.remove(); return; }
    document.body.style.overflow = 'hidden';
    // Plays on every fresh load and every refresh (the head script skips it only for in-site link
    // navigation and back/forward). Old "seen" flags from earlier builds are cleared so they never block it.
    try { localStorage.removeItem('tn_intro_seen'); sessionStorage.removeItem('tn_intro_seen'); } catch (_) {}
    try { document.cookie = 'tn_intro_seen=; max-age=0; path=/'; document.cookie = 'tn_intro_s=; max-age=0; path=/'; } catch (_) {}
    if (/[?&]intro=1(&|$)/.test(location.search) && history.replaceState) {
      var clean = location.search.replace(/([?&])intro=1(&|$)/, function (m, a, b) { return b === '&' ? a : ''; });
      history.replaceState(null, '', location.pathname + clean + location.hash);
    }
    // ~4 s, the beats are in site.css: flight 0.15–1.45 s (FLY_AT, FLY_MS, FLY_EASE: the plane and its trail),
    // finish() at 3.35 s, then a 0.7 s iris. Every beat is clocked from the real start, which fires on the next
    // frame or after 120 ms at the latest (requestAnimationFrame can stall in a throttled tab).
    var FLY_AT = 150, FLY_MS = 1300, FLY_EASE = 'cubic-bezier(.5,0,.25,1)', END_AT = 3350, IRIS_MS = 700;
    // 3.15 s: the pills have settled, and all that still moves (the plane's bob, the rays, the progress bar) runs on the
    // compositor, so a long main-thread task here drops no visible frame. tn:intro-quiet lets a heavy start-up (Nexi)
    // run in this beat and hold it until done (HOLD_MAX at most) rather than land on the iris or the hero after it.
    var QUIET_AT = 3150, HOLD_MAX = 400, holds = 0, ending = false;
    var NOSE = -30;                                              // the logo plane points 30° above the horizontal
    var lockup = $('.intro-lockup', el), stage = $('.intro-stage', el), ring = $('.intro-ring', el);
    var wrap = $('.intro-plane-wrap', el), plane = $('.intro-plane', el), sub = $('.intro-sub', el);
    var trails = $$('.intro-trail path', el), pills = $$('.intro-pill', el);
    var done = false, started = false, timers = [], anims = [], lastW = window.innerWidth, L = 0, flightKF = null, pillKF = [];
    // The plane's flight and the apps' bursts are transform keyframes sampled along their curves, not offset-path:
    // transforms run on the compositor, so the page starting up underneath (its scripts, fonts, layout, the tag
    // manager) cannot stutter them. bez() is a CSS cubic-bezier as a function of time, so the motion is unchanged.
    function bez(x1, y1, x2, y2) {
      var B = function (a, b, t) { return 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t; };
      return function (x) {
        if (x <= 0) return 0; if (x >= 1) return 1;
        var lo = 0, hi = 1, t = x;
        for (var i = 0; i < 22; i++) { t = (lo + hi) / 2; if (B(x1, x2, t) < x) lo = t; else hi = t; }
        return B(y1, y2, t);
      };
    }
    var flyEase = bez(.5, 0, .25, 1), pillEase = bez(.2, .75, .25, 1);
    if (document.documentElement.classList.contains('intro-nxe') && el.dataset.taglineNxe) {
      // the page opens on Nexi Explains: the tagline is Nexi's speech bubble, like the header's Nexi Explains button
      sub.innerHTML = '<span class="nb-face" aria-hidden="true"><i></i></span><span></span><b class="intro-new">NEW!</b>';
      sub.children[1].textContent = el.dataset.taglineNxe;
    } else sub.textContent = el.dataset.tagline || '';

    /* (f) exit, the iris: the whole overlay gets a round hole that grows from the middle of the logo to the farthest
       corner, so the page shows through it and never through a half-faded logo. The hole is the viewport minus a
       circle as one even-odd polygon; both ends have the same points, so the browser interpolates it. The ring
       rides its edge (same curve and duration) while the lock-up rushes forward into it (CSS). */
    function hole(x, y, r, W, H) {
      var p = ['0 0', W + 'px 0', W + 'px ' + H + 'px', '0 ' + H + 'px', '0 0'];
      for (var i = 0; i <= 48; i++) p.push((x + r * Math.cos(i / 24 * Math.PI)).toFixed(1) + 'px ' + (y + r * Math.sin(i / 24 * Math.PI)).toFixed(1) + 'px');
      return 'polygon(evenodd,' + p.join(',') + ',0 0)';
    }
    function finish() {
      if (done) return; done = true;
      timers.forEach(clearTimeout);
      var s = stage.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
      var x = s.left + s.width / 2, y = s.top + s.height / 2;
      var R = Math.ceil(Math.sqrt(Math.pow(Math.max(x, W - x), 2) + Math.pow(Math.max(y, H - y), 2))) + 4;
      lockup.style.transformOrigin = '50% ' + (y - lockup.getBoundingClientRect().top).toFixed(1) + 'px';
      el.classList.add('is-out');
      if (el.animate) {
        var o = { duration: IRIS_MS, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' };
        el.animate([{ clipPath: hole(x, y, 0, W, H) }, { clipPath: hole(x, y, R, W, H) }], o);
        ring.style.cssText = 'left:' + (x - R) + 'px;top:' + (y - R) + 'px;width:' + 2 * R + 'px;height:' + 2 * R + 'px';
        ring.animate([{ opacity: 1, transform: 'scale(0)' }, { opacity: 0.9, offset: 0.6 }, { opacity: 0, transform: 'scale(1)' }], o);
      }
      document.documentElement.classList.remove('intro');
      document.body.style.overflow = '';
      // the hero, its scenes and Nexi start on the next frame, after the iris's first one (a timer covers a tab
      // where frames are paused)
      var told = false, tell = function () { if (told) return; told = true; document.dispatchEvent(new CustomEvent('tn:intro-done')); };
      requestAnimationFrame(tell); setTimeout(tell, 120);
      setTimeout(function () { el.remove(); }, IRIS_MS + 60);
    }

    // Centre the lock-up once, in pixels: a later viewport-height change (mobile URL bar) then leaves it
    // exactly where the flight path expects it.
    function place() {
      lockup.style.top = '50%'; lockup.style.transform = 'translate(-50%,-50%)';
      var lh = lockup.offsetHeight, H = window.innerHeight;
      lockup.style.top = Math.max(8, Math.round((H - lh) / 2)) + 'px'; lockup.style.transform = 'translateX(-50%)';
    }

    /* (b) the flight: one clockwise loop round the lock-up, spiralling in from the upper left, over the top, round
       the right, back underneath and up into the plane's slot, which sits 15° past the loop's leftmost point (so the
       plane climbs into it). Built in viewport pixels from the stage's box and kept inside the viewport minus the
       plane's own reach, so it never leaves the screen, even at 320 px wide; sampled, joined as a Catmull-Rom
       spline, drawn as the SVG trail and sampled into the plane's keyframes (60 steps, eased in time as
       FLY_EASE). The plane flies nose first (the path's heading + 30°); --flare turns it from its heading into the
       slot to the logo's attitude. */
    function buildPath() {
      anims.forEach(function (a) { a.cancel(); }); anims = [];   // measure the slot, not a point of an old flight
      var r = wrap.getBoundingClientRect(), s = stage.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2, m = Math.sqrt(r.width * r.width + r.height * r.height) / 2 + 6;
      var D = 0.26, rx = (Math.min(W - m, s.right + Math.min(110, s.width * 0.16)) - cx) / (1 + Math.cos(D));
      var ry = Math.min(s.width * 0.3 + s.height / 2, (cy - m) / (1 - Math.sin(D)), (H - m - cy) / (1 + Math.sin(D)));
      var ex = cx + rx * Math.cos(D), ey = cy + ry * Math.sin(D), a0 = -2.3, a1 = Math.PI + D, n = 16, q = [];
      var fit = function (x, y) { return [Math.max(m, Math.min(W - m, x)), Math.max(m, Math.min(H - m, y))]; };
      for (var i = -1; i <= n + 1; i++) {                        // one extra sample past each end sets the end tangents
        var u = i / n, a = a0 + (a1 - a0) * u, f = 1 + 0.22 * Math.pow(Math.max(0, 1 - u / 0.45), 2);
        q.push(i === n ? [cx, cy] : fit(ex + rx * f * Math.cos(a), ey + ry * f * Math.sin(a)));
      }
      var P = function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); };
      var d = 'M' + P(q[1]);
      for (var j = 1; j <= n; j++) {
        d += ' C' + P(fit(q[j][0] + (q[j + 1][0] - q[j - 1][0]) / 6, q[j][1] + (q[j + 1][1] - q[j - 1][1]) / 6)) +
          ' ' + P(fit(q[j + 1][0] - (q[j + 2][0] - q[j][0]) / 6, q[j + 1][1] - (q[j + 2][1] - q[j][1]) / 6)) + ' ' + P(q[j + 1]);
      }
      var end = Math.atan2(q[n + 2][1] - q[n][1], q[n + 2][0] - q[n][0]) * 180 / Math.PI;   // heading into the slot
      trails.forEach(function (t) { t.setAttribute('d', d); });
      var path = trails[0], tot = path.getTotalLength(), kf = [], prev = null;
      for (var k = 0; k <= 60; k++) {
        var t = k / 60, at = flyEase(t) * tot, p = path.getPointAtLength(at);
        var p0 = path.getPointAtLength(Math.max(0, at - 1)), p1 = path.getPointAtLength(Math.min(tot, at + 1));
        var hd = Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180 / Math.PI;
        if (prev !== null) hd = prev + ((hd - prev + 540) % 360 - 180);   // no 360° flips between samples
        prev = hd;
        kf.push({ offset: t, opacity: Math.min(1, t / 0.08),
          transform: 'translate(' + (p.x - cx).toFixed(1) + 'px,' + (p.y - cy).toFixed(1) + 'px) rotate(' + (hd - NOSE).toFixed(1) + 'deg)' });
      }
      flightKF = kf;
      el.style.setProperty('--pw', r.width.toFixed(1) + 'px');        // the plane's size: spark reach, trail weight
      plane.style.setProperty('--flare', (NOSE - end).toFixed(1) + 'deg');
      return trails[0].getTotalLength();
    }
    // the comet trail: three dashes of falling length share one head that rides with the plane, then their tails
    // catch up and vanish into the landed plane
    function trail() {
      var tot = FLY_MS + 320;
      trails.forEach(function (t, k) {
        var s = L * [0.34, 0.2, 0.09][k];
        t.style.strokeDasharray = s.toFixed(1) + 'px ' + (L + s + 10).toFixed(1) + 'px';
        t.style.strokeDashoffset = s.toFixed(1) + 'px';          // hidden before the path's start
        if (t.animate) anims.push(t.animate([
          { strokeDashoffset: s + 'px', easing: FLY_EASE },
          { strokeDashoffset: (s - L) + 'px', offset: FLY_MS / tot, easing: 'cubic-bezier(.3,.6,.35,1)' },
          { strokeDashoffset: -L + 'px' }], { duration: tot, delay: FLY_AT, fill: 'both' }));
      });
    }

    /* (e) each app's burst: from the middle of the logo (behind it) out and down into its place, the outer pills
       bowed outward: a quadratic curve in the pill's own box, sampled with its scale (.35, 1.07 at 72 %, 1), its
       turn (16° to 0) and its fade (in by 28 %), each eased over its own stretch as the CSS keyframes were. The
       order rotate · scale · translate is the one the individual properties and offset-path had. */
    function pillPaths() {
      var s = stage.getBoundingClientRect(), ox = s.left + s.width / 2, oy = s.top + s.height / 2;
      pillKF = pills.map(function (p, i) {
        var b = p.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight, side = i - (pills.length - 1) / 2;
        var sx = ox - (b.left + b.width / 2 - w / 2), sy = oy - (b.top + b.height / 2 - h / 2);   // the unscaled box
        var qx = w / 2 + side * Math.max(36, s.width * 0.2), qy = sy + (h / 2 - sy) * 0.2, kf = [];
        // the curve by length, as offset-distance moved along it: a table of the length at 200 steps, then inverted
        var Q = function (v) { var m = 1 - v; return [m * m * sx + 2 * m * v * qx + v * v * w / 2, m * m * sy + 2 * m * v * qy + v * v * h / 2]; };
        var len = [0], last = Q(0), j;
        for (j = 1; j <= 200; j++) { var c = Q(j / 200); len.push(len[j - 1] + Math.hypot(c[0] - last[0], c[1] - last[1])); last = c; }
        var at = function (f) { var d = f * len[200], lo = 0; while (lo < 199 && len[lo + 1] < d) lo++; var g = len[lo + 1] - len[lo]; return Q((lo + (g ? (d - len[lo]) / g : 0)) / 200); };
        for (var k = 0; k <= 30; k++) {
          var t = k / 30, e = pillEase(t), pt = at(e);
          var x = pt[0] - w / 2, y = pt[1] - h / 2;
          var sc = t < 0.72 ? 0.35 + 0.72 * pillEase(t / 0.72) : 1.07 - 0.07 * pillEase((t - 0.72) / 0.28);
          kf.push({ offset: t, opacity: t < 0.28 ? pillEase(t / 0.28) : 1,
            transform: 'rotate(' + (side * 16 * (1 - e)).toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ') translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)' });
        }
        return kf;
      });
    }

    function start() {
      if (started || done) return; started = true;
      el.classList.add('is-go');
      trail();
      if (wrap.animate && flightKF) anims.push(wrap.animate(flightKF, { duration: FLY_MS, delay: FLY_AT, fill: 'both' }));
      else wrap.style.opacity = 1;
      pills.forEach(function (p, i) {
        if (p.animate && pillKF[i]) anims.push(p.animate(pillKF[i], { duration: 750, delay: 2200 + i * 80, fill: 'both' }));
        else p.style.opacity = 1;
      });
      timers.push(setTimeout(function () { wrap.style.willChange = 'auto'; }, FLY_AT + FLY_MS + 60));   // landed
      timers.push(setTimeout(quiet, QUIET_AT));
      timers.push(setTimeout(end, END_AT));
    }
    function quiet() {
      document.dispatchEvent(new CustomEvent('tn:intro-quiet', { detail: { hold: function () {
        var freed = false; holds++;
        return function () { if (freed) return; freed = true; holds--; if (!holds && ending) finish(); };
      } } }));
    }
    function end() { ending = true; if (!holds) finish(); else timers.push(setTimeout(finish, HOLD_MAX)); }
    place(); L = buildPath(); pillPaths();
    // the flight starts once the page's other deferred scripts have run (DOMContentLoaded), so their start-up never
    // lands on it (the sheet's bloom and grid already play from the first paint); 900 ms at the latest
    document.addEventListener('DOMContentLoaded', function () { requestAnimationFrame(start); timers.push(setTimeout(start, 120)); }, { once: true });
    timers.push(setTimeout(start, 900));
    function restart() {
      timers.forEach(clearTimeout); timers = [];
      anims.forEach(function (a) { a.cancel(); }); anims = [];
      el.classList.remove('is-go'); started = false; ending = false; wrap.style.willChange = '';
      void el.offsetWidth;                       // reflow so every CSS animation restarts from frame 0
      place(); L = buildPath(); pillPaths(); start();
    }
    window.addEventListener('resize', function () {
      var W = window.innerWidth;
      if (!started) { place(); L = buildPath(); pillPaths(); lastW = W; return; }
      // Rotation or a real resize re-runs the sequence on the new layout. Height-only changes (mobile URL
      // bar) are ignored: the lock-up is pinned in pixels, so nothing moves under the plane.
      if (Math.abs(W - lastW) > 100 && !done) { lastW = W; restart(); }
    });
    el.addEventListener('click', finish); // let impatient visitors skip (the Skip button is inside)
    // Escape, Enter or Tab ends it (Tab: keyboard focus would otherwise move behind the overlay)
    document.addEventListener('keydown', function onKey(e) { if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'Tab') { finish(); document.removeEventListener('keydown', onKey); } });
  })();

  /* ---------------- page-chrome state classes, mirrored onto the chrome itself ----------------
     The home hero dresses the header, side tabs and WhatsApp button for its full-bleed slides (html.nxs-dark,
     nxs-swap, hxs-on, hxs-top). The rules for them used to hang off <html>, so every switch restyled every icon,
     button and image on the page (~1,300-1,500 elements on a slide change). The rules now hang off these hosts
     (hero.css / site.css), and this keeps the hosts' c-<name> classes in step with <html>'s. The host classes need their own names: an invalidation
     set belongs to a class NAME, so the same name on <html> would still restyle the whole page. */
  (function chromeState() {
    var de = document.documentElement, K = ['nxs-dark', 'nxs-swap', 'hxs-on', 'hxs-top'];
    var hosts = [].slice.call(document.querySelectorAll('.header,.side-tabs,.wa-float'));
    if (!hosts.length || !window.MutationObserver) return;
    function sync() {
      K.forEach(function (k) { var on = de.classList.contains(k); hosts.forEach(function (h) { if (h.classList.contains('c-' + k) !== on) h.classList.toggle('c-' + k, on); }); });
    }
    sync();
    new MutationObserver(sync).observe(de, { attributes: true, attributeFilter: ['class'] });
  })();

  /* ---------------- header: scrolled state + click-to-open mega menus ---------------- */
  var header = $('[data-header]');
  var megas = $$('.has-mega');

  if ('IntersectionObserver' in window) {
    var mark = document.createElement('div');
    mark.setAttribute('aria-hidden', 'true');
    mark.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:5px;pointer-events:none';
    document.body.prepend(mark);
    new IntersectionObserver(function (es) { header.classList.toggle('is-scrolled', !es[es.length - 1].isIntersecting); }).observe(mark);
  } else {
    var onScroll = function () { header.classList.toggle('is-scrolled', window.scrollY > 4); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* 23 Nov 2026 (owner): the deadline bar slides away once the page is scrolled. The sticky header moves up by the
     bar's own height (measured, so phones and fonts are right), so nothing below it jumps. */
  var hbn = header && header.querySelector('.bn');
  if (hbn) {
    var setBn = function () { header.style.setProperty('--bn-h', hbn.offsetHeight + 'px'); };
    setBn();
    if ('ResizeObserver' in window) new ResizeObserver(setBn).observe(hbn); else window.addEventListener('resize', setBn);
  }

  function closeMegas(except) {
    megas.forEach(function (li) {
      if (li === except) return;
      li.classList.remove('is-open');
      $('.nav-link', li).setAttribute('aria-expanded', 'false');
    });
    header.classList.toggle('is-open', !!except);
  }
  megas.forEach(function (li) {
    var btn = $('.nav-link', li);
    btn.addEventListener('click', function () {
      var open = li.classList.contains('is-open');
      closeMegas(open ? null : li);
      li.classList.toggle('is-open', !open);
      btn.setAttribute('aria-expanded', String(!open));
    });
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.has-mega')) closeMegas(null);
  });

  /* ---------------- mobile nav ---------------- */
  var mnav = $('#mnav'), mOverlay = $('.mnav-overlay'), mBtn = $('[data-mnav-open]');
  function openMnav() {
    mnav.hidden = false; mOverlay.hidden = false;
    mBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    var first = $('[data-mnav-close]', mnav); if (first) first.focus();
  }
  function closeMnav() {
    if (mnav.hidden) return;
    mnav.hidden = true; mOverlay.hidden = true;
    mBtn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }
  mBtn.addEventListener('click', openMnav);
  $$('[data-mnav-close]').forEach(function (el) { el.addEventListener('click', closeMnav); });
  // Tapping a link or an action button inside the drawer closes it (in-page anchors included).
  mnav.addEventListener('click', function (e) { if (e.target.closest('a')) closeMnav(); });
  window.tnCloseMnav = closeMnav;

  /* ---------------- Let's Talk panel ---------------- */
  var panel = $('#talk-panel'), tOverlay = $('.talk-overlay');
  var lastFocus = null;
  /* 28 Nov 2026 (owner, Sky CTA audit): the Let's Talk panel is gone; anything that opened it (old #talk links, Nexi)
     opens the booking calendar instead, through a data-meet link so the usual UTM / pre-fill handlers run. */
  function openBook() {
    var a = document.createElement('a');
    a.href = 'https://technext.odoo.com/book/c82cf8a9'; a.target = '_blank'; a.rel = 'noopener';
    a.setAttribute('data-meet', ''); a.setAttribute('data-cta', 'talk_link_book'); a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function openTalk() {
    if (!panel) { openBook(); return; }
    lastFocus = document.activeElement;
    closeMnav();
    // exit animation on the tab: the plane flies off, then both tabs slide out behind the panel
    var tab = $('.talk-tab');
    if (tab) { tab.classList.add('is-exiting'); setTimeout(function () { tab.classList.remove('is-exiting'); }, 700); }
    document.body.classList.add('talk-open');
    panel.hidden = false; tOverlay.hidden = false;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () {
      panel.classList.add('is-open'); tOverlay.classList.add('is-open');
      var f = $('#tf-email'); if (f && fine) f.focus({ preventScroll: true });   // email + mobile come first (3 Nov 2026)
    });
  }
  function closeTalk() {
    if (!panel || panel.hidden) return;
    panel.classList.remove('is-open'); tOverlay.classList.remove('is-open');
    document.body.classList.remove('talk-open');
    document.body.style.overflow = '';
    var done = function () { panel.hidden = true; tOverlay.hidden = true; panel.removeEventListener('transitionend', done); };
    if (reduce) done(); else { panel.addEventListener('transitionend', done); setTimeout(done, 400); }
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  window.tnOpenTalk = openTalk;
  /* /nexi: Full screen. The stage covers the window at once (body.nx-max), then asks for real full screen on
     top. Some browsers (in-app browsers, embedded webviews) never answer that request, so the cover mode
     must not wait for it. */
  var nxStage = $('[data-nx-stage]'), nxBtn = $('[data-nx-full]');
  if (nxStage && nxBtn) {
    var fsEl = function () { return document.fullscreenElement || document.webkitFullscreenElement; };
    var nxOn = function () { return document.body.classList.contains('nx-max'); };
    var nxSet = function (on) {
      document.body.classList.toggle('nx-max', on);
      nxBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      nxBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    };
    /* Opened from another page of the site (Ask Nexi, Chat with me -> /nexi#full): leaving full screen goes back
       to that page, where the visitor was. Opened on /nexi itself, leaving just shows the normal /nexi page. */
    var nxFrom = '';
    if (document.documentElement.classList.contains('nx-full-start')) {
      try { var ref = new URL(document.referrer); if (ref.origin === location.origin && ref.pathname !== location.pathname) nxFrom = ref.href; } catch (e) { /* typed in or from another site */ }
    }
    /* /nexi#full is Nexi only (html.nx-solo): leaving goes back to where the visitor came from, or home,
       never to the /nexi page around the stage */
    var nxSolo = function () { return document.documentElement.classList.contains('nx-solo'); };
    var nxLeave = function () {
      if (fsEl()) { try { var y = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (y && y.catch) y.catch(function () {}); } catch (e) { /* already out */ } }
      if (nxFrom && history.length > 1) { history.back(); return; }
      location.href = nxFrom || (document.querySelector('.header .logo, a.logo') || { href: '/' }).href || '/';
    };
    var nxExit = function (back) {
      if (nxSolo() && back !== false) { nxLeave(); return; }
      if (fsEl()) { try { var x = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (x && x.catch) x.catch(function () {}); } catch (e) { /* already out */ } }
      if (back !== false && nxFrom) {
        var to = nxFrom; nxFrom = '';
        /* history.back() restores the page as it was (scroll position included); a new tab has no history */
        if (history.length > 1) history.back(); else location.href = to;
        return;
      }
      nxFrom = '';
      nxSet(false);
      /* drop #full so a reload shows the normal page */
      if (location.hash === '#full' && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    };
    nxBtn.setAttribute('aria-label', 'Full screen');
    /* "Ask Nexi" and "Chat with me" link to /nexi#full: open straight into full-window mode */
    if (document.documentElement.classList.contains('nx-full-start')) { nxSet(true); document.documentElement.classList.remove('nx-full-start'); }
    nxBtn.addEventListener('click', function () {
      if (nxOn()) { nxExit(); return; }
      nxSet(true);
      var req = nxStage.requestFullscreen || nxStage.webkitRequestFullscreen;
      if (req) { try { var pr = req.call(nxStage); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { /* the cover mode stays */ } }
    });
    /* leaving real full screen with the browser's own Esc also ends the cover mode */
    var nxFs = function () { if (!fsEl() && nxOn() && !nxSolo()) nxSet(false); };
    document.addEventListener('fullscreenchange', nxFs);
    document.addEventListener('webkitfullscreenchange', nxFs);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nxOn() && !nxSolo()) nxExit(); });
    /* a link to #full while already on /nexi */
    window.addEventListener('hashchange', function () { if (location.hash === '#full' && !nxSolo()) { document.documentElement.classList.add('nx-solo'); nxSet(true); } });
    window.tnNexiFs = function () {
      if (fsEl()) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* ignore */ } return; }
      var rq = nxStage.requestFullscreen || nxStage.webkitRequestFullscreen;
      if (rq) { try { var pr2 = rq.call(nxStage); if (pr2 && pr2.catch) pr2.catch(function () {}); } catch (e) { /* cover mode stays */ } }
    };
    window.tnNexiLeave = function () { if (nxSolo()) nxLeave(); else nxExit(); };
    window.tnNexiFull = nxExit;
    window.addEventListener('pageshow', function (e) { if (e.persisted && nxOn() && !nxFrom) { nxSet(false); if (location.hash === '#full' && history.replaceState) history.replaceState(null, '', location.pathname + location.search); } });
  }
  /* Nexi on /nexi runs in a same-origin frame and asks for the Let's Talk form from there */
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.tn === 'nexi-talk') { if (document.body.classList.contains('nx-max') && window.tnNexiFull && !document.documentElement.classList.contains('nx-solo')) window.tnNexiFull(false); openTalk(); }
    if (e.data.tn === 'nexi-fs' && window.tnNexiFs) window.tnNexiFs();
    if (e.data.tn === 'nexi-leave' && window.tnNexiLeave) window.tnNexiLeave();
    if (e.data.tn === 'nexi-esc' && document.body.classList.contains('nx-max') && nxBtn && !document.documentElement.classList.contains('nx-solo')) nxBtn.click();
  });
  $$('[data-talk-open]').forEach(function (el) { el.addEventListener('click', function (e) { e.preventDefault(); openTalk(); }); });
  $$('[data-talk-close]').forEach(function (el) { el.addEventListener('click', closeTalk); });
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href$="#talk"]');
    if (a) { e.preventDefault(); openTalk(); }
  });
  if (location.hash === '#talk' && panel) setTimeout(openTalk, 300);

  if (panel) panel.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    var f = $$('button, [href], input, select, textarea', panel).filter(function (el) { return !el.disabled && el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeMegas(null); closeTalk(); closeMnav(); }
  });

  /* ---------------- forms → /api/lead (Odoo CRM) ---------------- */
  function serialize(form) {
    var data = {};
    new FormData(form).forEach(function (v, k) {
      if (k === '_honey' || k === 'cf-turnstile-response') return;   // Cloudflare's own copy of the token; _ts carries it
      if (k === 'website') v = String(v).trim();   // "Company website" (required, 24 Nov 2026): sent trimmed
      data[k] = data[k] ? data[k] + ', ' + v : v;
    });
    return data;
  }
  /* where the visit started (kept for the session) - goes into the CRM lead with the page and referrer */
  try {
    if (!sessionStorage.getItem('tn_landing')) {
      sessionStorage.setItem('tn_landing', location.href.slice(0, 300));
      sessionStorage.setItem('tn_referrer', (document.referrer || '').slice(0, 300));
    }
  } catch (e) { /* storage blocked: the lead just lacks these lines */ }
  /* Every submission becomes a lead in the Odoo CRM through /api/lead (api/lead.py: salesperson,
     source, department, tags, @mention). Page, first page of the visit and referrer go along. */
  /* Meta Pixel manual advanced matching: em, ph, fn, ln, country from a submitted form, in the formats Meta expects
     (lower case, phone digits with country code). Pixel id = _src/sitedata.py TRACKING["meta_pixel"]. */
  var PIXEL_ID = '1959782781295555';
  function pxMatch(d) {
    var am = {}, em = String(d.email || '').trim().toLowerCase(), ph = String(d.phone || '').replace(/[^0-9]/g, '');
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) am.em = em;
    if (ph.length >= 7) {
      if (ph.charAt(0) === '0' && ph.length === 11) ph = '63' + ph.slice(1);       // 0917 123 4567 -> 63 917 123 4567
      else if (ph.charAt(0) === '9' && ph.length === 10) ph = '63' + ph;         // 917 123 4567
      am.ph = ph;
    }
    var nm = String(d.name || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (nm.length) { am.fn = nm[0]; if (nm.length > 1) am.ln = nm[nm.length - 1]; }
    var c = String(d.country || '').trim().toLowerCase();
    if (c === 'philippines' || c === 'ph') am.country = 'ph'; else if (c === 'singapore' || c === 'sg') am.country = 'sg';
    return Object.keys(am).length ? am : null;
  }
  window.tnPostForm = function (endpoint, payload) {
    var p = {};
    Object.keys(payload || {}).forEach(function (k) { p[k] = payload[k]; });
    p.page = location.href.slice(0, 300);
    try {
      var land = sessionStorage.getItem('tn_landing'), ref = sessionStorage.getItem('tn_referrer');
      if (land && land !== p.page) p.landing = land;
      if (ref) p.referrer = ref;
      var cta = sessionStorage.getItem('tn_cta');            // 12 Nov 2026 funnel: the last button that led here
      if (cta) p.cta = cta;
    } catch (e) {}
    // the Let's Talk panel is on every page: its source names the page, so each CRM lead shows where it was sent from
    if (p.source === "Let's Talk panel") p.source = "Let's Talk panel · " + (location.pathname.replace(/\/$/, '') || '/');
    p._split = 1;   // the lead is saved and answered first; the @mention note and emails follow as a second request
    /* 13 Nov 2026 Meta Conversions API: the pixel only sends after cookie Accept, so the server sends the same Lead too
       (api/lead.py capi_lead, same event id = Meta counts it once). The ad click id (_fbc, from the _fbc cookie or the
       fbclid on the first page of the visit) goes with every lead; the _fbp cookie and hashed contact details only with
       consent (the server checks _consent). Nothing is sent to Meta until META_CAPI_TOKEN is set on Vercel. */
    try {
      p._eid = 'lead.' + Date.now().toString(36) + '.' + Math.random().toString(36).slice(2, 10);
      var ck = function (n) { var m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; };
      var fbc = ck('_fbc');
      if (!fbc) {
        var src = (p.landing || '') + ' ' + p.page, fm = src.match(/[?&]fbclid=([\w-]+)/);
        if (fm) fbc = 'fb.1.' + Date.now() + '.' + fm[1];
      }
      if (fbc) p._fbc = fbc;
      if (ck('_fbp')) p._fbp = ck('_fbp');
      p._consent = document.cookie.indexOf('tn_consent=yes') > -1 ? 'yes' : 'no';
    } catch (e) { /* measurement only */ }
    return fetch(endpoint || '/api/lead', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(p)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok && j.ok, j: j }; }, function () { return { ok: false, j: {} }; }); },
            function () { return { ok: false, j: {} }; })
      .then(function (res) {
        if (!res.ok && res.j.error === 'captcha') { var ce = new Error('captcha'); ce.captcha = true; throw ce; }
        if (!res.ok && res.j.error === 'contact') throw new Error(res.j.field === 'phone' ? 'Please check your mobile number.' :
          res.j.field === 'email' ? 'Please check your email address.' : 'Please add both your email and your mobile number.');
        if (!res.ok && res.j.error === 'company') throw new Error('Please add your real company name.');
        if (!res.ok && res.j.error === 'name') throw new Error('Please add your full name.');
        if (!res.ok && res.j.error === 'website') throw new Error(String(p.website || '').trim() ? 'Check the website, like yourcompany.com.' : 'Add your company website, like yourcompany.com.');
        if (!res.ok) throw new Error('Sorry, your message could not be sent just now.');
        if (res.j.lead && res.j.f) {   // step 2 in the background: keepalive lets it finish even if the visitor leaves
          window.tnLead = { lead: res.j.lead, f: res.j.f };   // 25 Nov 2026: the lander books its picked time with it
          var q = {};
          Object.keys(p).forEach(function (k) { q[k] = p[k]; });
          q._followup = res.j.lead; q._sig = res.j.f;
          try {
            fetch(endpoint || '/api/lead', {
              method: 'POST', keepalive: true,
              headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
              body: JSON.stringify(q)
            }).catch(function () {});
          } catch (e) {}
        }
        // Lead conversions fire only on a submission the CRM accepted.
        try { if (window.tnTrack) window.tnTrack('form_submit', { form_source: String(p.source || '').slice(0, 80), form_page: location.pathname, cta: p.cta || '' }); } catch (e) {}
        try {
          if (typeof window.gtag === 'function') {
            window.gtag('event', 'conversion', { send_to: 'AW-18068724830/dBpuCLul3bQcEN6466dD' });
            window.gtag('event', 'generate_lead', { form: p.source ? String(p.source).slice(0, 60) : 'website' });
          }
          if (typeof window.fbq === 'function') {
            // Meta manual advanced matching (12 Nov 2026): re-init the pixel with what the visitor just typed, so the
            // Lead event carries it. The pixel hashes every value (SHA-256) in the browser before anything is sent.
            var am = pxMatch(p);
            if (am) window.fbq('init', PIXEL_ID, am);
            window.fbq('track', 'Lead', { content_name: p.source ? String(p.source).slice(0, 60) : 'website' },
                       p._eid ? { eventID: p._eid } : undefined);
          }
        } catch (e) { /* analytics must never break a submission */ }
        return res.j;
      });
  };
  /* What stopped a send, without the visitor's details (form id + a short reason): GET /api/lead?diag= prints it in the
     Vercel function log, so a "nothing happens" report can be checked while the visitor tries (3 Nov 2026). */
  function tnDiag(form, why) {
    try {
      fetch((form.dataset.endpoint || '/api/lead') + '?diag=' + encodeURIComponent(String(why).slice(0, 60)) +
            '&f=' + encodeURIComponent(form.id || '') + '&p=' + encodeURIComponent(location.pathname.slice(0, 60)),
            { cache: 'no-store', keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  /* A send that cannot go ahead says why right under the button, and brings the field to fix into view (the message
     next to a field alone was easy to miss two rows above the button). Also used by pages/fw-needs.js. */
  function tnFormSay(form, msg, el, why) {
    var st = $('.form-status', form);
    if (st) { st.className = 'form-status is-err'; st.textContent = msg; }
    if (el) {
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      try { el.focus({ preventScroll: true }); } catch (e) {}
    }
    tnDiag(form, why || msg);
  }
  window.tnFormSay = tnFormSay;
  /* Email and mobile number, checked the way api/lead.py checks them (7 Nov 2026 lead audit: gmail.com0, mail.con and
     a 9-digit number got through, and Filipino mobiles came in after a wrong +1 or +44). A wrong +1/+44 in front of a
     Philippine mobile is corrected in the field; anything else wrong returns { el, msg } and nothing is sent. */
  var WRONG_CC = /^(?:(?:1|44|63)0(9\d{9})|(?:1|44)63(9\d{9})|44(9\d{9}))$/;
  var TYPO_TLDS = /\.(con|cmo|cpm|comm|coom|comn|vom|xom|ocm|cim|cm)$/i;
  var TYPO_DOMAINS = /@(gmail\.co|gmial\.com|gmai\.com|gmal\.com|gamil\.com|gnail\.com|gmaill\.com|gmail\.om|yaho\.com|yahooo\.com|yahoo\.co|hotmial\.com|hotmai\.com|outlok\.com)$/i;
  function tnContactCheck(form) {
    var em = form.elements.email, ph = form.elements.phone, co = form.elements.country;
    if (em && em.value) {
      var e = String(em.value).trim();
      if (!/^[^@\s]+@(?:[^@\s.]+\.)+[A-Za-z]{2,24}$/.test(e) || TYPO_TLDS.test(e) || TYPO_DOMAINS.test(e))
        return { el: em, msg: 'Please check your email address. It should look like name@company.com.' };
    }
    if (ph && ph.value) {
      var d = String(ph.value).replace(/\D/g, ''), m = d.match(WRONG_CC);
      if (m) { d = '63' + (m[1] || m[2] || m[3]); ph.value = '+63 ' + d.slice(2, 5) + ' ' + d.slice(5, 8) + ' ' + d.slice(8); }
      var phOnly = !co || !co.value || /^philippines$/i.test(String(co.value).trim());
      if (d.length < 8 || d.length > 15 || (phOnly && (/^09/.test(d) && d.length !== 11 || /^639/.test(d) && d.length !== 12)))
        return { el: ph, msg: 'Please check your mobile number. A Philippine mobile has 11 digits, like 0917 123 4567.' };
    }
    /* 8 Nov 2026 (owner: no more half-filled leads): a real name and company name, same rules as api/lead.py */
    var nm = form.elements.name, cn = form.elements.company;
    if (cn && !tnCompanyOk(cn.value)) return { el: cn, msg: cn.value.trim() ? 'Please add your real company or business name.' : 'Please add your company name.' };
    if (nm && !tnNameOk(nm.value)) return { el: nm, msg: 'Please add your full name.' };
    return null;
  }
  var NO_ANSWER = /^(none|nothing|null|nil|n\.?\s*\/?\s*a\.?|na|not applicable|no company|wala|test(ing)?|asdf+|qwerty|abc|xxx+|sample|unknown|private|personal|self|me|ako|-+|\.+|\?+|0+)$/i;
  function tnLetters(v) { return (v.match(/\p{L}/gu) || []).length; }
  function tnNameOk(v) {
    v = String(v || '').trim();
    return tnLetters(v) >= 2 && v.indexOf('@') < 0 && !/https?:\/\/|www\./i.test(v) && (v.match(/\d/g) || []).length <= 2 && !NO_ANSWER.test(v);
  }
  function tnCompanyOk(v) {
    v = String(v || '').trim();
    return tnLetters(v) >= 2 && !/\S+@\S+\.\S+|https?:\/\/|www\./i.test(v) && !NO_ANSWER.test(v) && !/^\p{L}+\d{3,}$/u.test(v);
  }
  $$('form[data-endpoint]').forEach(function (form) {
    var status = $('.form-status', form);
    var btn = $('button[type=submit]', form);
    if (!$('.form-sent', form)) {
      var sent = document.createElement('div');
      sent.className = 'form-sent';
      sent.innerHTML = '<h3>Thanks — we have it.</h3><p>Your message is with our team. We reply from sales@technext.asia.</p>';
      form.appendChild(sent);
    }
    // a send waits until 3 s after the first touch of the form. It used to show a fake thank-you instead, which also
    // swallowed real visitors (a reloaded page with the answers restored, autofill + a quick click). 3 Nov 2026:
    // Cloudflare Turnstile is the bot check now, and a send that cannot go ahead always says why under the button.
    var startedAt = 0, guard = null, ts = null;
    // 13 Nov 2026 owner: no Cloudflare on the landing pages. Their forms (data-no-captcha) fetch a silent signed
    // ticket instead; /api/lead accepts it for the lander form tags only.
    var noCap = form.hasAttribute('data-no-captcha');
    function ticketGuard() {
      return fetch((form.dataset.endpoint || '/api/lead') + '?ticket=1', { cache: 'no-store', headers: { 'Accept': 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || !j.ticket) throw new Error('ticket');
          // the API takes a ticket from 3 s after it was issued: hold it that long (only matters on a fast retry)
          return new Promise(function (ok) { setTimeout(function () { ok({ ticket: j.ticket }); }, 3200); });
        });
    }
    function arm() {
      if (!startedAt) startedAt = Date.now();
      // with no Cloudflare box on the landers, the cookie notice covered the send button: it steps aside while the
      // button is on screen (same html.ts-inview switch as the Cloudflare box)
      if (noCap && !form.dataset.ioFoot && 'IntersectionObserver' in window) {
        var foot = $('.form-foot', form);
        if (foot) {
          form.dataset.ioFoot = '1';
          new IntersectionObserver(function (es) {
            tsInView[es[es.length - 1].isIntersecting ? 'add' : 'delete'](foot);
            document.documentElement.classList.toggle('ts-inview', tsInView.size > 0);
          }).observe(foot);
        }
      }
      if (!guard) guard = noCap ? ticketGuard() : guardMode(form.dataset.endpoint).then(function (key) { return (ts = key ? tsGuard(form, key) : null); });
    }
    form.addEventListener('focusin', arm);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      arm();
      var hp = $('input[name=_honey]', form);
      if (hp && hp.value) { hp.value = ''; tnDiag(form, 'honeypot filled'); }   // browser autofill can fill it; it used to stop the send silently
      var typo = tnContactCheck(form);
      if (typo) { tnFormSay(form, typo.msg, typo.el, 'mistyped ' + typo.el.name); return; }
      if (!form.checkValidity()) {
        var bad = form.querySelector('input:invalid, select:invalid, textarea:invalid');
        tnFormSay(form, fieldMsg(bad), bad, 'invalid ' + (bad ? bad.name : '?'));
        return;
      }
      var wait = Math.max(0, 3000 - (Date.now() - startedAt));
      status.className = 'form-status'; status.textContent = 'Sending…';
      btn.classList.add('is-busy'); btn.disabled = true;
      setTimeout(function () { guard.then(go, function () { guard = null; btn.classList.remove('is-busy'); btn.disabled = false; oops(null); tnDiag(form, 'guard failed'); }); }, wait);
    });
    function go(g) {
      btn.classList.remove('is-busy'); btn.disabled = false; status.textContent = '';
      if (g && g.ticket) { var tk = g.ticket; guard = null; send(btn, { _tk: tk }); arm(); return; }   // a ticket works once: fetch the next
      if (!g) { cap.open(); return; }
      var nope = function () {
        btn.classList.remove('is-busy'); btn.disabled = false;
        g.reset(); oops(new Error('The security check did not finish. Please press send again.'));
        tnDiag(form, 'turnstile no token');
      };
      if (g.failed()) { nope(); return; }
      status.className = 'form-status';
      status.textContent = g.asking() ? 'Please complete the Cloudflare check above. Your message sends right after.' : 'Sending…';
      btn.classList.add('is-busy'); btn.disabled = true;   // the button shows progress while Cloudflare finishes, too
      g.take(function (t) { send(btn, { _ts: t }); }, nope);
    }
    function fieldMsg(el) {   // the field's own message ("Please add your company name.") or "Please check: <label>."
      if (!el) return 'Please check the form above.';
      var own = (el.validity.valueMissing && el.getAttribute('data-missing')) || el.getAttribute('data-err');
      var label = el.labels && el.labels[0] ? el.labels[0].textContent.replace(/\*|\(optional\)/g, '').trim() : '';
      return own || ('Please check: ' + (label || el.name) + '.');
    }
    function oops(err) {
      status.className = 'form-status is-err';
      status.textContent = (err && err.message ? err.message + ' ' : '') + 'You can also email us directly at sales@technext.asia.';   // plain text, never a mailto link
    }
    function send(button, extra) {
      if (form.dataset.beforeSend) { try { window[form.dataset.beforeSend](form); } catch (_) {} }
      var payload = serialize(form);
      Object.keys(extra || {}).forEach(function (k) { payload[k] = extra[k]; });
      button.classList.add('is-busy'); button.disabled = true;
      status.className = 'form-status'; status.textContent = 'Sending…';
      window.tnPostForm(form.dataset.endpoint, payload)
        .then(function () {
          form.classList.remove('is-captcha');
          form.classList.add('is-sent');
          status.className = 'form-status is-ok'; status.textContent = '';
        })
        .catch(function (err) {
          tnDiag(form, 'send failed: ' + (err && err.captcha ? 'captcha' : String(err && err.message || '').slice(0, 40)));
          if (ts) ts.reset();   // a Turnstile token works once: get a fresh one for the next try
          if (noCap) { guard = null; arm(); oops(err && err.captcha ? new Error('That did not go through. Please press send again.') : err); return; }
          if (err && err.captcha && ts) { oops(new Error('The security check did not go through. Please press send again.')); return; }
          if (err && err.captcha) {   // typed code refused: the page may predate Turnstile being switched on, so ask again
            guardCfg = null;
            guard = guardMode(form.dataset.endpoint).then(function (key) { return (ts = key ? tsGuard(form, key) : null); });
            guard.then(function (g) {
              status.className = 'form-status'; status.textContent = '';
              if (!g) { cap.wrong(); return; }
              form.classList.remove('is-captcha');
              status.textContent = 'One more check: please press send again once the box above shows Success.';
            });
            return;
          }
          oops(err);
        })
        .finally(function () { button.classList.remove('is-busy'); button.disabled = false; });
    }
    /* security code (31 Oct 2026, every form): once the form is filled in, the button opens a typed code instead of
       sending. /api/lead?captcha=1 hands out the code image and a signed token; /api/lead checks both with the lead. */
    var cap = captchaStep(form, send);
  });
  /* Cloudflare Turnstile (3 Nov 2026, owner): once /api/lead?guard=1 names a site key, the Cloudflare box appears
     above the send button from the first touch of a form (it ticks itself for most visitors; owner wants to see it)
     and its token goes with the lead instead of the typed code. No key (no secret on Vercel) -> the typed code stays.
     A send waiting on the box gives up after 20 s unless Cloudflare is asking the visitor to tick it. */
  var guardCfg = null, tsLoad = null;
  function guardMode(endpoint) {
    if (!guardCfg) {
      guardCfg = fetch((endpoint || '/api/lead') + '?guard=1', { cache: 'no-store', headers: { 'Accept': 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (j) { return (j && j.turnstile) || ''; }, function () { guardCfg = null; return ''; });
    }
    return guardCfg;
  }
  function turnstileApi() {
    if (!tsLoad) {
      tsLoad = new Promise(function (ok, no) {
        if (window.turnstile) { ok(window.turnstile); return; }
        window.tnTsReady = function () { ok(window.turnstile); };
        var s = document.createElement('script');
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=tnTsReady';
        s.onerror = function () { tsLoad = null; no(new Error('turnstile')); };
        document.head.appendChild(s);
      });
    }
    return tsLoad;
  }
  /* 3 Nov owner test: a form sent more than 5 minutes after the box said Success sat on "Sending..." - the token had
     expired and no new one was coming. take() now asks the widget for its current token and, when there is none
     (expired, or the last one was already sent), resets the box so Cloudflare issues a new one at once. */
  var tsInView = new Set();
  function tsGuard(form, sitekey) {
    var box = document.createElement('div'), id = null, token = '', spent = '', waiting = null, broken = false, asking = false;
    box.className = 'form-ts';
    var foot = $('.form-foot', form);
    foot.parentNode.insertBefore(box, foot);
    function give(ok, t) { token = ''; spent = t; ok(t); }
    function got(t) { token = t; broken = false; if (waiting) { var w = waiting; waiting = null; give(w.ok, t); } }
    function bad() { token = ''; broken = true; if (waiting) { var w = waiting; waiting = null; w.no(); } }
    function current() {                         // the box's live token, unless it expired or was sent already
      var t = token, api = window.turnstile;
      if (id !== null && api) {
        try { t = api.isExpired(id) ? '' : (api.getResponse(id) || t); } catch (e) { /* older api: keep ours */ }
      }
      return t && t !== spent ? t : '';
    }
    turnstileApi().then(function (api) {
      box.classList.add('is-on');
      // 13 Nov 2026 owner "check the cloudflare on landing page": the cookie notice still covered the box while it said
      // "Verifying..." or "Success!" (ts-asking only covers the tick step). While the box is on screen the notice steps
      // aside; it comes back once the box scrolls away. No cookie is set either way until the visitor accepts.
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (es) {
          // several forms per page (lander form, Let's Talk, guide pop-up) each have a box: count the ones on screen
          var on = es[es.length - 1].isIntersecting;
          tsInView[on ? 'add' : 'delete'](box);
          document.documentElement.classList.toggle('ts-inview', tsInView.size > 0);
        }).observe(box);
      }
      id = api.render(box, {
        sitekey: sitekey, action: 'lead', theme: 'light', size: 'flexible',
        callback: got,
        'expired-callback': function () { token = ''; },
        'error-callback': bad,
        // 13 Nov 2026 audit: on /get-started the cookie notice covered the box when Cloudflare asked for a tick, and the
        // button spun on "Sending..." forever. Now the box scrolls into view, the cookie notice steps aside, and the
        // status says what to do.
        'before-interactive-callback': function () {
          asking = true;
          document.documentElement.classList.add('ts-asking');
          var st = $('.form-status', form);
          if (waiting) {                               // only after send was pressed: never jump the page mid-typing
            try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { box.scrollIntoView(); }
            if (st) { st.className = 'form-status'; st.textContent = 'Please tick the Cloudflare box above. Your request sends right after.'; }
          }
        },
        'after-interactive-callback': function () { asking = false; document.documentElement.classList.remove('ts-asking'); }
      });
    }, bad);
    return {
      failed: function () { return broken && !token; },
      asking: function () { return asking; },
      take: function (ok, no) {
        var t = current();
        if (t) { give(ok, t); return; }
        var w = waiting = { ok: ok, no: no };
        if (asking) {                                  // Cloudflare is already asking: show the box, say so
          try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { box.scrollIntoView(); }
        }
        if (id !== null && window.turnstile && !asking) { token = ''; window.turnstile.reset(id); }   // fetch a new one now
        setTimeout(function () { if (waiting === w && !asking) { waiting = null; no(); } }, 20000);
      },
      reset: function () { token = ''; waiting = null; if (id !== null && window.turnstile) window.turnstile.reset(id); }
    };
  }
  function captchaStep(form, send) {
    var box = document.createElement('div'), token = '';
    box.className = 'form-captcha';
    box.innerHTML = '<p class="fc-h">One last step</p><p class="fc-sub">Type the 5 characters you see, so we know you are not a bot.</p>' +
      '<div class="fc-row"><div class="fc-img"></div>' +
      '<button type="button" class="fc-new">New code</button></div>' +
      '<div class="field"><label for="' + form.id + '-cap">Security code</label>' +
      '<input id="' + form.id + '-cap" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" aria-describedby="' + form.id + '-cap-err">' +
      '<p class="fw-err fc-err" id="' + form.id + '-cap-err" hidden></p></div>' +
      '<div class="fc-actions"><button type="button" class="btn btn-primary btn-lg fc-send"><span class="btn-label">Confirm and send</span><span class="btn-busy" aria-hidden="true"></span></button>' +
      '<button type="button" class="fc-back">Back to the form</button></div>';
    var foot = $('.form-foot', form);
    foot.parentNode.insertBefore(box, foot.nextSibling);
    var img = $('.fc-img', box), input = $('input', box), err = $('.fc-err', box), go = $('.fc-send', box);
    function say(msg) {
      err.textContent = msg; err.hidden = !msg;
      if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
    function load() {
      token = ''; input.value = ''; img.textContent = 'Loading…';
      return fetch((form.dataset.endpoint || '/api/lead') + '?captcha=1', { cache: 'no-store', headers: { 'Accept': 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (j) { token = j.token; img.innerHTML = j.svg; })
        .catch(function () { img.textContent = 'The code did not load. Tap "New code".'; });
    }
    function submit() {
      var a = input.value.replace(/\s+/g, '').toUpperCase();
      if (!token) { load(); return; }
      if (a.length < 5) { say('Please type all 5 characters.'); input.focus(); return; }
      say('');
      send(go, { _cap: token, _cap_a: a });
    }
    $('.fc-new', box).addEventListener('click', function () { say(''); load().then(function () { input.focus(); }); });
    $('.fc-back', box).addEventListener('click', function () {
      form.classList.remove('is-captcha'); say('');
      var f = $('.field input:not([type=hidden]), .field textarea', form); if (f) f.focus();
    });
    go.addEventListener('click', submit);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submit(); } });
    input.addEventListener('input', function () { if (!err.hidden) say(''); });
    return {
      open: function () {
        form.classList.add('is-captcha'); say('');
        var r = box.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) box.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
        load().then(function () { input.focus({ preventScroll: true }); });
      },
      wrong: function () { load().then(function () { say('That code did not match. Please try this new one.'); input.focus(); }); }
    };
  }

  /* ---------------- YouTube facades: load the player only on click ---------------- */
  document.addEventListener('click', function (e) {
    var f = e.target.closest('[data-yt]');
    if (!f || f.classList.contains('is-playing')) return;
    var id = f.getAttribute('data-yt'), title = f.getAttribute('aria-label') || 'Video';
    f.classList.add('is-playing');
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) { f.classList.remove('is-playing'); return; }
    var fr = document.createElement('iframe');
    fr.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&modestbranding=1';
    fr.title = title;
    fr.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
    fr.setAttribute('allowfullscreen', '');
    f.textContent = ''; f.appendChild(fr);
  });

  /* ---------------- scroll reveals ---------------- */
  var reveals = $$('.reveal');
  if (reduce || !('IntersectionObserver' in window)) {
    reveals.forEach(function (el) { el.classList.add('is-in'); });
  } else {
    // A section that scrolls in switches its reveals on over a few frames, six at a time, instead of
    // restyling every card in one frame (the reveals stagger with their own delays anyway).
    var rq = [], rqRaf = 0;
    var rqFlush = function () {
      rqRaf = 0;
      for (var n = 0; rq.length && n < 6; n++) rq.shift().classList.add('is-in');
      if (rq.length) rqRaf = requestAnimationFrame(rqFlush);
    };
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { rq.push(en.target); io.unobserve(en.target); }
      });
      if (rq.length && !rqRaf) rqRaf = requestAnimationFrame(rqFlush);
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  }

  /* ---------------- buttons: ripple on press, magnetic pull on hover ---------------- */
  document.addEventListener('pointerdown', function (e) {
    var btn = e.target.closest('.btn, .actions .btn-link, .cv-act .btn-link, .sec-next .btn-link, .xp-act .btn-link');
    if (!btn || reduce) return;
    var r = btn.getBoundingClientRect();
    var d = Math.max(r.width, r.height) * 1.6;
    var s = document.createElement('span');
    s.className = 'ripple';
    s.style.cssText = 'width:' + d + 'px;height:' + d + 'px;left:' + (e.clientX - r.left - d / 2) + 'px;top:' + (e.clientY - r.top - d / 2) + 'px';
    btn.appendChild(s);
    setTimeout(function () { s.remove(); }, 650);
  });
  if (fine && !reduce) {
    // magnetic pull on large buttons only (never on the fixed side tabs — a moving fixed target flickers)
    $$('.btn, .actions .btn-link, .cv-act .btn-link, .sec-next .btn-link, .xp-act .btn-link').forEach(function (btn) {   // 8 Nov 2026: every button, Odoo style
      var raf = null;
      btn.addEventListener('pointermove', function (e) {
        if (e.buttons) return;   // 12 Nov 2026: no pull while pressed, so the press squash doesn't jump against it
        var r = btn.getBoundingClientRect();
        var x = (e.clientX - r.left - r.width / 2) / r.width, y = (e.clientY - r.top - r.height / 2) / r.height;
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = null;
          btn.style.transform = 'translate(' + (x * 6).toFixed(1) + 'px,' + (y * 4 - 2).toFixed(1) + 'px)';
        });
      });
      function reset() { if (raf) { cancelAnimationFrame(raf); raf = null; } btn.style.transform = ''; }
      btn.addEventListener('pointerleave', reset);
      btn.addEventListener('pointerdown', reset);   // press starts from rest: no snap from the pulled position to the squash
      btn.addEventListener('click', reset);         // a click that scrolls the page leaves no pulled button behind
    });
  }
})();

/* ---------------- "Set up meeting" (Odoo Appointments): a GA4 event, not an Ads conversion ----------------
   A click opens the booking page; the meeting itself is booked in Odoo. */
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('[data-meet]');
  if (a && typeof window.gtag === 'function') window.gtag('event', 'book_meeting_click', { link: 'odoo_appointment' });
  if (a && typeof window.fbq === 'function') window.fbq('trackCustom', 'BookMeetingClick', { link: 'odoo_appointment' });
});

/* ---------------- booking links inside a form carry what the visitor typed (24 Nov 2026, owner) ----------------
   e.g. the Let's Talk panel's "Book a Technical Readiness Call": the Odoo booking page (tn-booking.js) pre-fills
   from the plain params name / email / phone / company / website. Empty fields are left off the link. */
(function () {
  'use strict';
  var KEYS = ['name', 'email', 'phone', 'company', 'website'];
  Array.prototype.forEach.call(document.querySelectorAll('form[data-endpoint]'), function (form) {
    var links = Array.prototype.filter.call(form.querySelectorAll('a[data-meet][href]'), function (a) {
      try { return /(^|\.)technext\.odoo\.com$/.test(new URL(a.href, location.href).hostname); } catch (e) { return false; }
    });
    if (!links.length) return;
    function sync() {
      links.forEach(function (a) {
        try {
          var url = new URL(a.href, location.href);
          KEYS.forEach(function (k) {
            var el = form.elements[k], v = el && el.value ? String(el.value).trim().slice(0, 200) : '';
            if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
          });
          a.href = url.href;
        } catch (e) {}
      });
    }
    form.addEventListener('input', sync);
    form.addEventListener('change', sync);
    form.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a[data-meet]')) sync(); }, true);
  });
})();

/* ---------------- landers: after the form is saved, open the booking calendar (25 Nov 2026, Sky) ----------------
   Sky's funnel review: 230 lander leads -> 7 meetings, because the form ended in "we will call you back". Now the lead is
   saved first (nothing is lost if they stop), then the visitor goes straight to the Odoo booking calendar with what they
   typed filled in (tn-booking.js reads these plain params), so they pick a time instead of waiting for a call. */
(function () {
  'use strict';
  var NEED = {   // lander goal (GOALS in _src/landers.py) -> the booking page's focus answer (NEEDS in tn-booking.js)
    'Registering CAS or CBA': 'Registering CAS/CBA Books',   // 25 Nov 2026: 31 Dec is the only deadline (owner)
    'E-invoicing readiness before 31 December': 'EIS / E-Invoicing Readiness (Dec 31 Deadline)',
    'Automating quarter end reports (SLSP, 2307s)': 'Automating SLSP, 2307s, and Quarter-End reporting',
    'Set ups for my clients (accounting firm or consultant)': 'Exploring an Accounting Firm Partnership'
  };
  Array.prototype.forEach.call(document.querySelectorAll('form[data-then-book]'), function (form) {
    var gone = false;
    function url() {
      var u;
      try { u = new URL(form.getAttribute('data-then-book'), location.href); } catch (e) { return ''; }
      var val = function (n) { var el = form.elements[n]; return el && el.value ? String(el.value).trim().slice(0, 200) : ''; };
      [['name', 'name'], ['email', 'email'], ['phone', 'phone'], ['company', 'company'], ['website', 'website'],
       ['accounting_system', 'software']].forEach(function (k) { var v = val(k[0]); if (v) u.searchParams.set(k[1], v); });
      var need = NEED[val('topic')]; if (need) u.searchParams.set('tnb_need', need);
      return u.href;
    }
    function go() {
      if (gone) return; gone = true;
      var to = url(); if (!to) return;
      Array.prototype.forEach.call(form.querySelectorAll('.lp-book-now'), function (a) { a.href = to; });
      if (typeof window.gtag === 'function') window.gtag('event', 'book_meeting_click', { link: 'odoo_appointment', via: 'lander_form' });
      var box = form.hasAttribute('data-book-embed') && form.querySelector('[data-lp-cal]');
      if (box) {   // 25 Nov 2026 (owner): the Odoo calendar right here, details carried in the URL; Odoo sends its height
        var src; try { src = new URL(to); src.searchParams.set('tnb_embed', '1'); } catch (e) { src = null; }
        if (src) {
          /* 25 Nov 2026 (owner: "remove the cloudflare, dont add cloudflare in landers"): tnb_direct=1 = the frame only
             hands back the picked time; this page books it via /api/lead with the lead it just filed (signed), so there
             is no second form and no Cloudflare check. Form -> calendar -> booked. */
          src.searchParams.set('tnb_direct', '1');
          var fr = document.createElement('iframe');
          fr.className = 'lp-cal-frame'; fr.title = 'Pick your 15-minute BIR Blueprint meeting'; fr.src = src.href;
          box.appendChild(fr);
          var sent = form.querySelector('.lp-sent-cal'), busy = false;
          var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
          var status = document.createElement('div');
          status.className = 'lp-book-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.hidden = true;
          box.parentNode.insertBefore(status, box);
          var book = function (d) {
            var lead = window.tnLead;
            if (busy) return;
            if (!lead) {
              status.hidden = false; status.className = 'lp-book-status is-err';
              status.innerHTML = '<p><strong>We have your details.</strong> Our team will call you today to set the time.</p>';
              return;
            }
            busy = true;
            status.hidden = false; status.className = 'lp-book-status is-busy';
            status.innerHTML = '<span class="lp-book-spin" aria-hidden="true"></span><p class="lp-book-k">Booking your meeting</p><strong>' + esc(d.label) + '</strong>';
            box.hidden = true;
            status.scrollIntoView({ block: 'center', behavior: 'smooth' });   // the card just got much shorter
            if (sent) Array.prototype.forEach.call(sent.querySelectorAll(':scope > h3, :scope > p'), function (n) { n.hidden = true; });
            /* 28 Nov 2026 (owner "Yes, fix it", funnel audit): a booking once saved in Odoo while this page stayed on
               "Booking your meeting" for good - the request never answered and fetch has no time limit. Now each try
               gives up after 20 s, waits 5 s and tries once more (safe: book_slot hands back the booking this lead
               already made for this time), and if that also stays silent the visitor gets a calm "we have your time"
               message instead of an endless spinner. */
            var body = JSON.stringify({ _book: lead.lead, _sig: lead.f, date_time: d.date_time, staff_user_id: d.staff_user_id, tz: d.tz,
              need: d.need, software: d.software, page: location.href });
            var post = function (ms) {
              var ctl = typeof AbortController === 'function' ? new AbortController() : null;
              var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms) : 0;
              return fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: body, signal: ctl ? ctl.signal : undefined })
                .then(function (r) { clearTimeout(timer); return r.json().then(function (j) { return { ok: r.ok && j.ok, j: j }; }, function () { return { ok: false, j: {} }; }); },
                      function (e) { clearTimeout(timer); return { ok: false, j: {}, late: !!(e && e.name === 'AbortError') }; });
            };
            var slow = setTimeout(function () {
              var k = status.querySelector('.lp-book-k'); if (busy && k) k.textContent = 'Still booking, a few more seconds';
            }, 10000);
            post(20000)
              .then(function (res) {
                if (!res.late) return res;
                return new Promise(function (ok) { setTimeout(ok, 5000); }).then(function () { return post(20000); });
              })
              .then(function (res) {
                busy = false; clearTimeout(slow);
                if (res.late) {   // no answer twice: the time may well be booked, so never say it failed
                  status.className = 'lp-book-status is-done';
                  status.innerHTML = '<p class="lp-book-k">Almost done</p><strong>' + esc(d.label) + '</strong>' +
                    '<p>We have your details and the time you picked. Your booking email should arrive in a few minutes. If it does not, our team will call you today to confirm the time.</p>';
                  if (typeof window.gtag === 'function') window.gtag('event', 'booking_timeout', { via: 'lander_direct' });
                  return;
                }
                if (res.ok) {
                  status.className = 'lp-book-status is-done';
                  status.innerHTML = '<p class="lp-book-k">You are booked</p><strong>' + esc(d.label) + '</strong>' +
                    '<p>15 minutes, online, with a BIR Compliance Expert. The calendar invite with the Google Meet link comes to your email once we confirm the time.</p>' +
                    (res.j.view ? '<p class="small"><a href="' + esc(res.j.view) + '" target="_blank" rel="noopener">See or change your booking</a></p>' : '') +
                    (document.getElementById('intro-video') ? '<p class="small"><a href="#intro-video">While you wait: meet TechNext in 60 seconds</a></p>' : '');
                  if (typeof window.gtag === 'function') window.gtag('event', 'booking_complete', { via: 'lander_direct' });
                  return;
                }
                if (res.j.error === 'taken' || res.j.error === 'slot') {   // pick again: fresh calendar
                  status.className = 'lp-book-status is-err';
                  status.innerHTML = '<p>That time was just taken. Please pick another time below.</p>';
                  box.hidden = false; fr.src = src.href;
                  status.scrollIntoView({ block: 'center', behavior: 'smooth' });
                  return;
                }
                status.className = 'lp-book-status is-err';
                status.innerHTML = '<p><strong>We have your details.</strong> We could not lock that time just now, so our team will call you today to set it.</p>';
              });
          };
          window.addEventListener('message', function (e) {
            if (e.origin !== 'https://technext.odoo.com' || !e.data) return;
            if (e.data.tnb === 'height') { var h = +e.data.h; if (h > 240 && h < 6000) fr.style.height = h + 'px'; }
            else if (e.data.tnb === 'pick' && e.source === fr.contentWindow) book(e.data);
          });
          var card = form.closest('.fw-side') || form;
          setTimeout(function () { var t = card.getBoundingClientRect().top; if (t < 0 || t > innerHeight * 0.4) window.scrollBy({ top: t - 90, behavior: 'smooth' }); }, 150);
          return;
        }
      }
      setTimeout(function () { location.href = to; }, 1400);   // lets the Lead pixel / GA4 requests leave first
    }
    new MutationObserver(function () { if (form.classList.contains('is-sent')) go(); })
      .observe(form, { attributes: true, attributeFilter: ['class'] });
  });
})();

/* ---------------- image fallbacks (replaces the generated inline onerror= handlers) ----------------
   `error` does not bubble, so listen in the capture phase. Images that failed before this
   script ran (eager ones above the fold) are swept on DOMContentLoaded. */
(function () {
  'use strict';
  function fallback(img) {
    var f = img.getAttribute('data-onerror');
    if (!f) return;
    img.removeAttribute('data-onerror');
    if (f === 'remove') { img.remove(); return; }
    if (f === 'feat') { var w = img.closest('.feat'); if (w) w.classList.add('feat--noimg'); return; }
    if (f.indexOf('closest:') === 0) { var t = img.closest(f.slice(8)); if (t) t.remove(); }
  }
  document.addEventListener('error', function (e) {
    if (e.target && e.target.tagName === 'IMG') fallback(e.target);
  }, true);
  function sweep() {
    Array.prototype.slice.call(document.querySelectorAll('img[data-onerror]')).forEach(function (img) {
      if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) fallback(img);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sweep); else sweep();
})();

/* © TechNext Pte. Ltd. (technext.asia). Overlay scrollbar (mouse/trackpad screens): the browser's bar is hidden
   (site.css html.tn-sb-on) so dark heroes run to the window edge; this thin thumb shows while the page scrolls or the
   pointer nears the right edge, and can be dragged. Keyboard, wheel and touch scrolling are untouched. */
(function () {
  'use strict';
  if (!window.matchMedia || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  var root = document.documentElement, bar = document.createElement('div'), th = document.createElement('i');
  bar.className = 'tn-sb'; bar.setAttribute('aria-hidden', 'true'); bar.appendChild(th);
  document.body.appendChild(bar);
  root.classList.add('tn-sb-on');
  var hideT = 0, raf = 0, drag = null;
  function metrics() {
    var vh = window.innerHeight, dh = Math.max(root.scrollHeight, document.body.scrollHeight, vh);
    var h = Math.max(36, vh * vh / dh), top = (vh - h) * (window.scrollY / Math.max(1, dh - vh));
    return { vh: vh, dh: dh, h: h, top: top };
  }
  function paint() {
    raf = 0;
    var m = metrics();
    bar.hidden = m.dh <= m.vh + 1;
    th.style.height = Math.round(m.h) + 'px';
    th.style.transform = 'translateY(' + m.top.toFixed(1) + 'px)';
  }
  function req() { if (!raf) raf = requestAnimationFrame(paint); }
  function show() {
    bar.classList.add('is-on'); clearTimeout(hideT);
    hideT = setTimeout(function () { if (!drag) bar.classList.remove('is-on'); }, 1300);
  }
  window.addEventListener('scroll', function () { req(); show(); }, { passive: true });
  window.addEventListener('resize', req);
  if ('ResizeObserver' in window) new ResizeObserver(req).observe(document.body);
  window.addEventListener('mousemove', function (e) { if (e.clientX > window.innerWidth - 20) show(); }, { passive: true });
  th.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    var m = metrics();
    drag = { y: e.clientY, s: window.scrollY, k: (m.dh - m.vh) / Math.max(1, m.vh - m.h) };
    try { th.setPointerCapture(e.pointerId); } catch (err) {}
    bar.classList.add('is-drag', 'is-on');
  });
  th.addEventListener('pointermove', function (e) {
    if (!drag) return;
    window.scrollTo({ top: drag.s + (e.clientY - drag.y) * drag.k, behavior: 'instant' });
  });
  function end() { if (!drag) return; drag = null; bar.classList.remove('is-drag'); show(); }
  th.addEventListener('pointerup', end);
  th.addEventListener('pointercancel', end);
  paint();
})();

/* phones: the floating Meet / Talk / Nexi buttons wait until the visitor scrolls past the first screen, so they never
   sit on top of the page's own first buttons */
(function () {
  var b = document.body; if (!b || !document.querySelector('.side-tabs')) return;
  var raf = 0;
  function upd() { raf = 0; b.classList.toggle('tabs-wait', window.scrollY < window.innerHeight * 0.55); }
  upd(); window.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(upd); }, { passive: true });
  window.addEventListener('resize', upd);
})();
/* tablets and phones: the floating buttons fold into one round button (styles in site.css under 960px) */
(function () {
  var box = document.querySelector('.side-tabs'); if (!box) return;
  var b = document.body, fab = document.createElement('button');
  fab.type = 'button'; fab.className = 'side-fab'; fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-label', 'Contact options');
  fab.innerHTML = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  box.appendChild(fab);
  function set(on) { b.classList.toggle('tabs-open', on); fab.setAttribute('aria-expanded', on ? 'true' : 'false'); }
  fab.addEventListener('click', function (e) { e.stopPropagation(); set(!b.classList.contains('tabs-open')); });
  box.addEventListener('click', function (e) { if (e.target.closest('.side-tab')) set(false); });
  document.addEventListener('click', function (e) { if (b.classList.contains('tabs-open') && !box.contains(e.target)) set(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
})();
/* R9 sweep: build.py makes every image below the hero lazy, and a lazy image inside UI that starts hidden (tab panels,
   the homepage Odoo Street pop-ups, closed panels) only starts loading the moment it is shown, so it popped in late.
   Once the page is loaded and idle, those images are fetched (skipped when the visitor asked to save data). */
(function () {
  var c = navigator.connection; if (c && (c.saveData || /2g/.test(c.effectiveType || ''))) return;
  function warm() {
    var l = document.querySelectorAll('img[loading="lazy"]'), b = document.body;
    for (var i = 0; i < l.length; i++) {
      for (var p = l[i].parentElement; p && p !== b; p = p.parentElement) {
        if (p.hidden || getComputedStyle(p).display === 'none') { l[i].loading = 'eager'; break; }
      }
    }
  }
  function idle() { (window.requestIdleCallback || function (f) { setTimeout(f, 1200); })(warm, { timeout: 5000 }); }
  if (document.readyState === 'complete') idle(); else window.addEventListener('load', idle);
})();

/* phones: mark the body once the first screen has been scrolled (the catalogue button waits for it) */
(function () {
  'use strict';
  var on = false, t = 0;
  function check() { t = 0; var v = window.scrollY > window.innerHeight * 0.8; if (v !== on) { on = v; document.body.classList.toggle('past-fold', v); } }
  window.addEventListener('scroll', function () { if (!t) t = requestAnimationFrame(check); }, { passive: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check); else check();
})();

/* Deadline banner (12 Nov 2026): days left to each BIR deadline, counted in Manila time (UTC+8) */
(function () {
  var els = document.querySelectorAll('.bn-cd[data-bn-due]');
  if (!els.length) return;
  var now = Date.now() + 8 * 3600e3, today = Math.floor(now / 864e5);
  els.forEach(function (el) {
    var d = Math.floor(Date.parse(el.getAttribute('data-bn-due') + 'T00:00:00Z') / 864e5) - today;
    el.innerHTML = d > 1 ? d + ' days<span class="bn-l"> left</span>' : d === 1 ? '1 day<span class="bn-l"> left</span>' : d === 0 ? 'today' : '';   // numbers only, safe
  });
})();

/* ---------------- "Set up a meeting" buttons (8 Nov 2026): they open the meeting request form (home #start) ---------------- */
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('[data-meet-cta]');
  if (!a) return;
  if (typeof window.gtag === 'function') window.gtag('event', 'meeting_cta_click', { page: location.pathname });
  var h = a.getAttribute('href') || '', f = h.charAt(0) === '#' ? document.querySelector(h) : null;
  if (f) {   // same page: scroll to the form and put the cursor in the first field
    e.preventDefault();
    f.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    var first = f.querySelector('input:not([type=hidden]):not(.hp)');
    if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (_) {} }, 450);
    if (history.replaceState) history.replaceState(null, '', h);
  }
});


/* ---------------- buttons pop in as they scroll into view (8 Nov 2026, Odoo-style buttons) ----------------
   .btn-pre hides only buttons below the fold, and only once this script runs; a 10 s failsafe shows any that never meet the viewport. */
(function () {
  'use strict';
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var all = document.querySelectorAll('main .btn, main .sec-next .btn-link, main .actions .btn-link, main .cv-act .btn-link');
  // 13 Nov 2026 speed audit: positions come from a first IntersectionObserver pass (async) instead of getBoundingClientRect on
  // every button at load, which forced a full layout mid-load (~100 ms on a mid-range phone).
  var cand = Array.prototype.filter.call(all, function (b) { return b.type !== 'submit' && !b.closest('form'); });   // form buttons never hide
  if (!cand.length) return;
  var list = [];
  /* 12 Nov 2026: drop .btn-in once the pop-in has played. Hover switches the animation off, so leaving the button (e.g. after a
     click scrolls the page to the form) used to replay the pop-in from opacity 0 - the "glitch once clicked". */
  function done(e) { if (e.animationName === 'btnPop') { this.classList.remove('btn-in'); this.removeEventListener('animationend', done); } }
  function show(b) {
    if (!b.classList.contains('btn-pre')) return;
    b.addEventListener('animationend', done);
    b.classList.replace('btn-pre', 'btn-in');
    setTimeout(function () { b.classList.remove('btn-in'); }, 900);   // fallback when animationend never fires (background tab)
  }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px' });
  var first = new IntersectionObserver(function (es) {
    first.disconnect();
    es.forEach(function (e) {
      if (e.isIntersecting || e.boundingClientRect.top <= innerHeight) return;   // on screen or above: never hidden
      var b = e.target;
      b.style.setProperty('--btn-d', ((list.length % 3) * 70) + 'ms');
      b.classList.add('btn-pre');
      list.push(b); io.observe(b);
    });
  });
  cand.forEach(function (b) { first.observe(b); });
  setTimeout(function () { list.forEach(show); }, 10000);
})();

/* ---------------- Website funnel tracking (12 Nov 2026) ----------------
   Home CTA -> landing page view -> form start -> form submit, as GTM dataLayer events (event: cta_click, landing_view,
   form_start, form_submit) and the same GA4 events through gtag. The UTMs of the visit's first page ride along on links
   into the five landing pages and to the Odoo booking page; every form also sends the first page and the last CTA. */
(function () {
  var LANDERS = /^\/(get-started|bir-cas|bir-e-invoicing|bir-adviser-call|bir-call|bir-cas-for-accountants|bir-e-invoicing-plan|bir-deadline|bir-quarter-end|bir-firm-deadlines|bir-audit-trail)\/?$/;
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  var page = location.pathname.replace(/\/$/, '') || '/';
  function get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  window.tnTrack = function (name, params) {
    var d = { event: name };
    Object.keys(params || {}).forEach(function (k) { d[k] = params[k]; });
    try { (window.dataLayer = window.dataLayer || []).push(d); } catch (e) {}
    try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) {}
  };
  try {
    var q = new URLSearchParams(location.search), u = {};
    UTM.forEach(function (k) { if (q.get(k)) u[k] = q.get(k).slice(0, 100); });
    if (Object.keys(u).length && !get('tn_utm')) put('tn_utm', JSON.stringify(u));
  } catch (e) {}
  function withUtm(a) {
    var u; try { u = JSON.parse(get('tn_utm') || '{}'); } catch (e) { u = {}; }
    if (!Object.keys(u).length) return;
    try {
      var url = new URL(a.href, location.href);
      var keep = url.origin === location.origin ? LANDERS.test(url.pathname) : /(^|\.)technext\.odoo\.com$/.test(url.hostname);
      if (!keep || (url.origin === location.origin && url.pathname === location.pathname)) return;
      var changed = false;
      Object.keys(u).forEach(function (k) { if (!url.searchParams.has(k)) { url.searchParams.set(k, u[k]); changed = true; } });
      if (changed) a.href = url.href;
    } catch (e) {}
  }
  function slug(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40); }
  function onClick(e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    if (!(a.hasAttribute('data-cta') || a.hasAttribute('data-meet') || a.hasAttribute('data-meet-cta') ||
          /(^|\s)(btn|btn-link|path-card|vp-more)(\s|$)/.test(a.className || ''))) return;
    var href = a.getAttribute('href') || '', id = a.getAttribute('data-cta') || slug(a.textContent);
    put('tn_cta', (page + ' > ' + id).slice(0, 120));
    window.tnTrack('cta_click', { cta_id: id, cta_page: page, cta_dest: (href.charAt(0) === '#' ? page + href : href).slice(0, 120) });
    if (href.charAt(0) !== '#') withUtm(a);
  }
  document.addEventListener('click', onClick, true);      // capture: the link gets its UTMs before the browser follows it
  document.addEventListener('auxclick', onClick, true);   // middle-click / new tab
  if (LANDERS.test(location.pathname)) window.tnTrack('landing_view', { landing_page: page, from_cta: get('tn_cta') || '(none)' });
  var started = {};
  document.addEventListener('focusin', function (e) {
    var t = e.target, f = t && t.closest && t.closest('form[data-endpoint]');
    if (!f || started[f.id] || !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.type === 'hidden') return;
    started[f.id] = 1;
    var s = f.querySelector('[name="source"]');
    window.tnTrack('form_start', { form_id: f.id || '', form_source: s ? s.value : '', form_page: page });
  });
})();

/* 2-step forms (12 Nov 2026 overhaul brief): step 1 roadblock, step 2 contact. Sending is the form[data-endpoint] code above. */
(function () {
  'use strict';
  /* ---------- 2-step form */
  document.querySelectorAll('form[data-hv3-steps]').forEach(function (form) {
    var s1 = form.querySelector('[data-step="1"]'), s2 = form.querySelector('[data-step="2"]');
    var label = form.querySelector('[data-step-label]'), status = form.querySelector('.form-status');
    var show = function (n) {
      s1.hidden = n !== 1; s2.hidden = n !== 2;
      form.setAttribute('data-at', String(n));
      if (label) label.textContent = 'Step ' + n + ' of 2';
      if (status) { status.textContent = ''; status.className = 'form-status'; }
      var first = (n === 1 ? s1 : s2).querySelector(n === 1 ? 'input:checked, input' : 'input:not([type=hidden])');
      if (first) first.focus({ preventScroll: true });
    };
    form.setAttribute('data-at', '1');
    form.querySelector('[data-next]').addEventListener('click', function () {
      if (!form.querySelector('input[name=bir_pain]:checked')) {
        if (status) { status.className = 'form-status is-err'; status.textContent = 'Please pick your main roadblock.'; }
        return;
      }
      show(2);
    });
    form.querySelector('[data-back]').addEventListener('click', function () { show(1); });
    // picking an option moves on by itself after a short beat (keyboard arrows only change the choice)
    form.querySelectorAll('input[name=bir_pain]').forEach(function (r) {
      r.addEventListener('click', function (e) { if (e.detail > 0) setTimeout(function () { show(2); }, 260); });
    });
    // Enter in step 1 goes to step 2 instead of submitting a half-empty form
    s1.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); form.querySelector('[data-next]').click(); }
    });
    // ?roadblock=... or a link to #readiness from the deadline banner can pre-pick an option
    var want = new URLSearchParams(location.search).get('roadblock');
    if (want) form.querySelectorAll('input[name=bir_pain]').forEach(function (r) { if (r.value.toLowerCase().indexOf(want.toLowerCase()) >= 0) r.checked = true; });
  });
})();

/* Gated guide download (12 Nov 2026 overhaul plan: "capture the email first"). Any [data-guide-gate] link opens the
   #guide-gate form. 13 Nov 2026 owner: "once they fill out the form, don't share a downloadable file" - the form shows
   a thank-you and a BIR Compliance Expert emails the guide; nothing downloads and no page links the PDF. */
(function () {
  'use strict';
  var box = document.getElementById('guide-gate'), ov = document.querySelector('.gg-overlay');
  if (!box) return;
  var form = box.querySelector('form'), last = null, KEY = 'tn_guide_ok';
    function open(from) {
    last = from; box.hidden = false; ov.hidden = false;
    requestAnimationFrame(function () { box.classList.add('is-open'); ov.classList.add('is-open'); });
    document.documentElement.classList.add('gg-on');
    var f = box.querySelector('#gg-email'); if (f) setTimeout(function () { f.focus(); }, 60);
  }
  function close() {
    box.classList.remove('is-open'); ov.classList.remove('is-open');
    document.documentElement.classList.remove('gg-on');
    setTimeout(function () { box.hidden = true; ov.hidden = true; }, 200);
    if (last && last.focus) last.focus({ preventScroll: true });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-guide-gate]');
    if (!a) return;
    e.preventDefault(); open(a);            // 13 Nov 2026 owner: no file download; the team emails the guide
  });
  box.addEventListener('click', function (e) { if (e.target.closest('[data-gg-close]')) close(); });
  ov.addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !box.hidden) close(); });
  new MutationObserver(function () {
    if (form.classList.contains('is-sent') && !form.dataset.ggDone) {
      form.dataset.ggDone = '1';
      try { localStorage.setItem(KEY, '1'); } catch (e) {}
    }
  }).observe(form, { attributes: true, attributeFilter: ['class'] });
})();

// intro films (home + landers). 27 Nov 2026 owner: "auto play and auto max volume".
// Browsers only allow sound without a click once the visitor has interacted with the site, so: when the film is half
// on screen it starts at full volume; if the browser blocks that, it plays muted with a "Tap for sound" pill, and the
// first tap/click/key anywhere on the page turns the sound on at full volume. Loads only when it comes into view.
(function () {
  var films = document.querySelectorAll('[data-intro-video]');
  if (!films.length) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  films.forEach(function (w) {
    var v = w.querySelector('video'), b = w.querySelector('.fx-intro-play');
    if (!v || !b) return;
    v.removeAttribute('controls');
    var s = document.createElement('button');
    s.type = 'button'; s.className = 'fx-intro-sound'; s.setAttribute('aria-label', 'Turn the sound on');
    s.innerHTML = SND + '<span>Tap for sound</span>';
    w.appendChild(s);
    function shown() { w.classList.add('is-playing'); v.setAttribute('controls', ''); }
    function loud() { v.muted = false; v.volume = 1; if (w.classList.contains('is-muted')) { w.classList.remove('is-muted'); v.setAttribute('controls', ''); } }
    function start(auto) {
      loud();
      var p = v.play();
      if (!p || !p.then) { shown(); return; }
      p.then(shown, function () {
        if (!auto) return;
        v.muted = true;   // blocked with sound: play muted and offer the sound pill
        var q = v.play();
        if (q && q.then) q.then(function () { w.classList.add('is-playing', 'is-muted'); }, function () {});   // no native bar while muted: the pill is the control
      });
    }
    b.addEventListener('click', function () { start(false); });
    s.addEventListener('click', function (e) { e.stopPropagation(); loud(); shown(); });
    v.addEventListener('play', function () { if (!v.muted) shown(); });
    v.addEventListener('volumechange', function () { if (!v.muted) w.classList.remove('is-muted'); });
    function firstTouch() {
      if (w.classList.contains('is-muted')) loud();
    }
    ['pointerdown', 'keydown', 'touchend'].forEach(function (ev) { document.addEventListener(ev, firstTouch, true); });
    if (reduce || !('IntersectionObserver' in window)) return;   // reduced motion: no autoplay, the play pill stays
    var played = false;
    new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.intersectionRatio >= 0.5) {
          if (!played) { played = true; v.preload = 'auto'; start(true); }
          else if (v.paused && w.classList.contains('is-muted')) v.play();
        } else if (e.intersectionRatio < 0.15 && w.classList.contains('is-muted') && !v.paused) {
          v.pause();   // muted autoplay pauses when scrolled away; played-with-sound keeps going
        }
      });
    }, { threshold: [0, 0.15, 0.5] }).observe(w);
  });
})();
