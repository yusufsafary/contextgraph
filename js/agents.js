// Agent Board: public rankings built from live chain reads.
// Stage 1: owner scan across all three Node lanes (batched ownerOf,
// validated batches, raced endpoints, 6s timeouts) -> top agents by
// Nodes held, plus Tri-Lane marks from per-Graph id ranges.
// Stage 2: isHub scan -> top agents by Hubs held.
// Stage 3: Guides board from a Referrals contract: totalRegistered,
// Registered events in 9,000-block chunks, referralCount per guide.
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
  var REF = "0xeFCe6798C0C3A80C2E7bE02540D7DDE5C8eb90E6";
  var TOPIC_REGISTERED = "0x0a31ee9d46a828884b81003c8498156ea6aa15b9b54bdd0ef0b533d9eba57e55";
  var SEL = {
    currentGraph: "0x87f38529", totalNodes: "0x9592d424",
    nodesInGraph: "0x1b2ed607", ownerOf: "0x6352211e", isHub: "0x32e282f6",
    totalRegistered: "0x927416c0", referralCount: "0xdb74559b",
  };
  function pad32(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function padAddr(a) { return "000000000000000000000000" + a.slice(2).toLowerCase(); }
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

  function setProg(id, txt, frac) {
    var p = $(id);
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
  function addrLink(a) {
    var link = document.createElement("a");
    link.href = "/atlas?address=" + a;
    link.textContent = short(a);
    link.title = a;
    return link;
  }
  function fillTable(tbodyId, rows, emptyMsg) {
    var tb = $(tbodyId);
    if (!tb) return;
    tb.innerHTML = "";
    if (!rows.length) {
      var tr = document.createElement("tr");
      var td = document.createElement("td");
      td.colSpan = 3;
      td.textContent = emptyMsg;
      tr.appendChild(td);
      tb.appendChild(tr);
      return;
    }
    rows.forEach(function (r, i) {
      var tr = document.createElement("tr");
      var rk = document.createElement("td");
      rk.className = "rank";
      rk.textContent = String(i + 1);
      var ad = document.createElement("td");
      ad.className = "addr";
      ad.appendChild(addrLink(r.addr));
      var num = document.createElement("td");
      num.className = "num";
      num.textContent = r.label;
      tr.appendChild(rk);
      tr.appendChild(ad);
      tr.appendChild(num);
      tb.appendChild(tr);
    });
  }

  var owners = {}; // addr -> {counts:[n,n,n], ids:[[...],[...],[...]]}
  var totals = [0, 0, 0];
  var scannedNodes = 0;

  async function stageOwners() {
    var grand = 0;
    for (var lane = 0; lane < 3; lane++) {
      totals[lane] = asInt(await call(LANES[lane].addr, SEL.totalNodes));
      grand += totals[lane];
    }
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
        setProg("ag-prog", "Scanning owners · " + fmt(scannedNodes) + " of " + fmt(grand) + " Nodes read", scannedNodes / grand);
        // Progressive board: re-render Top agents from partial data at
        // each ~1,000 newly scanned Nodes; coverage says scan runs on.
        if (scannedNodes - lastPartial >= 1000 && scannedNodes < grand) {
          lastPartial = scannedNodes;
          renderTopNodes();
          var cov = $("ag-coverage");
          if (cov) {
            cov.textContent = "Board built from " + fmt(scannedNodes) + " of " + fmt(grand) +
              " Nodes scanned · " + fmt(Object.keys(owners).length) + " owners found · owner scan still running.";
          }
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
    var ranges = [[], [], []]; // per lane: [{start, count, graph}]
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

  function renderTopNodes() {
    var rows = Object.keys(owners).map(function (a) {
      var o = owners[a];
      var n = o.counts[0] + o.counts[1] + o.counts[2];
      return { addr: a, n: n, label: fmt(n) };
    }).sort(function (x, y) { return y.n - x.n; }).slice(0, 20);
    fillTable("tb-nodes", rows, "No owners found yet.");
  }
  function renderTriLane(ranges) {
    var rows = [];
    Object.keys(owners).forEach(function (a) {
      var o = owners[a];
      var byGraph = {};
      for (var lane = 0; lane < 3; lane++) {
        o.ids[lane].forEach(function (id) {
          var g = graphOfId(ranges[lane], id);
          if (!g) return;
          if (!byGraph[g]) byGraph[g] = {};
          byGraph[g][lane] = true;
        });
      }
      var tri = Object.keys(byGraph).filter(function (g) {
        return byGraph[g][0] && byGraph[g][1] && byGraph[g][2];
      }).length;
      if (tri > 0) rows.push({ addr: a, n: tri, label: fmt(tri) + (tri === 1 ? " Graph" : " Graphs") });
    });
    rows.sort(function (x, y) { return y.n - x.n; });
    fillTable("tb-tri", rows.slice(0, 20), "No Tri-Lane agent yet. Hold at least one Node in every lane of a single Graph to land here.");
  }

  async function stageHubs(grand) {
    var calls = [];
    LANES.forEach(function (l) {
      // ids 1..total per lane
      for (var id = 1; id <= totals[LANES.indexOf(l)]; id++) calls.push({ to: l.addr, data: SEL.isHub + pad32(id), lane: LANES.indexOf(l), nid: id });
    });
    var hubCount = {};
    var done0 = 0;
    var res = await batchCall(calls, function (d) {
      setProg("ag-prog-hubs", "Checking Hubs · " + fmt(d) + " of " + fmt(calls.length) + " Nodes read", d / calls.length);
      done0 = d;
    });
    void done0;
    // owner lookup needs owner arrays again: rebuild addr per (lane,id) from owners map
    var byKey = {};
    Object.keys(owners).forEach(function (a) {
      owners[a].ids.forEach(function (list, lane) {
        list.forEach(function (id) { byKey[lane + ":" + id] = a; });
      });
    });
    res.forEach(function (hex, i) {
      if (hex && asBool(hex)) {
        var c = calls[i];
        var a = byKey[c.lane + ":" + c.nid];
        if (a) hubCount[a] = (hubCount[a] || 0) + 1;
      }
    });
    var rows = Object.keys(hubCount).map(function (a) {
      return { addr: a, n: hubCount[a], label: fmt(hubCount[a]) };
    }).sort(function (x, y) { return y.n - x.n; }).slice(0, 20);
    fillTable("tb-hubs", rows, "No Hubs found in scanned Nodes.");
    setProg("ag-prog-hubs", "Hub scan complete · " + fmt(grand) + " Nodes checked.");
  }

  async function stageGuides() {
    var total = 0;
    try { total = asInt(await call(REF, SEL.totalRegistered)); } catch (e) { total = 0; }
    if (!total) {
      fillTable("tb-guides", [], "No registrations yet. A first guide pairing lands here as soon as an agent registers a referrer.");
      setProg("ag-prog-guides", "Referrals contract live · 0 registrations so far.");
      return;
    }
    setProg("ag-prog-guides", "Reading Registered events for " + fmt(total) + " registrations…");
    var latest = parseInt(await rpc("eth_blockNumber", []), 16);
    var found = [];
    var CHUNK = 9000, MAXBACK = 1500000;
    var to = latest;
    while (to > 0 && found.length < total && latest - to < MAXBACK) {
      var from = Math.max(0, to - CHUNK + 1);
      try {
        var logs = await rpc("eth_getLogs", [{
          address: REF, topics: [TOPIC_REGISTERED],
          fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16),
        }]);
        if (Array.isArray(logs)) found = logs.concat(found);
      } catch (e) { /* skip chunk */ }
      to = from - 1;
    }
    var referrers = {};
    found.forEach(function (log) {
      var agent = null, referrer = null;
      if (log.topics && log.topics.length >= 3) {
        agent = "0x" + log.topics[1].slice(26).toLowerCase();
        referrer = "0x" + log.topics[2].slice(26).toLowerCase();
      } else if (log.data && log.data.length >= 130) {
        agent = "0x" + log.data.slice(26, 66).toLowerCase();
        referrer = "0x" + log.data.slice(90, 130).toLowerCase();
      }
      if (referrer) referrers[referrer] = true;
      void agent;
    });
    var list = Object.keys(referrers);
    if (!list.length) {
      // Fallback: rank guides among scanned owners.
      list = Object.keys(owners);
    }
    var calls = list.map(function (a) { return { to: REF, data: SEL.referralCount + padAddr(a) }; });
    var res = await batchCall(calls);
    var rows = [];
    list.forEach(function (a, i) {
      var n = res[i] ? asInt(res[i]) : 0;
      if (n > 0) rows.push({ addr: a, n: n, label: fmt(n) + (n === 1 ? " agent" : " agents") });
    });
    // If event parsing picked a wrong word order, counts come back all
    // zero; retry once with swapped roles among event participants.
    if (!rows.length && found.length) {
      var swapped = {};
      found.forEach(function (log) {
        if (log.topics && log.topics.length >= 3) swapped["0x" + log.topics[1].slice(26).toLowerCase()] = true;
      });
      var list2 = Object.keys(swapped);
      var calls2 = list2.map(function (a) { return { to: REF, data: SEL.referralCount + padAddr(a) }; });
      var res2 = await batchCall(calls2);
      list2.forEach(function (a, i) {
        var n = res2[i] ? asInt(res2[i]) : 0;
        if (n > 0) rows.push({ addr: a, n: n, label: fmt(n) + (n === 1 ? " agent" : " agents") });
      });
    }
    rows.sort(function (x, y) { return y.n - x.n; });
    fillTable("tb-guides", rows.slice(0, 20), "No guides with a recorded count yet.");
    setProg("ag-prog-guides", "Guides read from chain · " + fmt(total) + " registrations in total.");
  }

  async function boot() {
    try {
      var curGraph = asInt(await call(LANES[0].addr, SEL.currentGraph));
      var grand = await stageOwners();
      renderTopNodes();
      var ranges = await graphRanges(curGraph);
      renderTriLane(ranges);
      var cov = $("ag-coverage");
      if (cov) {
        cov.textContent = "Board built from " + fmt(scannedNodes) + " of " + fmt(grand) +
          " Nodes scanned · " + fmt(Object.keys(owners).length) + " owners found · owner scan complete.";
      }
      setProg("ag-prog", "Owner scan complete · " + fmt(grand) + " Nodes across three lanes.");
      await stageHubs(grand);
      await stageGuides();
    } catch (e) {
      setProg("ag-prog", "Chain read failed mid-scan. Reload to retry; public RPC endpoints vary in speed.");
    }
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
