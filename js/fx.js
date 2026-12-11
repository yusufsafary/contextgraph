// Contextgraph upgrade layer: shared effects (all pages).
// 1) Arms the safe reveal (html.fx-on) — CSS hides .rv ONLY when armed,
//    and everything is force-revealed after ~1.6s as a fallback.
// 2) Shared sequential RPC helper + count-up tween for upgrade widgets.
// 3) Header live chip: current Graph number + node count.
(function () {
  "use strict";
  document.documentElement.classList.add("fx-on");
  var REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- safe reveal: own observer + hard fallback ---------- */
  /* Once an entrance settles, reveal classes and any inline delay come
     off again. A lingering reveal transition would otherwise stay in
     charge of hover transforms on cards and rows forever, and an inline
     delay would make every later hover feel late. */
  function cleanRv(el) {
    if (!el || !el.classList) return;
    el.classList.remove("in");
    el.classList.remove("rv");
    if (el.style) el.style.transitionDelay = "";
  }
  function scheduleClean(el) { setTimeout(function () { cleanRv(el); }, 1200); }
  document.addEventListener("transitionend", function (e) {
    var el = e.target;
    if (el && el.classList && el.classList.contains("rv") && el.classList.contains("in") &&
        (e.propertyName === "opacity" || e.propertyName === "transform")) {
      setTimeout(function () { cleanRv(el); }, 60);
    }
  });
  function revealAll() {
    document.querySelectorAll(".rv:not(.in)").forEach(function (el) { el.classList.add("in"); scheduleClean(el); });
  }
  if ("IntersectionObserver" in window && !REDUCED) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); scheduleClean(e.target); io.unobserve(e.target); }
      });
    }, { threshold: 0.08 });
    var watch = function () {
      document.querySelectorAll(".rv:not(.in)").forEach(function (el) { io.observe(el); });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch);
    else watch();
    // Timed fallback: nothing may stay invisible.
    setTimeout(revealAll, 1600);
    setTimeout(revealAll, 4000);
  } else {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", revealAll);
    else revealAll();
    setTimeout(revealAll, 1600);
  }

  /* ---------- shared chain access (sequential single eth_calls) ---------- */
  // NOTE: config.js declares CONFIG with const, which never lands on
  // window — read the bare binding (guarded for pages without config.js).
  var CFG = (typeof CONFIG !== "undefined" && CONFIG) || {
    token: { address: "0x9E1A59c0e073B12E0546f1321eA4cb5A51C71b88" },
    nodes: { address: "0x08b1323a74530BEDd2188b458eBcC856315d8E0f" },
    claim: { address: "0x51A0d0617e76548906040c1Df7466934083980D8" },
    genesisStart: 1794819600,
    rpcs: [
      "https://bsc-dataseed.bnbchain.org",
      "https://bsc-dataseed1.defibit.io",
      "https://bsc-dataseed1.ninicoin.io",
      "https://bsc.publicnode.com",
    ],
  };
  var SEL = {
    currentGraph: "0x87f38529", totalNodes: "0x9592d424",
    nodesInGraph: "0x1b2ed607", participantsOf: "0xe200c857",
    verdictOf: "0xbcaa6cf7", graphEnd: "0x5f348a41", graphOf: "0x69e96bb2",
    kindOf: "0x2345e28c", isHub: "0x32e282f6", isSealed: "0x2c1758c1",
    totalClaimed: "0xd54ad2a1", claimable: "0xd1d58b25",
    claimAmount: "0x23b221a0", feeFor: "0xad6f49a3", balanceOf: "0x70a08231",
  };
  function pad32(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  // Race every RPC in parallel, first success wins (same pattern as
  // board.js). Each attempt carries a hard 6s timeout: one hung
  // endpoint on a mobile network must never stall a whole section.
  function fetchRPC(url, body) {
    return new Promise(function (resolve, reject) {
      var ctl = ("AbortController" in window) ? new AbortController() : null;
      var to = setTimeout(function () {
        if (ctl) ctl.abort();
        reject(new Error("rpc timeout"));
      }, 6000);
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body,
        signal: ctl ? ctl.signal : undefined,
      })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          clearTimeout(to);
          if (j && j.result && j.result !== "0x") resolve(j.result);
          else reject(new Error("empty result"));
        })
        .catch(function (e) { clearTimeout(to); reject(e); });
    });
  }
  function raceAll(tries) {
    if (typeof Promise.any === "function") return Promise.any(tries);
    return new Promise(function (resolve, reject) {
      var left = tries.length, done = false;
      tries.forEach(function (p) {
        p.then(
          function (v) { if (!done) { done = true; resolve(v); } },
          function () { if (--left === 0 && !done) reject(new Error("rpc failed")); }
        );
      });
    });
  }
  var rpcStart = 0;
  async function call(to, data) {
    var body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: to, data: data }, "latest"] });
    var start = rpcStart++ % CFG.rpcs.length, lastErr = null;
    for (var k = 0; k < CFG.rpcs.length; k++) {
      try { return await fetchRPC(CFG.rpcs[(start + k) % CFG.rpcs.length], body); }
      catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("rpc failed");
  }
  function asInt(hex) { return Number(BigInt(hex)); }
  function fmt(n) { return n.toLocaleString("en-US"); }

  /* ---------- count-up tween ---------- */
  var tweens = new WeakMap();
  function tweenNum(el, to, format) {
    if (!el) return;
    format = format || fmt;
    var prev = tweens.get(el);
    var from = prev ? prev.cur : 0;
    if (prev && prev.raf) cancelAnimationFrame(prev.raf);
    if (REDUCED || from === to) { el.textContent = format(to); tweens.set(el, { cur: to, raf: 0 }); return; }
    var state = { cur: from, raf: 0 };
    tweens.set(el, state);
    var t0 = performance.now(), dur = 950;
    var step = function (t) {
      var k = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - k, 3);
      state.cur = Math.round(from + (to - from) * e);
      el.textContent = format(state.cur);
      if (k < 1) state.raf = requestAnimationFrame(step);
    };
    state.raf = requestAnimationFrame(step);
  }

  window.CTXFX = {
    call: call, pad32: pad32, asInt: asInt, fmt: fmt, tweenNum: tweenNum,
    SEL: SEL, CFG: CFG, REDUCED: REDUCED,
  };

  /* ---------- header live chip ---------- */
  function mountChip() {
    var nav = document.querySelector("header.site nav");
    if (!nav || document.getElementById("hdr-chip")) return;
    var chip = document.createElement("span");
    chip.className = "hdr-chip";
    chip.id = "hdr-chip";
    chip.innerHTML = '<span class="dot"></span><span id="hdr-chip-txt">GRAPH ···</span>';
    nav.appendChild(chip);
  }
  async function refreshChip() {
    var txt = document.getElementById("hdr-chip-txt");
    if (!txt) return;
    try {
      var g = asInt(await call(CFG.nodes.address, SEL.currentGraph));
      if (!g) return;
      // Sum all three mint lanes, matching Fig. 1 / Fig. 2 / the board.
      var lanes = [
        CFG.nodes.address,
        "0x189DB6602B8D41a0d14CcCc9e999DC3aF895c3f2",
        "0xE71dc7Bb9cB95fa6Ee92c09a9D79a7C26b78eeAF",
      ];
      var parts = await Promise.all(lanes.map(function (a) {
        return call(a, SEL.nodesInGraph + pad32(g)).then(asInt).catch(function () { return 0; });
      }));
      var n = parts.reduce(function (x, y) { return x + y; }, 0);
      txt.textContent = "GRAPH Nº " + g + " · " + fmt(n) + " NODES";
    } catch (e) { /* keep last good text */ }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { mountChip(); refreshChip(); });
  } else { mountChip(); refreshChip(); }
  setInterval(refreshChip, 60000);

  /* ---------- mobile page menu (<=860px) ---------- */
  (function () {
    var header = document.querySelector("header.site");
    var nav = document.getElementById("site-nav");
    var btn = document.getElementById("menu-btn");
    if (!header || !nav || !btn) return;
    var bar = header.querySelector(".bar");
    var xchip = header.querySelector(".xchip");
    var mq = window.matchMedia("(max-width: 860px)");
    // On mobile the live chip rides in the bar as a strip row and the X
    // stamp becomes a final row inside the panel; on wide screens both
    // go back to their original spots.
    function placeParts() {
      var chip = document.getElementById("hdr-chip");
      if (!bar) return;
      if (mq.matches) {
        if (chip && chip.parentNode !== bar) bar.insertBefore(chip, btn);
        if (xchip && xchip.parentNode !== nav) nav.appendChild(xchip);
      } else {
        if (chip && chip.parentNode !== nav) nav.appendChild(chip);
        if (xchip && xchip.parentNode !== bar) bar.insertBefore(xchip, btn);
      }
    }
    function isOpen() { return header.classList.contains("menu-open"); }
    function setOpen(open) {
      header.classList.toggle("menu-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", open ? "Close page menu" : "Open page menu");
    }
    btn.addEventListener("click", function () { setOpen(!isOpen()); });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) setOpen(false);
    });
    document.addEventListener("click", function (e) {
      if (isOpen() && !header.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && isOpen()) { setOpen(false); btn.focus(); }
    });
    function onMq() { placeParts(); if (!mq.matches) setOpen(false); }
    if (mq.addEventListener) mq.addEventListener("change", onMq);
    else if (mq.addListener) mq.addListener(onMq);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", placeParts);
    else placeParts();
  })();
})();
