// Contextgraph upgrade layer 2: Pioneer scoreboard (live reads),
// judging countdown, skeleton dismissal for chain-fed sections,
// and a hero film plate (single player, swapped in on demand).
// Chain access follows fx.js: bare CONFIG via typeof guard, raced
// RPC endpoints, 6s AbortController timeout per attempt.
(function () {
  "use strict";
  var CFG = (typeof CONFIG !== "undefined" && CONFIG) || {
    nodes: { address: "0x08b1323a74530BEDd2188b458eBcC856315d8E0f" },
    claim: { address: "0x51A0d0617e76548906040c1Df7466934083980D8" },
    rpcs: [
      "https://bsc-dataseed.bnbchain.org",
      "https://bsc-dataseed1.defibit.io",
      "https://bsc-dataseed1.ninicoin.io",
      "https://bsc.publicnode.com",
    ],
  };
  var LANES = [
    "0x08b1323a74530BEDd2188b458eBcC856315d8E0f",
    "0x189DB6602B8D41a0d14CcCc9e999DC3aF895c3f2",
    "0xE71dc7Bb9cB95fa6Ee92c09a9D79a7C26b78eeAF",
  ];
  var SEL = {
    currentGraph: "0x87f38529", totalNodes: "0x9592d424",
    nodesInGraph: "0x1b2ed607", totalBurned: "0xd89135cd",
  };
  function pad32(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function fetchRPC(url, body) {
    return new Promise(function (resolve, reject) {
      var ctl = ("AbortController" in window) ? new AbortController() : null;
      var to = setTimeout(function () { if (ctl) ctl.abort(); reject(new Error("rpc timeout")); }, 6000);
      fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: body, signal: ctl ? ctl.signal : undefined,
      }).then(function (r) { return r.json(); }).then(function (j) {
        clearTimeout(to);
        if (j && j.result && j.result !== "0x") resolve(j.result);
        else reject(new Error("empty result"));
      }).catch(function (e) { clearTimeout(to); reject(e); });
    });
  }
  function raceAll(tries) {
    if (typeof Promise.any === "function") return Promise.any(tries);
    return new Promise(function (resolve, reject) {
      var left = tries.length, done = false;
      tries.forEach(function (p) {
        p.then(function (v) { if (!done) { done = true; resolve(v); } },
          function () { if (--left === 0 && !done) reject(new Error("rpc failed")); });
      });
    });
  }
  function call(to, data) {
    var body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: to, data: data }, "latest"] });
    return raceAll(CFG.rpcs.map(function (url) { return fetchRPC(url, body); }));
  }
  function asInt(hex) { return Number(BigInt(hex)); }
  function fmt(n) { return n.toLocaleString("en-US"); }
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Pioneer scoreboard ---------- */
  async function sumLanes(data) {
    var vals = await Promise.all(LANES.map(function (a) {
      return call(a, data).then(asInt).catch(function () { return 0; });
    }));
    return vals.reduce(function (x, y) { return x + y; }, 0);
  }
  async function refreshScore() {
    if (!$("sb-total")) return;
    try {
      var g = asInt(await call(CFG.nodes.address, SEL.currentGraph));
      if (!g) return;
      var inGraph = await sumLanes(SEL.nodesInGraph + pad32(g));
      var total = await sumLanes(SEL.totalNodes);
      var burned = 0;
      try {
        burned = Math.floor(Number(BigInt(await call(CFG.claim.address, SEL.totalBurned)) / (10n ** 18n)));
      } catch (e) { /* keep zero fallback below */ }
      var set = function (id, txt) { var el = $(id); if (el) el.textContent = txt; };
      set("sb-graph", "Nº " + g);
      set("sb-ingraph", fmt(inGraph));
      set("sb-total", fmt(total));
      if (burned) set("sb-burned", fmt(burned));
      var sk = $("skel-score");
      if (sk) sk.classList.add("done");
    } catch (e) { /* keep last good render */ }
  }

  /* ---------- judging countdown: 9 Dec 2026, 08:00 UTC ---------- */
  var CLOSE = Date.UTC(2026, 11, 9, 8, 0, 0);
  function tickCountdown() {
    var el = $("sb-count");
    if (!el) return;
    var left = Math.floor((CLOSE - Date.now()) / 1000);
    if (left <= 0) { el.textContent = "CLOSED"; return; }
    var d = Math.floor(left / 86400);
    var h = String(Math.floor((left % 86400) / 3600)).padStart(2, "0");
    var m = String(Math.floor((left % 3600) / 60)).padStart(2, "0");
    var s = String(left % 60).padStart(2, "0");
    el.textContent = d + "D " + h + ":" + m + ":" + s;
  }

  /* ---------- skeleton dismissal: each section clears its own ---------- */
  function watchText(id, skelId, initial) {
    var target = $(id), skel = $(skelId);
    if (!target || !skel) return;
    var check = function () {
      if (target.textContent && target.textContent !== initial) { skel.classList.add("done"); return true; }
      return false;
    };
    if (check()) return;
    if ("MutationObserver" in window) {
      var mo = new MutationObserver(function () { if (check()) mo.disconnect(); });
      mo.observe(target, { childList: true, characterData: true, subtree: true });
      setTimeout(function () { mo.disconnect(); skel.classList.add("done"); }, 20000);
    }
  }
  function watchFeed() {
    var ul = $("feed-list"), plate = document.querySelector(".plate.feed");
    if (!ul || !plate) return;
    var check = function () {
      var t = ul.textContent || "";
      if (t.indexOf("Reading chain") === -1 && ul.children.length) { plate.classList.remove("loading"); return true; }
      return false;
    };
    if (check()) return;
    if ("MutationObserver" in window) {
      var mo = new MutationObserver(function () { if (check()) mo.disconnect(); });
      mo.observe(ul, { childList: true, characterData: true, subtree: true });
      setTimeout(function () { mo.disconnect(); plate.classList.remove("loading"); }, 20000);
    }
  }
  function stripDone(id, stripSel) {
    var target = $(id), strip = document.querySelector(stripSel);
    if (!target || !strip) return;
    var check = function () {
      if (target.textContent && target.textContent.indexOf("Reading chain") === -1) { strip.classList.remove("loading"); return true; }
      return false;
    };
    if (check()) return;
    if ("MutationObserver" in window) {
      var mo = new MutationObserver(function () { if (check()) mo.disconnect(); });
      mo.observe(target, { childList: true, characterData: true, subtree: true });
      setTimeout(function () { mo.disconnect(); strip.classList.remove("loading"); }, 20000);
    }
  }

  /* ---------- hero film plate: one player, swapped in on click ---------- */
  function mountFilm() {
    var btn = $("fh-play"), frame = $("fh-frame");
    if (!btn || !frame) return;
    btn.addEventListener("click", function () {
      var v = document.createElement("video");
      v.setAttribute("controls", "");
      v.setAttribute("playsinline", "");
      v.setAttribute("preload", "metadata");
      v.setAttribute("poster", "/img/film-poster.png");
      v.src = "/media/graph11-film.mp4";
      frame.innerHTML = "";
      frame.appendChild(v);
      var p = v.play();
      if (p && p.catch) p.catch(function () { /* user can press play */ });
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    refreshScore();
    setInterval(refreshScore, 60000);
    tickCountdown();
    setInterval(tickCountdown, 1000);
    watchText("phyto-nodes", "skel-fig2", "NODES DRAWN · 0");
    watchText("l-total", "skel-ledger", "···");
    watchFeed();
    stripDone("hp-status", ".pass-strip");
    stripDone("sv-mini-q", ".survey-strip");
    mountFilm();
    // Hard fallback: no skeleton may outlive 20 seconds.
    setTimeout(function () {
      document.querySelectorAll(".skelov:not(.done), .skeltag:not(.done)").forEach(function (el) { el.classList.add("done"); });
      document.querySelectorAll(".loading").forEach(function (el) { el.classList.remove("loading"); });
    }, 20000);
  });
})();
