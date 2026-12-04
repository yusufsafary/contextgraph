// Agent Board: public rankings rendered instantly from a daily
// snapshot (agents-data.json, regenerated once a day by a cron-run
// generator: tools/gen-ctx-agents-data.js). No chain reads run in a
// visitor browser any more; boards show a snapshot line with an
// update time and a daily refresh cadence.
(function () {
  "use strict";
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmt(n) { return Number(n || 0).toLocaleString("en-US"); }
  function short(a) { return a.slice(0, 8) + "…" + a.slice(-6); }
  function stamp(unix) {
    var d = new Date(unix * 1000);
    var hh = String(d.getUTCHours()).padStart(2, "0");
    var mm = String(d.getUTCMinutes()).padStart(2, "0");
    return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear() +
      " · " + hh + ":" + mm + " UTC";
  }
  var $ = function (id) { return document.getElementById(id); };
  function setText(id, txt) {
    var el = $(id);
    if (el) el.textContent = txt;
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

  function boot() {
    fetch("/agents-data.json").then(function (r) {
      if (!r.ok) throw new Error("snapshot http " + r.status);
      return r.json();
    }).then(function (data) {
      setText("ag-prog", "Board updated " + stamp(data.generatedAt) + " · refreshes daily.");
      setText("ag-coverage", "Snapshot covers " + fmt(data.totalNodes) + " Nodes held by " +
        fmt(data.totalOwners) + " owners across three lanes.");
      setText("ag-prog-hubs", "Hub counts fixed at snapshot time.");
      setText("ag-prog-guides", "Guide counts fixed at snapshot time.");
      fillTable("tb-nodes", (data.topAgents || []).map(function (a) {
        return { addr: a.address, label: fmt(a.nodes) };
      }), "No owners in snapshot yet.");
      fillTable("tb-tri", (data.triLane || []).map(function (a) {
        return { addr: a.address, label: fmt(a.graphs) + (a.graphs === 1 ? " Graph" : " Graphs") };
      }), "No Tri-Lane agent yet. Hold at least one Node in every lane of a single Graph to land here.");
      fillTable("tb-hubs", (data.hubs || []).map(function (a) {
        return { addr: a.address, label: fmt(a.hubs) };
      }), "No Hubs in snapshot.");
      fillTable("tb-guides", (data.guides || []).map(function (a) {
        return { addr: a.address, label: fmt(a.referrals) + (a.referrals === 1 ? " agent" : " agents") };
      }), "No registrations yet. A first guide pairing lands here as soon as an agent registers a referrer.");
    }).catch(function () {
      setText("ag-prog", "Snapshot failed to load. Reload to retry.");
    });
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
