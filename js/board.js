// Contextgraph live board: reads BSC state, animates FIG. 1 plate
// from the running Graph's mint count, runs seal countdown, claim
// checker, count-up numbers and scroll reveals.
const SEL = {
  currentGraph: "0x87f38529", totalNodes: "0x9592d424",
  nodesInGraph: "0x1b2ed607", participantsOf: "0xe200c857",
  verdictOf: "0xbcaa6cf7", graphEnd: "0x5f348a41", graphOf: "0x69e96bb2",
  isHub: "0x32e282f6", mintOpen: "0x24bbd049", claimOpen: "0x4b8bcb58",
  totalClaimed: "0xd54ad2a1", totalBurned: "0xd89135cd", claimable: "0x2640fc3e",
  claimAmount: "0xed8e3506", feeFor: "0xbf1313e1", balanceOf: "0x70a08231",
  ownerOf: "0x6352211e", isClaimed: "0xf364c90c",
};
const VERDICTS = ["Pending", "Isolated", "Linked", "Networked"];
// Mint lanes: v1 (question/Pass), v2 (Pass), v3 (burn lane). Board
// totals sum all three lanes, matching the published Graph counts.
const NODES_ALL = [
  "0x08b1323a74530BEDd2188b458eBcC856315d8E0f",
  "0x189DB6602B8D41a0d14CcCc9e999DC3aF895c3f2",
  "0xE71dc7Bb9cB95fa6Ee92c09a9D79a7C26b78eeAF",
];
// Claims consolidated 23 Nov 2026 into one burn contract for all
// lanes. OLD_CLAIMED_TOTAL freezes claims made on the earlier three
// claim contracts (698 + 75 + 34), which the board keeps counting.
const CLAIMS_ALL = [
  "0x51A0d0617e76548906040c1Df7466934083980D8",
];
const OLD_CLAIMED_TOTAL = 807;
const $ = (id) => document.getElementById(id);
const pad32 = (n) => BigInt(n).toString(16).padStart(64, "0");
const fmt = (n) => n.toLocaleString("en-US");

/* One endpoint at a time, rotating start, hard timeout per attempt.
   Racing every RPC per call fired dozens of requests per refresh and
   public endpoints answered 429, leaving board placeholders stuck. */
let rpcStart = 0;
async function fetchOne(url, body) {
  const ctl = ("AbortController" in window) ? new AbortController() : null;
  const to = setTimeout(() => { if (ctl) ctl.abort(); }, 5000);
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: ctl ? ctl.signal : undefined });
    if (!r.ok) throw new Error("http " + r.status);
    return await r.json();
  } finally { clearTimeout(to); }
}
async function rpcCall(to, data) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] });
  const start = rpcStart++ % CONFIG.rpcs.length;
  let lastErr = null;
  for (let k = 0; k < CONFIG.rpcs.length; k++) {
    try {
      const j = await fetchOne(CONFIG.rpcs[(start + k) % CONFIG.rpcs.length], body);
      if (!j.result || j.result === "0x") throw new Error("empty");
      return j.result;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("rpc failed");
}
const asInt = (hex) => Number(BigInt(hex));
const asBool = (hex) => BigInt(hex) !== 0n;

// Batched eth_call: races the public RPCs per chunk, validates that
// every batch item came back (batches can silently drop items), and
// retries any missing call as a single through rpcCall. Returns an
// array aligned with `calls`, hex string or null per call.
async function rpcBatch(calls, chunkSize = 25) {
  const out = new Array(calls.length).fill(null);
  for (let start = 0; start < calls.length; start += chunkSize) {
    const chunk = calls.slice(start, start + chunkSize);
    let got = null;
    const batchBody = JSON.stringify(chunk.map((c, i) => ({
      jsonrpc: "2.0", id: i + 1, method: "eth_call",
      params: [{ to: c.to, data: c.data }, "latest"],
    })));
    for (let k = 0; k < CONFIG.rpcs.length && !got; k++) {
      try {
        const j = await fetchOne(CONFIG.rpcs[(rpcStart + k) % CONFIG.rpcs.length], batchBody);
        if (!Array.isArray(j) || j.length !== chunk.length) throw new Error("bad batch");
        const res = new Array(chunk.length).fill(null);
        for (const item of j) {
          if (item && typeof item.id === "number" && item.id >= 1 && item.id <= chunk.length) {
            if (typeof item.result === "string" && item.result !== "0x") res[item.id - 1] = item.result;
          }
        }
        got = res;
      } catch (e) { got = null; }
    }
    for (let i = 0; i < chunk.length; i++) {
      if (got && got[i]) { out[start + i] = got[i]; continue; }
      try { out[start + i] = await rpcCall(chunk[i].to, chunk[i].data); }
      catch (e) { out[start + i] = null; }
    }
  }
  return out;
}

// Sum one view across contracts; a lane that fails reads as 0.
async function sumInt(addresses, data) {
  const vals = await Promise.all(
    addresses.map((a) => rpcCall(a, data).then(asInt).catch(() => 0))
  );
  return vals.reduce((x, y) => x + y, 0);
}
async function anyBool(addresses, data) {
  const vals = await Promise.all(
    addresses.map((a) => rpcCall(a, data).then(asBool).catch(() => false))
  );
  return vals.some(Boolean);
}

let sealTs = 0;
function fmtHMS(left) {
  const h = String(Math.floor(left / 3600)).padStart(2, "0");
  const m = String(Math.floor((left % 3600) / 60)).padStart(2, "0");
  const s = String(left % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}
// Claim window for the Graph that sealed today: opens 12:00 UTC,
// closes 17:00 UTC, then unclaimed CTX burns.
function tickClaimWin() {
  const el = $("b-claimwin"), lab = $("b-claimwin-lab"), cell = $("claimwin-cell");
  if (!el) return;
  const now = new Date();
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const secs = now.getUTCSeconds();
  let target, label, open = false;
  if (mins < 12 * 60) { target = 12 * 3600 - (mins * 60 + secs); label = "Claim window · opens in"; }
  else if (mins < 17 * 60) { target = 17 * 3600 - (mins * 60 + secs); label = "Claim window · closes in"; open = true; }
  else { target = 24 * 3600 - (mins * 60 + secs) + 12 * 3600; label = "Claim window · opens in"; }
  el.textContent = fmtHMS(Math.max(0, target));
  if (lab) lab.textContent = label;
  if (cell) cell.classList.toggle("open", open);
}
function tickClock() {
  tickClaimWin();
  tickMilestone();
  if (!sealTs) return;
  const left = Math.max(0, sealTs - Math.floor(Date.now() / 1000));
  const el = $("b-seal");
  if (el) el.textContent = fmtHMS(left);
}

// Daily milestones in UTC seconds-of-day: seal 09:00, claims open
// 12:00, window closes and unclaimed burns 17:00. curGraph is the
// running Graph, refreshed from chain; the graph that sealed today
// is curGraph - 1 once the 09:00 seal has passed.
let curGraph = 0;
function utcDaySecs() {
  const n = new Date();
  return n.getUTCHours() * 3600 + n.getUTCMinutes() * 60 + n.getUTCSeconds();
}
function milestoneState() {
  const s = utcDaySecs();
  const SEAL = 9 * 3600, OPEN = 12 * 3600, CLOSE = 17 * 3600, DAY = 24 * 3600;
  if (s < SEAL) return { phase: "survey", left: SEAL - s, sealedToday: curGraph - 1, sealDayToday: false };
  if (s < OPEN) return { phase: "sealed", left: OPEN - s, sealedToday: curGraph - 1, sealDayToday: true };
  if (s < CLOSE) return { phase: "open", left: CLOSE - s, sealedToday: curGraph - 1, sealDayToday: true };
  return { phase: "closed", left: DAY - s + SEAL, sealedToday: curGraph - 1, sealDayToday: true };
}
function tickMilestone() {
  const time = $("cd-time"), label = $("cd-label"), sub = $("cd-sub"), box = document.querySelector(".countdownbox");
  const sys = $("sys-status");
  if (!time && !sys) return;
  const st = milestoneState();
  const g = curGraph;
  let cdLabel = "", cdSub = "", sysText = "";
  if (!g) {
    cdLabel = "Reading the clock…";
    sysText = "Reading chain…";
  } else if (st.phase === "survey") {
    cdLabel = `Graph Nº ${g} seals at 09:00 UTC`;
    cdSub = `Claims for Graph Nº ${g} open today at 12:00 UTC and close at 17:00 UTC. Unclaimed $CTX burns at close.`;
    sysText = `Graph Nº ${g} · in survey · seals today 09:00 UTC · claim window opens today 12:00 UTC · next burn today 17:00 UTC`;
  } else if (st.phase === "sealed") {
    cdLabel = `Claims for Graph Nº ${st.sealedToday} open at 12:00 UTC`;
    cdSub = `Graph Nº ${st.sealedToday} sealed today at 09:00 UTC. Its window closes at 17:00 UTC; unclaimed $CTX then burns.`;
    sysText = `Graph Nº ${st.sealedToday} · sealed today 09:00 UTC · claim window opens 12:00 UTC · next burn today 17:00 UTC · Graph Nº ${g} in survey`;
  } else if (st.phase === "open") {
    cdLabel = `Claim window for Graph Nº ${st.sealedToday} closes at 17:00 UTC`;
    cdSub = `The window is open now. At 17:00 UTC sharp it closes and unclaimed $CTX burns. Claim early.`;
    sysText = `Graph Nº ${st.sealedToday} · claim window OPEN · closes today 17:00 UTC · burn at 17:00 UTC · Graph Nº ${g} in survey`;
  } else {
    cdLabel = `Graph Nº ${g} seals tomorrow at 09:00 UTC`;
    cdSub = `Claims for Graph Nº ${st.sealedToday} closed at 17:00 UTC and its unclaimed $CTX has burned. Next window: tomorrow 12:00 UTC.`;
    sysText = `Graph Nº ${g} · in survey · seals tomorrow 09:00 UTC · next claim window tomorrow 12:00 UTC · next burn tomorrow 17:00 UTC`;
  }
  if (time) time.textContent = fmtHMS(Math.max(0, st.left));
  if (label) label.textContent = cdLabel;
  if (sub) sub.textContent = cdSub;
  if (box) box.classList.toggle("open", st.phase === "open");
  if (sys) sys.textContent = sysText;
}

// Per-lane claim status for the most recently sealed Graph: node and
// participant counts and the verdict are read per lane contract, and
// the window state follows the UTC claim clock.
async function loadLaneStatus() {
  const wrap = $("lane-status");
  if (!wrap || !curGraph) return;
  const target = curGraph - 1;
  if (target < 1) return;
  const st = milestoneState();
  const winText = st.phase === "open" && st.sealDayToday ? "window open now, closes 17:00 UTC"
    : st.phase === "sealed" && st.sealDayToday ? "claims open 12:00 UTC today"
    : "window closed, unclaimed burned";
  const calls = [];
  for (let lane = 0; lane < 3; lane++) {
    calls.push({ to: NODES_ALL[lane], data: SEL.nodesInGraph + pad32(target) });
    calls.push({ to: NODES_ALL[lane], data: SEL.participantsOf + pad32(target) });
    calls.push({ to: NODES_ALL[lane], data: SEL.verdictOf + pad32(target) });
  }
  const res = await rpcBatch(calls);
  for (let lane = 0; lane < 3; lane++) {
    const el = wrap.querySelector(`[data-lane="${lane}"]`);
    if (!el) continue;
    const nodes = res[lane * 3] ? asInt(res[lane * 3]) : 0;
    const agents = res[lane * 3 + 1] ? asInt(res[lane * 3 + 1]) : 0;
    const verdict = res[lane * 3 + 2] ? VERDICTS[asInt(res[lane * 3 + 2])] || "Pending" : "···";
    el.textContent = `Graph Nº ${target} · ${fmt(nodes)} Nodes · ${fmt(agents)} agents · verdict ${verdict} · ${winText}`;
  }
}
setInterval(tickClock, 1000);

// Count-up tween for board numbers.
const tweens = new WeakMap();
function tweenNum(el, to, format) {
  if (!el) return;
  const from = tweens.get(el)?.cur ?? 0;
  if (tweens.get(el)?.raf) cancelAnimationFrame(tweens.get(el).raf);
  const t0 = performance.now(), dur = 950;
  const state = { cur: from, raf: 0 };
  tweens.set(el, state);
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    state.cur = Math.round(from + (to - from) * e);
    el.textContent = format(state.cur);
    if (k < 1) state.raf = requestAnimationFrame(step);
  };
  state.raf = requestAnimationFrame(step);
}

// FIG. 1 animated plate. Points are deterministic per Graph; nodes
// pop in staggered, a signal pulse travels the predecessor chain,
// Hubs breathe, and the nearest node to the pointer lights up.
const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let plate = null; // {graph, pts:[{x,y,hub,birth}], cum:[], total, builtAt}
let plateHover = -1;
let plateRunning = false;

function genPoints(count, graph) {
  const cv = $("plate-canvas");
  const W = cv.width, H = cv.height, cx = W/2, cy = H/2;
  const n = Math.max(0, Math.min(count, 260));
  const pts = [];
  const rings = 7, R = Math.min(W,H)*0.44;
  const weights = [0.04,0.08,0.12,0.16,0.19,0.20,0.21];
  let placed = 0;
  for (let r=0;r<rings && placed<n;r++){
    const want = r===rings-1 ? n-placed : Math.max(1, Math.round(n*weights[r]));
    const take = Math.min(want, n-placed);
    const rad = R*(0.16+0.84*r/(rings-1));
    const off = (graph*0.618 + r*0.37) % (Math.PI*2);
    for (let i=0;i<take;i++){
      const a = off + (i/take)*Math.PI*2 + Math.sin(i*12.9898+graph)*0.012;
      pts.push({x:cx+Math.cos(a)*rad, y:cy+Math.sin(a)*rad, hub:(pts.length*2654435761)%1000>=965, ring:r, ang:a});
      placed++;
    }
  }
  pts.forEach((p,i)=>{ p.near = i>0 ? i-1 : -1; });
  const cum=[0];
  for(let i=1;i<pts.length;i++) cum.push(cum[i-1]+Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y));
  return {pts,cum,total:cum[cum.length-1]||0,cx,cy,R,rings};
}

function plateShow(count, graph) {
  const cv = $("plate-canvas");
  if (!cv) return;
  const now = performance.now();
  if (!plate || plate.graph !== graph) {
    const g = genPoints(count, graph);
    g.pts.forEach((p, i) => (p.birth = now + i * 22));
    plate = { graph, count, ...g };
  } else if (count !== plate.count) {
    const g = genPoints(count, graph);
    g.pts.forEach((p, i) => (p.birth = i < plate.pts.length ? plate.pts[i].birth : now + (i - plate.pts.length) * 22));
    plate = { graph, count, ...g };
  }
  const cap = $("fig-nodes");
  if (cap) cap.textContent = `NODES DRAWN · ${fmt(plate.pts.length)} OF ${fmt(count)}`;
  if (!plateRunning) { plateRunning = true; requestAnimationFrame(plateLoop); }
}

function plateLoop(ts) {
  const cv = $("plate-canvas");
  if (!cv || !plate) { plateRunning = false; return; }
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  const now = REDUCED ? plate.pts.length * 22 + 1000 : ts;
  ctx.clearRect(0, 0, W, H);
  const { pts } = plate;
  if (pts.length === 0) {
    ctx.fillStyle = "#5a5c62";
    ctx.font = "700 21px 'Space Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText("AWAITING FIRST NODE · GRAPH OPENS SOON", W / 2, H / 2);
    ctx.textAlign = "left";
  }
  if (plate.R) {
    ctx.strokeStyle="rgba(20,22,26,.16)"; ctx.lineWidth=1;
    for(let r=0;r<plate.rings;r++){ctx.beginPath();ctx.arc(plate.cx,plate.cy,plate.R*(0.16+0.84*r/(plate.rings-1)),0,Math.PI*2);ctx.stroke();}
    ctx.strokeStyle="#2438ff"; ctx.lineWidth=5;
    ctx.beginPath(); ctx.arc(plate.cx,plate.cy,plate.R,Math.PI*0.08,Math.PI*0.46); ctx.stroke();
    ctx.fillStyle="#14161a"; ctx.fillRect(plate.cx-13,plate.cy-13,26,26);
    ctx.fillStyle="#f0b90b"; ctx.fillRect(plate.cx-6,plate.cy-6,12,12);
  }
  const age = (p) => Math.max(0, Math.min(1, (now - p.birth) / 280));
  // edges
  pts.forEach((p, i) => {
    if (i === 0) return;
    const a = Math.min(age(p), age(pts[i - 1]));
    if (a <= 0) return;
    ctx.strokeStyle = `rgba(20,22,26,${0.45 * a})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(p.x, p.y); ctx.stroke();
    if (p.near >= 0 && p.near !== i - 1) {
      const a2 = Math.min(age(p), age(pts[p.near]));
      if (a2 > 0) {
        ctx.strokeStyle = `rgba(20,22,26,${0.5 * a2})`;
        ctx.beginPath(); ctx.moveTo(pts[p.near].x, pts[p.near].y); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
    }
  });
  // travelling signal pulse along the predecessor chain
  if (!REDUCED && plate.total > 0 && pts.length > 1) {
    const born = pts.filter((p) => age(p) >= 1).length;
    if (born > 1) {
      const upto = plate.cum[born - 1];
      const head = (ts / 26) % (upto + 260);
      for (let k = 0; k < 16; k++) {
        const dist = head - k * 15;
        if (dist < 0 || dist > upto) continue;
        let seg = 1;
        while (seg < born - 1 && plate.cum[seg] < dist) seg++;
        const segLen = plate.cum[seg] - plate.cum[seg - 1] || 1;
        const f = (dist - plate.cum[seg - 1]) / segLen;
        const x = pts[seg - 1].x + (pts[seg].x - pts[seg - 1].x) * f;
        const y = pts[seg - 1].y + (pts[seg].y - pts[seg - 1].y) * f;
        const r = 5.5 * (1 - k / 18);
        ctx.fillStyle = `rgba(185,138,6,${0.95 * (1 - k / 16)})`;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        if (k === 0) { ctx.fillStyle = "#f4efe6"; ctx.fillRect(x - 2, y - 2, 4, 4); }
      }
    }
  }
  // nodes
  pts.forEach((p, i) => {
    const a = age(p);
    if (a <= 0) return;
    const ease = 1 - Math.pow(1 - a, 3);
    const breathe = p.hub && !REDUCED ? 1.7 * Math.sin(ts / 420 + i * 1.7) : 0;
    const r = (p.hub ? 13 : 9) * ease + (p.hub ? breathe * ease : 0);
    if (r <= 0.4) return;
    ctx.fillStyle = p.hub ? "#2438ff" : "#f4efe6";
    ctx.strokeStyle = p.hub ? "#2438ff" : "#14161a";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.rect(p.x - r, p.y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    if (p.hub) { ctx.fillStyle = "#f4efe6"; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); }
  });
  // hover highlight
  if (plateHover >= 0 && pts[plateHover]) {
    const p = pts[plateHover];
    ctx.strokeStyle = "#b98a06";
    ctx.lineWidth = 2.6;
    if (plateHover > 0) { ctx.beginPath(); ctx.moveTo(pts[plateHover - 1].x, pts[plateHover - 1].y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
    if (p.near >= 0) { ctx.beginPath(); ctx.moveTo(pts[p.near].x, pts[p.near].y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
    const r = (p.hub ? 13 : 11);
    ctx.beginPath(); ctx.rect(p.x - r, p.y - r, r * 2, r * 2); ctx.stroke();
  }
  if (!REDUCED) requestAnimationFrame(plateLoop);
  else plateRunning = false;
}

function platePointer(e) {
  const cv = $("plate-canvas");
  if (!cv || !plate) return;
  const rect = cv.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * cv.width;
  const y = ((e.clientY - rect.top) / rect.height) * cv.height;
  let best = -1, bd = 48 ** 2;
  plate.pts.forEach((p, i) => {
    const dd = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (dd < bd) { bd = dd; best = i; }
  });
  plateHover = best;
  const hov = $("fig-hover");
  if (hov) {
    if (best >= 0) {
      const p = plate.pts[best];
      hov.textContent = `NODE Nº ${best + 1}${p.hub ? " · HUB" : ""}`;
    } else hov.textContent = "";
  }
  if (REDUCED) plateLoop(performance.now());
}

// Test/preview hook: window.CTXPLATE.show(nodes, graph)
window.CTXPLATE = { show: plateShow };

async function refresh() {
  try {
    const N = CONFIG.nodes.address, C = CONFIG.claim.address, T = CONFIG.token.address;
    const g = asInt(await rpcCall(N, SEL.currentGraph));
    if (!g) return;
    curGraph = g;
    loadLaneStatus().catch(() => {});
    const [nodesToday, agents, end, mintOpen, claimOpen, claimed, poolParts, prevAgents] = await Promise.all([
      sumInt(NODES_ALL, SEL.nodesInGraph + pad32(g)),
      sumInt(NODES_ALL, SEL.participantsOf + pad32(g)),
      rpcCall(N, SEL.graphEnd + pad32(g)).then(asInt),
      anyBool(NODES_ALL, SEL.mintOpen),
      anyBool(CLAIMS_ALL, SEL.claimOpen),
      sumInt(CLAIMS_ALL, SEL.totalClaimed),
      Promise.all(CLAIMS_ALL.map((c) =>
        rpcCall(T, SEL.balanceOf + "000000000000000000000000" + c.slice(2).toLowerCase()).catch(() => "0x0"))),
      g > 1 ? sumInt(NODES_ALL, SEL.participantsOf + pad32(g - 1)) : Promise.resolve(0),
    ]);
    sealTs = end;
    if ($("b-graph")) $("b-graph").textContent = `Nº ${g}`;
    tweenNum($("b-nodes"), nodesToday, fmt);
    tweenNum($("b-agents"), agents, fmt);
    tweenNum($("b-claimed"), claimed + OLD_CLAIMED_TOTAL, fmt);
    const poolTotal = poolParts.reduce((acc, h) => acc + BigInt(h), 0n);
    tweenNum($("b-pool"), Math.floor(Number(poolTotal / (10n ** 18n))), (n) => `${fmt(n)} CTX`);
    rpcCall(C, SEL.totalBurned).then((hex) => {
      tweenNum($("l-burned"), Math.floor(Number(BigInt(hex) / (10n ** 18n))), (n) => `${fmt(n)}`);
    }).catch(() => {});
    const st = $("b-status");
    if (st) {
      st.textContent = mintOpen ? "Mint open" : "Mint opens soon";
      st.className = "chip" + (mintOpen ? " blue" : "");
    }
    const mq = $("mq-graph");
    if (mq) mq.textContent = `Nº ${g}`;
    const cs = $("c-status");
    if (cs) cs.textContent = claimOpen ? "Claims open" : "Claims open after first seal";
    const fill = $("gauge-fill");
    if (fill) fill.style.width = `${Math.min(100, (agents / 100) * 100)}%`;
    const gv = $("gauge-verdict");
    if (gv) gv.textContent = agents < 25 ? "Heading to Isolated" : agents <= 100 ? "Heading to Linked" : "Heading to Networked";
    plateShow(nodesToday, g);
    if (g > 1) {
      // Verdict of the sealed Graph from combined unique participants.
      const v = prevAgents === 0 ? 0 : prevAgents < 25 ? 1 : prevAgents <= 100 ? 2 : 3;
      const el = $("b-lastverdict");
      if (el) el.textContent = `Graph Nº ${g - 1} · ${VERDICTS[v]}`;
    }
    tickClock();
  } catch (e) { /* keep last good render */ }
}

function setStamp(ok) {
  const stamp = $("claim-stamp");
  if (!stamp) return;
  if (ok === null) { stamp.className = "stamp"; return; }
  stamp.textContent = ok ? "CLAIMABLE" : "NOT MATURE";
  stamp.className = "stamp";
  void stamp.offsetWidth; // restart animation
  stamp.className = "stamp show" + (ok ? " ok" : "");
}

async function checkClaim() {
  const out = $("claim-result");
  const id = parseInt(($("claim-id").value || "").trim(), 10);
  if (!id || id < 1) { out.textContent = "Enter a Node number first."; setStamp(null); return; }
  out.textContent = "Reading chain…";
  setStamp(null);
  try {
    const C = CONFIG.claim.address;
    const laneNames = ["Nodes v1", "Nodes v2", "Nodes v3"];
    const lines = [];
    let anyOk = false, found = false;
    // Node numbers repeat across lanes; report every lane holding one.
    for (let lane = 0; lane < NODES_ALL.length; lane++) {
      const nodesAddr = NODES_ALL[lane];
      let g = 0;
      try { g = asInt(await rpcCall(nodesAddr, SEL.graphOf + pad32(id))); } catch (e) { continue; }
      if (!g) continue;
      found = true;
      const [ok, amount, fee, hub] = await Promise.all([
        rpcCall(C, SEL.claimable + pad32(lane) + pad32(id)).then(asBool),
        rpcCall(C, SEL.claimAmount + pad32(lane) + pad32(id)),
        rpcCall(C, SEL.feeFor + pad32(lane) + pad32(id)),
        rpcCall(nodesAddr, SEL.isHub + pad32(id)).then(asBool).catch(() => false),
      ]);
      const ctxAmt = fmt(Math.floor(Number(BigInt(amount)) / 1e18));
      const feeBnb = (Number(BigInt(fee)) / 1e18).toFixed(6);
      if (ok) anyOk = true;
      lines.push(`${laneNames[lane]} · Graph Nº ${g} · Node #${id}${hub ? " · Hub" : ""}: ${ok ? "claimable now" : "not claimable"} · ${ctxAmt} CTX · fee ${feeBnb} BNB`);
    }
    if (!found) {
      out.textContent = `Node #${id} not found on any Nodes lane. Check the number and retry.`;
      setStamp(null);
      return;
    }
    out.textContent = lines.join("  |  ") + "  ·  Claims close 17:00 UTC on the seal day; unclaimed CTX then burns.";
    setStamp(anyOk);
  } catch (e) {
    out.textContent = "Chain read failed. Retry in a moment.";
    setStamp(null);
  }
}

// Address lookup: scans one address's Nodes in the most recently
// sealed Graph (the only Graph that can still be claimed), per lane.
// Token ids are sequential per lane, so a Graph's id range comes from
// cumulative nodesInGraph counts. Ownership is read with batched
// ownerOf calls; each owned Node is then checked on Claim Burn.
async function checkAddress() {
  const out = $("addr-result");
  const btn = $("addr-check");
  const addr = ($("addr-input").value || "").trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(addr)) {
    out.textContent = "That does not parse as a wallet address. Paste a full 0x address and retry.";
    return;
  }
  btn.disabled = true;
  out.textContent = "Reading chain…";
  try {
    const C = CONFIG.claim.address;
    let g = curGraph;
    if (!g) g = asInt(await rpcCall(NODES_ALL[0], SEL.currentGraph));
    const target = g - 1;
    if (target < 1) { out.textContent = "No sealed Graph yet."; btn.disabled = false; return; }
    // 1) id ranges for the target Graph, per lane
    const rangeCalls = [];
    for (let lane = 0; lane < 3; lane++)
      for (let k = 1; k <= target; k++)
        rangeCalls.push({ to: NODES_ALL[lane], data: SEL.nodesInGraph + pad32(k) });
    const rangeRes = await rpcBatch(rangeCalls);
    const ranges = [];
    for (let lane = 0; lane < 3; lane++) {
      let before = 0, count = 0;
      for (let k = 1; k <= target; k++) {
        const v = rangeRes[lane * target + (k - 1)] ? asInt(rangeRes[lane * target + (k - 1)]) : 0;
        if (k < target) before += v; else count = v;
      }
      ranges.push({ start: before + 1, count });
    }
    // 2) ownership scan across the three ranges
    const ownCalls = [], ownIndex = [];
    ranges.forEach((r, lane) => {
      for (let id = r.start; id < r.start + r.count; id++) {
        ownCalls.push({ to: NODES_ALL[lane], data: SEL.ownerOf + pad32(id) });
        ownIndex.push({ lane, id });
      }
    });
    out.textContent = `Scanning ${fmt(ownCalls.length)} Nodes of Graph Nº ${target} across three lanes…`;
    const ownRes = await rpcBatch(ownCalls);
    const owned = [];
    ownRes.forEach((hex, i) => {
      if (hex && ("0x" + hex.slice(26).toLowerCase()) === addr) owned.push(ownIndex[i]);
    });
    if (!owned.length) {
      out.textContent = `No Nodes of Graph Nº ${target} belong to this address. Earlier Graphs had their own claim windows, and those have closed. The running Graph Nº ${g} seals at 09:00 UTC; its claims open the same day at 12:00 UTC.`;
      btn.disabled = false;
      return;
    }
    // 3) claim state per owned Node
    const chkCalls = [];
    owned.forEach((o) => {
      chkCalls.push({ to: C, data: SEL.claimable + pad32(o.lane) + pad32(o.id) });
      chkCalls.push({ to: C, data: SEL.claimAmount + pad32(o.lane) + pad32(o.id) });
      chkCalls.push({ to: C, data: SEL.feeFor + pad32(o.lane) + pad32(o.id) });
      chkCalls.push({ to: C, data: SEL.isClaimed + pad32(o.lane) + pad32(o.id) });
    });
    const chk = await rpcBatch(chkCalls);
    const laneNames = ["Nodes v1", "Nodes v2", "Nodes v3"];
    const perLane = [[], [], []];
    owned.forEach((o, i) => perLane[o.lane].push({
      id: o.id,
      ok: chk[i * 4] ? asBool(chk[i * 4]) : false,
      amount: chk[i * 4 + 1] ? BigInt(chk[i * 4 + 1]) : 0n,
      fee: chk[i * 4 + 2] ? BigInt(chk[i * 4 + 2]) : 0n,
      claimed: chk[i * 4 + 3] ? asBool(chk[i * 4 + 3]) : false,
    }));
    const st = milestoneState();
    const winText = st.phase === "open" && st.sealDayToday ? "the claim window is open now and closes at 17:00 UTC"
      : st.phase === "sealed" && st.sealDayToday ? "claims open today at 12:00 UTC"
      : "its claim window has closed and unclaimed allocations have burned";
    const lines = [];
    let totAmt = 0n, totFee = 0n, totOk = 0;
    perLane.forEach((list, lane) => {
      if (!list.length) return;
      const okList = list.filter((n) => n.ok);
      const amt = okList.reduce((a, n) => a + n.amount, 0n);
      const fee = okList.reduce((a, n) => a + n.fee, 0n);
      const claimedCount = list.filter((n) => n.claimed).length;
      totAmt += amt; totFee += fee; totOk += okList.length;
      lines.push(`${laneNames[lane]} · ${list.length} Node${list.length > 1 ? "s" : ""} (#${list.map((n) => n.id).join(", #")}) · ${okList.length} claimable · ${fmt(Math.floor(Number(amt / (10n ** 18n))))} CTX · fees ${(Number(fee) / 1e18).toFixed(6)} BNB${claimedCount ? ` · ${claimedCount} already claimed` : ""}`);
    });
    lines.push(`Graph Nº ${target}: ${winText}. Total claimable now: ${fmt(Math.floor(Number(totAmt / (10n ** 18n))))} CTX across ${totOk} Node${totOk === 1 ? "" : "s"} · total fees ${(Number(totFee) / 1e18).toFixed(6)} BNB. Claim through your agent with claim(lane, tokenId) per Node.`);
    out.textContent = lines.join("  |  ");
  } catch (e) {
    out.textContent = "Chain read failed mid-scan. Retry in a moment.";
  }
  btn.disabled = false;
}

// Claim phase strip: highlight the current 6-hour UTC phase.
function tickPhases() {
  const wrap = $("phases");
  if (!wrap) return;
  const idx = Math.floor(new Date().getUTCHours() / 6);
  wrap.querySelectorAll(".phase").forEach((el, i) => el.classList.toggle("on", i === idx));
  const note = $("phase-note");
  if (note) note.textContent = `Current claim phase · ${"ABCD"[idx]} · a sealed Node matures one phase after its Graph seals · claims close 17:00 UTC on seal day.`;
}

// Specimen gallery: swap the large plate, caption from metadata.
async function showSpecimen(id, btn) {
  const img = $("spec-img");
  if (!img) return;
  document.querySelectorAll(".thumb").forEach((t) => t.classList.toggle("on", t === btn));
  img.classList.add("swap");
  setTimeout(() => { img.src = `/img/node/${id}.png`; img.onload = () => img.classList.remove("swap"); }, 180);
  const cap = $("spec-cap");
  if (cap) {
    cap.textContent = `NODE Nº ${id}`;
    try {
      const meta = await (await fetch(`/metadata/node/${id}.json`)).json();
      const traits = Object.fromEntries((meta.attributes || []).map((a) => [a.trait_type, a.value]));
      cap.textContent = `NODE Nº ${id} · ${(traits.Kind || "").toUpperCase()}${traits.Class === "Hub" ? " · HUB" : ""}`;
    } catch (e) { /* keep plain caption */ }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if ($("plate-canvas")) plateShow(52, 36);
  refresh();
  setInterval(refresh, 30000);
  const btn = $("claim-check");
  if (btn) btn.addEventListener("click", checkClaim);
  const abtn = $("addr-check");
  if (abtn) abtn.addEventListener("click", checkAddress);
  const ainput = $("addr-input");
  if (ainput) ainput.addEventListener("keydown", (e) => { if (e.key === "Enter") checkAddress(); });
  tickMilestone();
  const cv = $("plate-canvas");
  if (cv) {
    cv.addEventListener("pointermove", platePointer);
    cv.addEventListener("pointerdown", platePointer);
    cv.addEventListener("pointerleave", () => {
      plateHover = -1;
      const hov = $("fig-hover");
      if (hov) hov.textContent = "";
      if (REDUCED) plateLoop(performance.now());
    });
  }
  tickPhases();
  setInterval(tickPhases, 60000);
  document.querySelectorAll(".thumb").forEach((btn) =>
    btn.addEventListener("click", () => showSpecimen(btn.dataset.id, btn)));
  // Scroll reveals
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }), { threshold: 0.1 });
  document.querySelectorAll(".rv, section.block, .platefig, .board, .gauge, .ladder .rung, .phases, .specimen").forEach((el) => {
    el.classList.add("rv");
    io.observe(el);
  });
});
