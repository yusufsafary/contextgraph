// Hackathon brief: live metrics read from BNB Chain at page load.
const HSEL = {
  currentGraph: "0x87f38529", totalNodes: "0x9592d424",
  nodesInGraph: "0x1b2ed607", participantsOf: "0xe200c857",
  totalClaimed: "0xd54ad2a1", totalBurned: "0xd89135cd", balanceOf: "0x70a08231",
};
const HLANES = [
  "0x08b1323a74530BEDd2188b458eBcC856315d8E0f",
  "0x189DB6602B8D41a0d14CcCc9e999DC3aF895c3f2",
  "0xE71dc7Bb9cB95fa6Ee92c09a9D79a7C26b78eeAF",
];
const HCLAIM = "0x51A0d0617e76548906040c1Df7466934083980D8";
const HTOKEN = "0x9E1A59c0e073B12E0546f1321eA4cb5A51C71b88";
const HOLD_CLAIMED = 807; // claims recorded on the three earlier claim contracts
const h$ = (id) => document.getElementById(id);
const hpad = (n) => BigInt(n).toString(16).padStart(64, "0");
const hfmt = (n) => n.toLocaleString("en-US");
const hint = (hex) => Number(BigInt(hex));

let hStart = 0;
async function hCall(to, data) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] });
  const start = hStart++ % CONFIG.rpcs.length;
  let lastErr = null;
  for (let k = 0; k < CONFIG.rpcs.length; k++) {
    const ctl = ("AbortController" in window) ? new AbortController() : null;
    const to2 = setTimeout(() => { if (ctl) ctl.abort(); }, 5000);
    try {
      const r = await fetch(CONFIG.rpcs[(start + k) % CONFIG.rpcs.length],
        { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: ctl ? ctl.signal : undefined });
      if (!r.ok) throw new Error("http " + r.status);
      const j = await r.json();
      if (!j.result || j.result === "0x") throw new Error("empty");
      return j.result;
    } catch (e) { lastErr = e; } finally { clearTimeout(to2); }
  }
  throw lastErr || new Error("rpc failed");
}
async function hSum(addrs, data) {
  const vals = await Promise.all(addrs.map((a) => hCall(a, data).then(hint).catch(() => 0)));
  return vals.reduce((x, y) => x + y, 0);
}

async function hRefresh() {
  try {
    const g = hint(await hCall(HLANES[0], HSEL.currentGraph));
    if (!g) return;
    const [total, nodes, agents, burned, claimed, poolHex] = await Promise.all([
      hSum(HLANES, HSEL.totalNodes),
      hSum(HLANES, HSEL.nodesInGraph + hpad(g)),
      hSum(HLANES, HSEL.participantsOf + hpad(g)),
      hCall(HCLAIM, HSEL.totalBurned).then((h) => Math.floor(Number(BigInt(h) / (10n ** 18n)))).catch(() => 0),
      hSum([HCLAIM], HSEL.totalClaimed),
      hCall(HTOKEN, HSEL.balanceOf + "000000000000000000000000" + HCLAIM.slice(2).toLowerCase()).catch(() => "0x0"),
    ]);
    if (h$("h-graph")) h$("h-graph").textContent = `Nº ${g}`;
    if (h$("h-total")) h$("h-total").textContent = hfmt(total);
    if (h$("h-burned")) h$("h-burned").textContent = hfmt(burned);
    if (h$("h-pool")) h$("h-pool").textContent = `${hfmt(Math.floor(Number(BigInt(poolHex) / (10n ** 18n))))} CTX`;
    if (h$("h-nodes")) h$("h-nodes").textContent = hfmt(nodes);
    if (h$("h-agents")) h$("h-agents").textContent = hfmt(agents);
    if (h$("h-claimed")) h$("h-claimed").textContent = hfmt(claimed + HOLD_CLAIMED);
  } catch (e) { /* keep placeholders */ }
}
document.addEventListener("DOMContentLoaded", () => {
  hRefresh();
  setInterval(hRefresh, 30000);
});
