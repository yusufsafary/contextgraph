/* Contextgraph atlas v2 · interactive survey layer, every page.
   Live UTC clock + seal/claim countdown dock, scroll survey line,
   pointer node field in hero, table scroll wrappers, active nav,
   value pop on chain reads. No contract calls, no copy claims. */
(function () {
  "use strict";
  var REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ZH = document.documentElement.lang.indexOf("zh") === 0;
  var GENESIS = 1794819600; /* 2026-11-16 09:00 UTC, Graph Nº 1 seals */
  var DAY = 86400;

  function pad(n) { return String(n).padStart(2, "0"); }
  function hms(s) {
    s = Math.max(0, Math.floor(s));
    return pad(Math.floor(s / 3600)) + ":" + pad(Math.floor(s % 3600 / 60)) + ":" + pad(s % 60);
  }

  /* ---------- scroll survey line + back to top ---------- */
  var bar = document.createElement("div");
  bar.className = "v2-progress"; bar.setAttribute("aria-hidden", "true");
  bar.innerHTML = "<i></i><b></b>";
  document.body.appendChild(bar);
  var fill = bar.firstChild, marker = bar.lastChild;
  var topBtn = document.createElement("button");
  topBtn.className = "v2-top"; topBtn.type = "button";
  topBtn.setAttribute("aria-label", ZH ? "回到顶部" : "Back to top");
  topBtn.textContent = "↑";
  topBtn.addEventListener("click", function () {
    window.scrollTo({ top: 0, behavior: REDUCED ? "auto" : "smooth" });
  });
  document.body.appendChild(topBtn);
  var ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var max = document.documentElement.scrollHeight - innerHeight;
      var p = max > 0 ? Math.min(1, scrollY / max) : 0;
      fill.style.transform = "scaleX(" + p + ")";
      marker.style.transform = "translateX(" + (p * innerWidth - 4) + "px) rotate(45deg)";
      topBtn.classList.toggle("in", scrollY > 900);
    });
  }
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll, { passive: true });
  onScroll();

  /* ---------- live survey dock ---------- */
  var dock = document.createElement("aside");
  dock.className = "v2-dock";
  dock.setAttribute("aria-label", ZH ? "实时调查时钟" : "Live survey clock");
  dock.innerHTML =
    '<button class="d-close" type="button" aria-label="Close">×</button>' +
    '<div class="d-top"><span class="d-sq"></span><span class="d-graph"></span></div>' +
    '<div class="d-clock"></div><div class="d-line"></div>';
  document.body.appendChild(dock);
  var dGraph = dock.querySelector(".d-graph"),
      dClock = dock.querySelector(".d-clock"),
      dLine = dock.querySelector(".d-line");
  dock.querySelector(".d-close").addEventListener("click", function () {
    dock.remove();
    try { sessionStorage.setItem("cg-dock-off", "1"); } catch (e) {}
  });
  var dockOff = false;
  try { dockOff = sessionStorage.getItem("cg-dock-off") === "1"; } catch (e) {}
  if (dockOff) dock.remove();
  else requestAnimationFrame(function () { dock.classList.add("in"); });

  function tickClock() {
    var now = Date.now() / 1000;
    var d = new Date();
    dClock.textContent = pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + ":" + pad(d.getUTCSeconds()) + " UTC";
    /* running Graph: seals daily 09:00 UTC from genesis */
    var since = now - GENESIS;
    var graph = Math.floor(since / DAY) + 1; /* Graph Nº 1 planting from genesis */
    var sealAt = GENESIS + graph * DAY;
    var toSeal = sealAt - now;
    /* claim window for most recently sealed Graph: 12:00 to 17:00 UTC seal day */
    var sealedAt = sealAt - DAY;
    var claimOpen = sealedAt + 3 * 3600, claimClose = sealedAt + 8 * 3600;
    dGraph.textContent = (ZH ? "图 Nº " : "Graph Nº ") + graph + (ZH ? " · 调查中" : " · surveying");
    var sealTxt = ZH ? "封印倒计时 " : "Seals in ";
    var line;
    if (now >= claimOpen && now < claimClose) {
      line = '<span class="open">' + (ZH ? "领取窗口开放" : "Claim window open") + "</span> · " +
        (ZH ? "关闭倒计时 " : "closes in ") + "<b>" + hms(claimClose - now) + "</b> · " + sealTxt + "<b>" + hms(toSeal) + "</b>";
    } else if (now < claimOpen) {
      line = (ZH ? "领取开放倒计时 " : "Claims open in ") + "<b>" + hms(claimOpen - now) + "</b> · " + sealTxt + "<b>" + hms(toSeal) + "</b>";
    } else {
      line = (ZH ? "领取 12:00–17:00 UTC" : "Claims 12:00–17:00 UTC") + " · " + sealTxt + "<b>" + hms(toSeal) + "</b>";
    }
    if (dLine.innerHTML !== line) dLine.innerHTML = line;
  }
  if (!dockOff) { tickClock(); setInterval(tickClock, 1000); }

  /* ---------- active nav ---------- */
  var path = location.pathname.replace(/\/$/, "") || "/";
  document.querySelectorAll("header.site nav a").forEach(function (a) {
    var href = a.getAttribute("href") || "";
    if (href === path || (path === "/" && href === "/")) a.classList.add("on");
  });

  /* ---------- tables: scroll-safe wrappers ---------- */
  document.querySelectorAll("table.spec").forEach(function (t) {
    if (t.parentElement.classList.contains("tblwrap")) return;
    var w = document.createElement("div");
    w.className = "tblwrap";
    t.parentNode.insertBefore(w, t);
    w.appendChild(t);
  });

  /* ---------- value pop when chain reads land ---------- */
  if ("MutationObserver" in window && !REDUCED) {
    var mo = new MutationObserver(function (es) {
      es.forEach(function (e) {
        var el = e.target.nodeType === 1 ? e.target : e.target.parentElement;
        if (!el || !el.classList) return;
        el.classList.remove("v2-pop");
        void el.offsetWidth;
        el.classList.add("v2-pop");
      });
    });
    document.querySelectorAll(".board .val,.ledger .val,.sb-val,#b-status,#c-status").forEach(function (el) {
      mo.observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  /* ---------- footer mark sweep ---------- */
  var foot = document.querySelector("footer.site");
  if (foot && "IntersectionObserver" in window) {
    new IntersectionObserver(function (es, io) {
      es.forEach(function (e) {
        if (e.isIntersecting) { foot.classList.add("v2-seen"); io.disconnect(); }
      });
    }, { threshold: 0.15 }).observe(foot);
  }

  /* ---------- pointer node field, hero / first block ---------- */
  if (REDUCED) return;
  var host = document.querySelector("section.hero") ||
             document.querySelector("main.wrap > section.block");
  if (!host) return;
  var cv = document.createElement("canvas");
  cv.className = "v2-field"; cv.setAttribute("aria-hidden", "true");
  host.insertBefore(cv, host.firstChild);
  var ctx = cv.getContext("2d");
  var W = 0, H = 0, nodes = [], px = -9999, py = -9999, raf = 0, visible = true;
  function seed() {
    var r = host.getBoundingClientRect();
    W = cv.width = Math.max(300, r.width);
    H = cv.height = Math.max(200, r.height);
    var n = Math.min(90, Math.floor(W * H / 16000));
    nodes = [];
    for (var i = 0; i < n; i++) {
      nodes.push({
        x: Math.random() * W, y: Math.random() * H,
        vx: (Math.random() - .5) * .22, vy: (Math.random() - .5) * .22,
        s: Math.random() < .12 ? 7 : 4,
        hub: Math.random() < .1
      });
    }
  }
  function draw() {
    raf = 0;
    if (!visible) return;
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < nodes.length; i++) {
      var a = nodes[i];
      a.x += a.vx; a.y += a.vy;
      if (a.x < 0 || a.x > W) a.vx *= -1;
      if (a.y < 0 || a.y > H) a.vy *= -1;
      var dx = a.x - px, dy = a.y - py, d2 = dx * dx + dy * dy;
      if (d2 < 19600) {
        ctx.strokeStyle = "rgba(36,56,255," + (0.5 * (1 - Math.sqrt(d2) / 140)).toFixed(3) + ")";
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(a.x, a.y); ctx.stroke();
      }
      for (var j = i + 1; j < nodes.length; j++) {
        var b = nodes[j], ex = a.x - b.x, ey = a.y - b.y;
        if (ex * ex + ey * ey < 8100) {
          ctx.strokeStyle = "rgba(20,22,26,0.13)";
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      ctx.fillStyle = a.hub ? "#2438ff" : "rgba(20,22,26,0.55)";
      ctx.fillRect(a.x - a.s / 2, a.y - a.s / 2, a.s, a.s);
    }
    raf = requestAnimationFrame(draw);
  }
  function kick() { if (!raf && visible) raf = requestAnimationFrame(draw); }
  host.addEventListener("pointermove", function (e) {
    var r = host.getBoundingClientRect();
    px = e.clientX - r.left; py = e.clientY - r.top; kick();
  }, { passive: true });
  host.addEventListener("pointerleave", function () { px = py = -9999; });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (es) {
      visible = es[0].isIntersecting;
      if (visible) kick();
    }).observe(host);
  }
  var rz;
  addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { seed(); kick(); }, 200); }, { passive: true });
  seed(); kick();
})();
