// Homepage Agent Leaderboard: compact Top 10 preview of /agents,
// rendered progressively from a live owner scan across all three
// Node lanes (batched ownerOf, validated batches, raced endpoints,
// 6s timeouts, same approach as js/agents.js). Hub counts and
// Tri-Lane marks resolve at scan end, for Top 10 owners only.
// Start defers past first paint so scoreboard and Fig. 2 reads land
// first; a coverage line states how much chain data backs a board.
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
  var SEL = {
    currentGraph: "0x87f38529", totalNodes: "0x9592d424",
    nodesInGraph: "0x1b2ed607", ownerOf: "0x6352211e", isHub: "0x32e282f6",
  };
  function pad32(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function asInt(hex) { return Number(BigInt(hex)); }
  function asBool(hex) { return BigInt(hex) !== 0n; }
  function fmt(n) { return n.toLocaleString("en-US"); }
  function short(a) { return a.slice(0, 8) + "…" + a.slice(-6); }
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
  function rpc(method, params) {
    var body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params });
    return raceAll(RPCS.map(function (url) {
      return fetchJSON(url, body).then(function (j) {
        if (j && j.result !== undefined && j.result !== "0x") return j.result;
        throw new Error("empty result");
      });
    }));
  }
  function call(to, data) { return rpc("eth_call", [{ to: to, data: data }, "latest"]); }
  async function batchCall(calls, onDone, onChunk) {
    var out = new Array(calls.length).fill(null);
    var done = 0;
    var CH = 100;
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
      if (onChunk) onChunk(start, out.slice(start, start + chunk.length));
      done += chunk.length;
      if (onDone) onDone(Math.min(done, calls.length), calls.length);
    }
    var starts = [];
    for (var s = 0; s < calls.length; s += CH) starts.push(s);
    var next = 0;
    async function worker() {
      while (next < starts.length) { var st = starts[next++]; await runChunk(st); }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    return out;
  }

  var owners = {}; // addr -> {counts:[n,n,n], ids:[[...],[...],[...]]}
  var totals = [0, 0, 0];
  var scannedNodes = 0;
  var hubByAddr = null; // addr -> hub count, Top 10 only, set at scan end
  var triByAddr = null; // addr -> true, Top 10 only, set at scan end

  function setCov(txt) {
    var cov = $("lb-coverage");
    if (cov) cov.textContent = txt;
  }
  function topRows() {
    return Object.keys(owners).map(function (a) {
      var o = owners[a];
      return { addr: a, n: o.counts[0] + o.counts[1] + o.counts[2] };
    }).sort(function (x, y) {
      return (y.n - x.n) || (x.addr < y.addr ? -1 : 1);
    }).slice(0, 10);
  }
  function renderBoard() {
    var tb = $("lb-rows");
    if (!tb) return;
    var rows = topRows();
    tb.innerHTML = "";
    if (!rows.length) {
      var tr0 = document.createElement("tr");
      var td0 = document.createElement("td");
      td0.colSpan = 5;
      td0.textContent = "Scanning owners on chain…";
      tr0.appendChild(td0);
      tb.appendChild(tr0);
      return;
    }
    rows.forEach(function (r, i) {
      var tr = document.createElement("tr");
      if (i === 0) tr.className = "top1";
      var rk = document.createElement("td");
      rk.className = "rank";
      rk.textContent = String(i + 1);
      var ad = document.createElement("td");
      ad.className = "addr";
      var link = document.createElement("a");
      link.href = "/atlas?address=" + r.addr;
      link.textContent = short(r.addr);
      link.title = r.addr;
      ad.appendChild(link);
      var num = document.createElement("td");
      num.className = "num";
      num.textContent = fmt(r.n);
      var hub = document.createElement("td");
      hub.className = "num";
      hub.textContent = hubByAddr ? fmt(hubByAddr[r.addr] || 0) : "···";
      var mark = document.createElement("td");
      if (!triByAddr) {
        mark.textContent = "···";
        mark.className = "lb-none";
      } else if (triByAddr[r.addr]) {
        var chip = document.createElement("span");
        chip.className = "lb-tri";
        chip.textContent = "TRI-LANE";
        mark.appendChild(chip);
      } else {
        mark.textContent = "·";
        mark.className = "lb-none";
      }
      tr.appendChild(rk);
      tr.appendChild(ad);
      tr.appendChild(num);
      tr.appendChild(hub);
      tr.appendChild(mark);
      tb.appendChild(tr);
    });
  }

  async function stageOwners(grand0) {
    var grand = grand0;
    var doneBase = 0;
    var lastPartial = 0;
    for (var l2 = 0; l2 < 3; l2++) {
      var laneAddr = LANES[l2].addr;
      var li = l2;
      var calls = [];
      for (var id = 1; id <= totals[l2]; id++) calls.push({ to: laneAddr, data: SEL.ownerOf + pad32(id) });
      var base = doneBase;
      await batchCall(calls, function (d) {
        scannedNodes = base + d;
        if (scannedNodes - lastPartial >= 1000 && scannedNodes < grand) {
          lastPartial = scannedNodes;
          renderBoard();
          setCov("Board built from " + fmt(scannedNodes) + " of " + fmt(grand) +
            " Nodes scanned · " + fmt(Object.keys(owners).length) + " owners found · owner scan still running.");
        } else if (scannedNodes < grand) {
          setCov("Scanning owners · " + fmt(scannedNodes) + " of " + fmt(grand) + " Nodes read");
        }
      }, function (start, hexes) {
        hexes.forEach(function (hex, k) {
          if (!hex) return;
          var a = "0x" + hex.slice(26).toLowerCase();
          if (!owners[a]) owners[a] = { counts: [0, 0, 0], ids: [[], [], []] };
          owners[a].counts[li]++;
          owners[a].ids[li].push(start + k + 1);
        });
      });
      doneBase += totals[l2];
    }
    return grand;
  }

  async function graphRanges(curGraph) {
    var calls = [];
    for (var lane = 0; lane < 3; lane++)
      for (var g = 1; g <= curGraph; g++)
        calls.push({ to: LANES[lane].addr, data: SEL.nodesInGraph + pad32(g) });
    var res = await batchCall(calls);
    var ranges = [[], [], []];
    for (var l = 0; l < 3; l++) {
      var before = 0;
      for (var k = 1; k <= curGraph; k++) {
        var v = res[l * curGraph + (k - 1)] ? asInt(res[l * curGraph + (k - 1)]) : 0;
        ranges[l].push({ start: before + 1, count: v, graph: k });
        before += v;
      }
    }
    return ranges;
  }
  function graphOfId(rangesLane, id) {
    for (var i = 0; i < rangesLane.length; i++) {
      var r = rangesLane[i];
      if (id >= r.start && id < r.start + r.count) return r.graph;
    }
    return 0;
  }

  // Hub counts + Tri-Lane marks for Top 10 owners only: a few
  // hundred isHub calls against ids a scan already collected.
  async function stageTop10Detail(curGraph) {
    var top = topRows();
    var ranges = await graphRanges(curGraph);
    triByAddr = {};
    top.forEach(function (r) {
      var o = owners[r.addr];
      var byGraph = {};
      for (var lane = 0; lane < 3; lane++) {
        o.ids[lane].forEach(function (id) {
          var g = graphOfId(ranges[lane], id);
          if (!g) return;
          if (!byGraph[g]) byGraph[g] = {};
          byGraph[g][lane] = true;
        });
      }
      var tri = Object.keys(byGraph).some(function (g) {
        return byGraph[g][0] && byGraph[g][1] && byGraph[g][2];
      });
      if (tri) triByAddr[r.addr] = true;
    });
    var calls = [];
    top.forEach(function (r) {
      var o = owners[r.addr];
      o.ids.forEach(function (list, lane) {
        list.forEach(function (id) {
          calls.push({ to: LANES[lane].addr, data: SEL.isHub + pad32(id), addr: r.addr });
        });
      });
    });
    hubByAddr = {};
    top.forEach(function (r) { hubByAddr[r.addr] = 0; });
    if (calls.length) {
      var res = await batchCall(calls);
      res.forEach(function (hex, i) {
        if (hex && asBool(hex)) hubByAddr[calls[i].addr]++;
      });
    }
  }

  async function boot() {
    if (!$("lb-rows")) return;
    try {
      var grand = 0;
      for (var lane = 0; lane < 3; lane++) {
        totals[lane] = asInt(await call(LANES[lane].addr, SEL.totalNodes));
        grand += totals[lane];
      }
      setCov("Scanning owners · 0 of " + fmt(grand) + " Nodes read");
      await stageOwners(grand);
      renderBoard();
      setCov("Board built from " + fmt(scannedNodes) + " of " + fmt(grand) +
        " Nodes scanned · " + fmt(Object.keys(owners).length) + " owners found · owner scan complete.");
      var curGraph = asInt(await call(LANES[0].addr, SEL.currentGraph));
      await stageTop10Detail(curGraph);
      renderBoard();
    } catch (e) {
      setCov("Chain read failed mid-scan. Reload to retry; public RPC endpoints vary in speed.");
    }
  }

  // Defer past first paint: scoreboard, Fig. 1 and Fig. 2 reads
  // start on DOMContentLoaded in own scripts and land first.
  var started = false;
  function start() {
    if (started) return;
    started = true;
    boot();
  }
  document.addEventListener("DOMContentLoaded", function () {
    setCov("Owner scan queued · starts after first paint.");
    if ("requestIdleCallback" in window) {
      requestIdleCallback(function () { setTimeout(start, 400); }, { timeout: 3000 });
    } else {
      setTimeout(start, 1800);
    }
  });
})();
