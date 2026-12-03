// My Atlas: read-only per-address survey. Scans ownership across
// all three Node lanes (batched ownerOf, validated batches, raced
// RPC endpoints with 6s timeouts, same pattern as board.js/fx.js),
// maps each owned Node to its Graph, and checks Claim Burn for
// value claimable right now. Nothing is signed, ever.
(function () {
  "use strict";
  var CFG = (typeof CONFIG !== "undefined" && CONFIG) || {
    rpcs: [
      "https://bsc-dataseed.bnbchain.org",
      "https://bsc-dataseed1.defibit.io",
      "https://bsc-dataseed1.ninicoin.io",
      "https://bsc.publicnode.com",
    ],
  };
  var RPCS = CFG.rpcs;
  var LANES = [
    { name: "Nodes v1", addr: "0x08b1323a74530BEDd2188b458eBcC856315d8E0f" },
    { name: "Nodes v2", addr: "0x189DB6602B8D41a0d14CcCc9e999DC3aF895c3f2" },
    { name: "Nodes v3", addr: "0xE71dc7Bb9cB95fa6Ee92c09a9D79a7C26b78eeAF" },
  ];
  var CLAIM = "0x51A0d0617e76548906040c1Df7466934083980D8";
  var REF = "0xeFCe6798C0C3A80C2E7bE02540D7DDE5C8eb90E6";
  var GENESIS = 1794819600;
  var SEL = {
    currentGraph: "0x87f38529", totalNodes: "0x9592d424",
    balanceOf: "0x70a08231", ownerOf: "0x6352211e",
    graphOf: "0x69e96bb2", isHub: "0x32e282f6",
    claimable: "0x2640fc3e", claimAmount: "0xed8e3506",
    feeFor: "0xbf1313e1", isClaimed: "0xf364c90c",
    referrerOf: "0xd21cacdf", referralCount: "0xdb74559b",
  };
  function pad32(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function padAddr(a) { return "000000000000000000000000" + a.slice(2).toLowerCase(); }
  function asInt(hex) { return Number(BigInt(hex)); }
  function asBool(hex) { return BigInt(hex) !== 0n; }
  function fmt(n) { return n.toLocaleString("en-US"); }
  function ctxOf(wei) { return fmt(Math.floor(Number(BigInt(wei) / (10n ** 18n)))); }
  function bnbOf(wei) { return (Number(BigInt(wei)) / 1e18).toFixed(6); }
  var $ = function (id) { return document.getElementById(id); };

  function fetchJSON(url, body) {
    return new Promise(function (resolve, reject) {
      var ctl = ("AbortController" in window) ? new AbortController() : null;
      var to = setTimeout(function () { if (ctl) ctl.abort(); reject(new Error("rpc timeout")); }, 6000);
      fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: body, signal: ctl ? ctl.signal : undefined,
      }).then(function (r) { return r.json(); }).then(function (j) {
        clearTimeout(to); resolve(j);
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
    return raceAll(RPCS.map(function (url) {
      return fetchJSON(url, body).then(function (j) {
        if (j && j.result && j.result !== "0x") return j.result;
        throw new Error("empty result");
      });
    }));
  }
  // Batched eth_call in chunks of 25. Each chunk races two endpoints;
  // a batch reply is accepted only when its length matches and every
  // requested id is present. Missing items retry as raced singles.
  async function batchCall(calls, onDone) {
    var out = new Array(calls.length).fill(null);
    var done = 0;
    var CH = 25;
    async function runChunk(start) {
      var chunk = calls.slice(start, start + CH);
      var body = JSON.stringify(chunk.map(function (c, i) {
        return { jsonrpc: "2.0", id: i + 1, method: "eth_call", params: [{ to: c.to, data: c.data }, "latest"] };
      }));
      var got = null;
      try {
        got = await raceAll([RPCS[0], RPCS[3]].map(function (url) {
          return fetchJSON(url, body).then(function (j) {
            if (!Array.isArray(j) || j.length !== chunk.length) throw new Error("bad batch");
            var res = new Array(chunk.length).fill(null);
            for (var k = 0; k < j.length; k++) {
              var item = j[k];
              if (item && typeof item.id === "number" && item.id >= 1 && item.id <= chunk.length &&
                  typeof item.result === "string" && item.result !== "0x") res[item.id - 1] = item.result;
            }
            if (res.some(function (v) { return v === null; })) throw new Error("dropped items");
            return res;
          });
        }));
      } catch (e) { got = null; }
      for (var i = 0; i < chunk.length; i++) {
        if (got && got[i]) { out[start + i] = got[i]; continue; }
        try { out[start + i] = await call(chunk[i].to, chunk[i].data); }
        catch (e) { out[start + i] = null; }
      }
      done += chunk.length;
      if (onDone) onDone(Math.min(done, calls.length), calls.length);
    }
    var starts = [];
    for (var s = 0; s < calls.length; s += CH) starts.push(s);
    var next = 0;
    async function worker() {
      while (next < starts.length) { var st = starts[next++]; await runChunk(st); }
    }
    await Promise.all([worker(), worker(), worker()]);
    return out;
  }

  /* ---------- owner scan, cached in memory per lane ---------- */
  var ownerCache = [null, null, null]; // {total, owners:[loweraddr|null]}
  async function scanLaneOwners(laneIdx, prog) {
    if (ownerCache[laneIdx]) return ownerCache[laneIdx];
    var lane = LANES[laneIdx];
    var total = asInt(await call(lane.addr, SEL.totalNodes));
    var calls = [];
    for (var id = 1; id <= total; id++) calls.push({ to: lane.addr, data: SEL.ownerOf + pad32(id) });
    var res = await batchCall(calls, function (d, t) {
      prog("Scanning " + lane.name + " owners · " + fmt(d) + " of " + fmt(t) + " read", d / t);
    });
    var owners = res.map(function (hex) {
      return hex ? "0x" + hex.slice(26).toLowerCase() : null;
    });
    ownerCache[laneIdx] = { total: total, owners: owners };
    return ownerCache[laneIdx];
  }

  function setProg(txt, frac) {
    var p = $("at-prog");
    if (!p) return;
    p.innerHTML = "";
    var span = document.createElement("span");
    span.textContent = txt;
    p.appendChild(span);
    if (typeof frac === "number") {
      var bar = document.createElement("span");
      bar.className = "bar";
      var fill = document.createElement("i");
      fill.style.width = Math.round(frac * 100) + "%";
      bar.appendChild(fill);
      p.appendChild(bar);
    }
  }

  function statusFor(node, curGraph) {
    if (node.claimed) return { txt: "claimed", cls: "" };
    if (node.ok) return { txt: "claimable now · " + ctxOf(node.amount) + " CTX · fee " + bnbOf(node.fee) + " BNB", cls: "ok" };
    var sealTs = GENESIS + node.graph * 86400;
    var now = Math.floor(Date.now() / 1000);
    if (node.graph >= curGraph || now < sealTs) return { txt: "Graph still running · seals 09:00 UTC", cls: "" };
    if (now < sealTs + 3 * 3600) return { txt: "window opens 12:00 UTC on seal day", cls: "" };
    if (now < sealTs + 8 * 3600) return { txt: "not claimable", cls: "" };
    return { txt: "window closed · unclaimed value burned", cls: "burnt" };
  }

  var running = false;
  async function lookup() {
    if (running) return;
    var out = $("at-result");
    var addr = ($("at-input").value || "").trim().toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(addr)) {
      out.innerHTML = "";
      var bad = document.createElement("p");
      bad.className = "prog";
      bad.textContent = "Address fails validation. Paste a full 0x address (42 characters) and retry.";
      out.appendChild(bad);
      return;
    }
    running = true;
    var btn = $("at-go");
    btn.disabled = true;
    out.innerHTML = "";
    setProg("Reading balances on three lanes…");
    try {
      var balCalls = LANES.map(function (l) { return { to: l.addr, data: SEL.balanceOf + padAddr(addr) }; });
      var bals = (await batchCall(balCalls)).map(function (h) { return h ? asInt(h) : 0; });
      var curGraph = asInt(await call(LANES[0].addr, SEL.currentGraph));
      // Guide record reads in parallel with any scan.
      var guideP = Promise.all([
        call(REF, SEL.referrerOf + padAddr(addr)).catch(function () { return null; }),
        call(REF, SEL.referralCount + padAddr(addr)).catch(function () { return null; }),
      ]);
      var totalHeld = bals.reduce(function (a, b) { return a + b; }, 0);
      var perLane = [[], [], []];
      if (totalHeld > 0) {
        for (var lane = 0; lane < 3; lane++) {
          if (!bals[lane]) continue;
          var scan = await scanLaneOwners(lane, setProg);
          scan.owners.forEach(function (owner, i) {
            if (owner === addr) perLane[lane].push({ lane: lane, id: i + 1 });
          });
        }
        var owned = perLane[0].concat(perLane[1], perLane[2]);
        setProg("Checking " + fmt(owned.length) + " Nodes on Claim Burn…");
        var detail = [];
        owned.forEach(function (o) {
          detail.push({ to: LANES[o.lane].addr, data: SEL.graphOf + pad32(o.id) });
          detail.push({ to: LANES[o.lane].addr, data: SEL.isHub + pad32(o.id) });
          detail.push({ to: CLAIM, data: SEL.claimable + pad32(o.lane) + pad32(o.id) });
          detail.push({ to: CLAIM, data: SEL.claimAmount + pad32(o.lane) + pad32(o.id) });
          detail.push({ to: CLAIM, data: SEL.feeFor + pad32(o.lane) + pad32(o.id) });
          detail.push({ to: CLAIM, data: SEL.isClaimed + pad32(o.lane) + pad32(o.id) });
        });
        var dres = await batchCall(detail);
        owned.forEach(function (o, i) {
          o.graph = dres[i * 6] ? asInt(dres[i * 6]) : 0;
          o.hub = dres[i * 6 + 1] ? asBool(dres[i * 6 + 1]) : false;
          o.ok = dres[i * 6 + 2] ? asBool(dres[i * 6 + 2]) : false;
          o.amount = dres[i * 6 + 3] ? BigInt(dres[i * 6 + 3]) : 0n;
          o.fee = dres[i * 6 + 4] ? BigInt(dres[i * 6 + 4]) : 0n;
          o.claimed = dres[i * 6 + 5] ? asBool(dres[i * 6 + 5]) : false;
        });
      }
      var guide = await guideP;
      render(addr, perLane, bals, guide, curGraph);
      setProg(totalHeld > 0 ? "Scan complete. Owner arrays stay cached in this tab for a faster second lookup." : "");
    } catch (e) {
      setProg("Chain read failed mid-scan. Retry in a moment; cached lanes stay cached.");
    }
    btn.disabled = false;
    running = false;
  }

  function render(addr, perLane, bals, guide, curGraph) {
    var out = $("at-result");
    out.innerHTML = "";
    var held = perLane[0].length + perLane[1].length + perLane[2].length;
    var hubs = 0, claimableSum = 0n;
    perLane.forEach(function (list) {
      list.forEach(function (o) {
        if (o.hub) hubs++;
        if (o.ok) claimableSum += o.amount;
      });
    });
    var guideCount = guide && guide[1] ? asInt(guide[1]) : 0;
    var referrer = guide && guide[0] ? "0x" + guide[0].slice(26).toLowerCase() : null;
    if (referrer === "0x0000000000000000000000000000000000000000") referrer = null;

    var grid = document.createElement("div");
    grid.className = "statgrid";
    var cells = [
      ["Nodes held", fmt(held), ""],
      ["Hubs held", fmt(hubs), ""],
      ["Claimable now", ctxOf(claimableSum) + " CTX", "hot"],
      ["Agents guided", fmt(guideCount), ""],
    ];
    cells.forEach(function (c) {
      var cell = document.createElement("div");
      cell.className = "cell";
      var lab = document.createElement("div");
      lab.className = "lab";
      lab.textContent = c[0];
      var val = document.createElement("div");
      val.className = "val" + (c[2] ? " " + c[2] : "");
      val.textContent = c[1];
      cell.appendChild(lab);
      cell.appendChild(val);
      grid.appendChild(cell);
    });
    out.appendChild(grid);

    var gline = document.createElement("p");
    gline.className = "coverage";
    gline.textContent = "Guide record · referrer recorded: " + (referrer || "none") +
      " · register a referrer once via Referrals before a first mint; see /agents for rankings.";
    out.appendChild(gline);

    if (!held) {
      var empty = document.createElement("p");
      empty.className = "prog";
      empty.textContent = "No Nodes found for this address on any lane. An address holding Nodes shows every Node here, lane by lane.";
      out.appendChild(empty);
      return;
    }
    perLane.forEach(function (list, lane) {
      if (!list.length) return;
      var h = document.createElement("h3");
      h.style.cssText = "font-family:'Archivo Black';font-size:20px;margin:26px 0 6px;text-transform:uppercase";
      h.textContent = "Lane " + lane + " · " + LANES[lane].name + " · " + list.length + (list.length === 1 ? " Node" : " Nodes");
      out.appendChild(h);
      var box = document.createElement("div");
      box.className = "nodelist";
      list.slice().sort(function (a, b) { return (a.graph - b.graph) || (a.id - b.id); }).forEach(function (o) {
        var st = statusFor(o, curGraph);
        var line = document.createElement("div");
        var main = document.createElement("span");
        main.textContent = "Graph Nº " + o.graph + " · Node #" + o.id + (o.hub ? " · Hub" : "") + " · ";
        var tag = document.createElement("span");
        tag.className = st.cls;
        tag.textContent = st.txt;
        line.appendChild(main);
        line.appendChild(tag);
        box.appendChild(line);
      });
      out.appendChild(box);
    });
    var note = document.createElement("p");
    note.className = "coverage";
    note.textContent = "Claim through an agent with claim(lane, tokenId) per Node, value equal to feeFor(lane, tokenId). Windows run 12:00 to 17:00 UTC on seal day; unclaimed value burns at close.";
    out.appendChild(note);
  }

  document.addEventListener("DOMContentLoaded", function () {
    var btn = $("at-go");
    if (btn) btn.addEventListener("click", lookup);
    var input = $("at-input");
    if (input) {
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") lookup(); });
      var q = new URLSearchParams(window.location.search).get("address");
      if (q && /^0x[0-9a-fA-F]{40}$/.test(q)) { input.value = q; lookup(); }
    }
  });
})();
