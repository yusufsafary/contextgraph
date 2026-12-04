// Homepage Agent Leaderboard: compact Top 10 preview of /agents,
// rendered instantly from a daily snapshot (agents-data.json,
// regenerated once a day by a cron-run generator:
// tools/gen-ctx-agents-data.js). No chain reads run in a visitor
// browser any more.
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

  function render(data) {
    var tb = $("lb-rows");
    if (!tb) return;
    var rows = (data.topAgents || []).slice(0, 10);
    tb.innerHTML = "";
    if (!rows.length) {
      var tr0 = document.createElement("tr");
      var td0 = document.createElement("td");
      td0.colSpan = 5;
      td0.textContent = "No owners in snapshot yet.";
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
      link.href = "/atlas?address=" + r.address;
      link.textContent = short(r.address);
      link.title = r.address;
      ad.appendChild(link);
      var num = document.createElement("td");
      num.className = "num";
      num.textContent = fmt(r.nodes);
      var hub = document.createElement("td");
      hub.className = "num";
      hub.textContent = fmt(r.hubs);
      var mark = document.createElement("td");
      if (r.triLane) {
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
    var cov = $("lb-coverage");
    if (cov) cov.textContent = "Board updated " + stamp(data.generatedAt) + " · refreshes daily.";
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (!$("lb-rows")) return;
    fetch("/agents-data.json").then(function (r) {
      if (!r.ok) throw new Error("snapshot http " + r.status);
      return r.json();
    }).then(render).catch(function () {
      var cov = $("lb-coverage");
      if (cov) cov.textContent = "Snapshot failed to load. Reload to retry.";
    });
  });
})();
