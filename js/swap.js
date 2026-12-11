// Contextgraph Swap · $CTX / BNB on Uniswap V2 (BNB Chain, chainId 56).
// Pool status is read live from factory getPair over public RPC.
// Swap stays disabled while pair address is zero or reserves are empty.
// ABI encoding is manual, BigInt only, no external library.
(function () {
  "use strict";
  var CTX = "0x9E1A59c0e073B12E0546f1321eA4cb5A51C71b88";
  var WBNB = "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c";
  var FACTORY = "0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6";
  var ROUTER = "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24";
  var ZERO = "0x0000000000000000000000000000000000000000";
  var RPCS = [
    "https://bsc-dataseed.bnbchain.org",
    "https://bsc-dataseed1.defibit.io",
    "https://bsc-dataseed1.ninicoin.io",
    "https://bsc.publicnode.com"
  ];
  var SEL = {
    getPair: "e6a43905", getReserves: "0902f1ac", token0: "0dfe1681",
    getAmountsOut: "d06ca61f", swapETH: "7ff36ab5", swapTok: "18cbafe5",
    approve: "095ea7b3", allowance: "dd62ed3e", balanceOf: "70a08231"
  };
  var ZH = document.documentElement.lang.indexOf("zh") === 0;
  var T = ZH ? {
    reading: "正在读取链上状态…", poolSoon: "流动性池即将推出", poolLive: "流动性池已上线",
    noPair: "工厂合约返回零地址", pairFound: "已找到交易对", reservesEmpty: "储备为空",
    connect: "连接钱包", swap: "兑换", approve: "授权 $CTX", poolSoonBtn: "流动性池即将推出",
    enterAmount: "输入数量", quoting: "正在报价…", noWallet: "未检测到钱包，请安装 MetaMask 或兼容钱包。",
    wrongChain: "请切换到 BNB Chain (56)。", rejected: "钱包已拒绝请求。",
    sent: "交易已发送：", failed: "交易失败，请重试。", balance: "余额",
    minReceived: "最少收到（滑点后）", rate: "汇率", route: "路径",
    poolNote: "官方 $CTX 流动性池尚未开放，种子规模尚待决定。交易对出现且储备非空后，本页将自动启用兑换。",
    checkedAt: "读取区块", rpcFail: "RPC 读取失败，正在重试…"
  } : {
    reading: "Reading chain state…", poolSoon: "Pool soon", poolLive: "Pool live",
    noPair: "Factory returns zero address", pairFound: "Pair found", reservesEmpty: "Reserves empty",
    connect: "Connect wallet", swap: "Swap", approve: "Approve $CTX", poolSoonBtn: "Pool soon",
    enterAmount: "Enter an amount", quoting: "Quoting…", noWallet: "No wallet detected. Install MetaMask or a compatible wallet.",
    wrongChain: "Switch wallet network to BNB Chain (56).", rejected: "Request rejected in wallet.",
    sent: "Transaction sent: ", failed: "Transaction failed. Try again.", balance: "Balance",
    minReceived: "Minimum received", rate: "Rate", route: "Route",
    poolNote: "No official $CTX pool exists yet and seed size is still undecided. Swap on this page activates automatically once a pair exists with non-empty reserves.",
    checkedAt: "Read at block", rpcFail: "RPC read failed. Retrying…"
  };

  function $(id) { return document.getElementById(id); }
  var els = {};
  ["pool-chip","pool-note","read-pair","read-reserves","read-block","amt-in","amt-out",
   "sym-in","sym-out","sub-in","sub-out","img-in","img-out","bal-in","bal-out",
   "flip-btn","max-btn","swap-btn","swap-msg","meta-rate","meta-min","meta-route",
   "slip-custom"].forEach(function (id) { els[id] = $(id); });
  if (!els["swap-btn"]) return;

  var state = {
    dir: "buy",            // buy: BNB -> CTX · sell: CTX -> BNB
    pair: null, live: false, reserveCtx: 0n, reserveBnb: 0n,
    account: null, slipBps: 50, quoteOut: 0n, busy: false, block: null
  };

  /* ---------- ABI helpers (manual, BigInt) ---------- */
  function word(v) { return v.toString(16).padStart(64, "0"); }
  function addrWord(a) { return a.toLowerCase().replace("0x", "").padStart(64, "0"); }
  function pathWords(path) {
    return word(32n) + word(BigInt(path.length)) + path.map(addrWord).join("");
  }
  function parseUnits(s) {
    s = String(s).trim().replace(/,/g, "");
    if (!/^\d*(\.\d*)?$/.test(s) || s === "" || s === ".") return null;
    var p = s.split("."), frac = (p[1] || "").slice(0, 18).padEnd(18, "0");
    return BigInt(p[0] || "0") * (10n ** 18n) + BigInt(frac || "0");
  }
  function fmtUnits(v, maxFrac) {
    var s = v.toString().padStart(19, "0");
    var whole = s.slice(0, -18), frac = s.slice(-18).slice(0, maxFrac == null ? 6 : maxFrac).replace(/0+$/, "");
    whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return frac ? whole + "." + frac : whole;
  }
  function hexToBig(h) { return h && h !== "0x" ? BigInt(h) : 0n; }
  function wordAt(hex, i) { return hex.replace("0x", "").slice(i * 64, i * 64 + 64); }
  function addrAt(hex, i) { return "0x" + wordAt(hex, i).slice(24); }

  /* ---------- RPC reads with fallback ---------- */
  var rpcIdx = 0;
  function rpc(method, params) {
    var tries = 0;
    function attempt() {
      var url = RPCS[(rpcIdx + tries) % RPCS.length];
      return fetch(url, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (j.error) throw new Error(j.error.message || "rpc error");
        rpcIdx = (rpcIdx + tries) % RPCS.length;
        return j.result;
      }).catch(function (e) {
        tries++;
        if (tries >= RPCS.length) throw e;
        return attempt();
      });
    }
    return attempt();
  }
  function ethCall(to, data) { return rpc("eth_call", [{ to: to, data: "0x" + data }, "latest"]); }

  /* ---------- pool status ---------- */
  function shortAddr(a) { return a.slice(0, 6) + "…" + a.slice(-4); }
  function renderPool() {
    var chip = els["pool-chip"];
    if (state.live) {
      chip.textContent = T.poolLive;
      chip.className = "chip pool-live";
      els["pool-note"].textContent = "";
      els["read-pair"].innerHTML = '<span class="sq"></span>' +
        '<a href="https://bscscan.com/address/' + state.pair + '" target="_blank" rel="noopener">' + shortAddr(state.pair) + "</a>";
      els["read-reserves"].textContent =
        fmtUnits(state.reserveBnb, 4) + " BNB · " + fmtUnits(state.reserveCtx, 0) + " CTX";
    } else {
      chip.textContent = T.poolSoon;
      chip.className = "chip pool-soon";
      els["pool-note"].innerHTML = "<b>" + T.poolSoon + ".</b> " + T.poolNote;
      els["read-pair"].innerHTML = '<span class="sq off"></span>' +
        (state.pair && state.pair !== ZERO ? shortAddr(state.pair) + " · " + T.reservesEmpty : T.noPair);
      els["read-reserves"].textContent = "0 BNB · 0 CTX";
    }
    els["read-block"].textContent = state.block ? T.checkedAt + " " + state.block.toLocaleString("en-US") : "···";
    renderButton();
  }
  function readPool() {
    return Promise.all([
      ethCall(FACTORY, SEL.getPair + addrWord(CTX) + addrWord(WBNB)),
      rpc("eth_blockNumber", [])
    ]).then(function (res) {
      state.block = parseInt(res[1], 16);
      state.pair = addrAt(res[0], 0);
      if (!state.pair || state.pair.toLowerCase() === ZERO) {
        state.live = false; state.reserveCtx = 0n; state.reserveBnb = 0n;
        renderPool(); return;
      }
      return Promise.all([
        ethCall(state.pair, SEL.getReserves),
        ethCall(state.pair, SEL.token0)
      ]).then(function (r2) {
        var r0 = hexToBig("0x" + wordAt(r2[0], 0));
        var r1 = hexToBig("0x" + wordAt(r2[0], 1));
        var t0 = addrAt(r2[1], 0).toLowerCase();
        if (t0 === CTX.toLowerCase()) { state.reserveCtx = r0; state.reserveBnb = r1; }
        else { state.reserveCtx = r1; state.reserveBnb = r0; }
        state.live = state.reserveCtx > 0n && state.reserveBnb > 0n;
        renderPool(); quote();
      });
    }).catch(function () {
      els["read-block"].textContent = T.rpcFail;
      setTimeout(readPool, 8000);
    });
  }

  /* ---------- direction + panels ---------- */
  var TOK = {
    BNB: { sym: "BNB", sub: "BNB Chain", img: "/img/bnbchain.png?v=1" },
    CTX: { sym: "$CTX", sub: "Contextgraph", img: "/img/logo.png?v=2" }
  };
  function inTok() { return state.dir === "buy" ? TOK.BNB : TOK.CTX; }
  function outTok() { return state.dir === "buy" ? TOK.CTX : TOK.BNB; }
  function renderPanels() {
    var a = inTok(), b = outTok();
    els["sym-in"].textContent = a.sym; els["sub-in"].textContent = a.sub;
    els["img-in"].src = a.img; els["img-in"].alt = a.sym + " logo";
    els["sym-out"].textContent = b.sym; els["sub-out"].textContent = b.sub;
    els["img-out"].src = b.img; els["img-out"].alt = b.sym + " logo";
    els["meta-route"].textContent = a.sym + " → " + b.sym + " · Uniswap V2";
    els["flip-btn"].classList.toggle("flipped", state.dir === "sell");
    renderBalances();
  }
  els["flip-btn"].addEventListener("click", function () {
    state.dir = state.dir === "buy" ? "sell" : "buy";
    var keep = els["amt-out"].value;
    els["amt-in"].value = keep && keep !== "0" ? keep : "";
    els["amt-out"].value = "";
    renderPanels(); quote();
  });

  /* ---------- slippage ---------- */
  document.querySelectorAll(".slip-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".slip-btn").forEach(function (x) { x.classList.remove("on"); });
      btn.classList.add("on");
      els["slip-custom"].value = "";
      state.slipBps = parseInt(btn.getAttribute("data-bps"), 10);
      quote();
    });
  });
  els["slip-custom"].addEventListener("input", function () {
    var v = parseFloat(els["slip-custom"].value);
    if (!isNaN(v) && v >= 0 && v <= 50) {
      document.querySelectorAll(".slip-btn").forEach(function (x) { x.classList.remove("on"); });
      state.slipBps = Math.round(v * 100);
      quote();
    }
  });

  /* ---------- quote ---------- */
  var quoteTimer = null, quoteSeq = 0;
  function quote() {
    clearTimeout(quoteTimer);
    quoteTimer = setTimeout(doQuote, 250);
  }
  function doQuote() {
    var amt = parseUnits(els["amt-in"].value);
    if (!state.live || !amt || amt <= 0n) {
      state.quoteOut = 0n;
      if (!state.live) { els["amt-out"].value = ""; }
      els["meta-rate"].textContent = "···";
      els["meta-min"].textContent = "···";
      renderButton();
      return;
    }
    var seq = ++quoteSeq;
    var path = state.dir === "buy" ? [WBNB, CTX] : [CTX, WBNB];
    var data = SEL.getAmountsOut + word(amt) + word(64n) +
      word(BigInt(path.length)) + path.map(addrWord).join("");
    ethCall(ROUTER, data).then(function (res) {
      if (seq !== quoteSeq) return;
      var len = Number(hexToBig("0x" + wordAt(res, 1)));
      var out = hexToBig("0x" + wordAt(res, 1 + len));
      state.quoteOut = out;
      els["amt-out"].value = fmtUnits(out, state.dir === "buy" ? 2 : 6).replace(/,/g, "");
      var minOut = out * BigInt(10000 - state.slipBps) / 10000n;
      els["meta-min"].textContent = fmtUnits(minOut, state.dir === "buy" ? 2 : 6) + " " + outTok().sym;
      var rate = state.dir === "buy"
        ? fmtUnits(out * (10n ** 18n) / amt, 2) + " CTX / BNB"
        : fmtUnits(out * (10n ** 18n) / amt, 8) + " BNB / CTX";
      els["meta-rate"].textContent = rate;
      renderButton();
    }).catch(function () {
      if (seq !== quoteSeq) return;
      state.quoteOut = 0n;
      els["amt-out"].value = "";
      renderButton();
    });
  }
  els["amt-in"].addEventListener("input", quote);

  /* ---------- wallet ---------- */
  function msg(text, cls) {
    els["swap-msg"].textContent = text || "";
    els["swap-msg"].className = "swap-msg" + (cls ? " " + cls : "");
  }
  function renderButton() {
    var btn = els["swap-btn"];
    if (state.busy) { btn.disabled = true; return; }
    if (!state.live) { btn.disabled = true; btn.textContent = T.poolSoonBtn; return; }
    if (!state.account) { btn.disabled = false; btn.textContent = T.connect; return; }
    var amt = parseUnits(els["amt-in"].value);
    if (!amt || amt <= 0n || state.quoteOut <= 0n) {
      btn.disabled = true; btn.textContent = T.enterAmount; return;
    }
    btn.disabled = false;
    btn.textContent = T.swap + " " + inTok().sym + " → " + outTok().sym;
  }
  function renderBalances() {
    if (!state.account) {
      els["bal-in"].textContent = ""; els["bal-out"].textContent = "";
      els["max-btn"].style.display = "none";
      return;
    }
    els["max-btn"].style.display = "";
    Promise.all([
      rpc("eth_getBalance", [state.account, "latest"]),
      ethCall(CTX, SEL.balanceOf + addrWord(state.account))
    ]).then(function (res) {
      var bnb = hexToBig(res[0]), ctx = hexToBig(res[1]);
      state.balBnb = bnb; state.balCtx = ctx;
      var bin = state.dir === "buy" ? bnb : ctx;
      var bout = state.dir === "buy" ? ctx : bnb;
      els["bal-in"].textContent = T.balance + " " + fmtUnits(bin, state.dir === "buy" ? 6 : 2);
      els["bal-out"].textContent = T.balance + " " + fmtUnits(bout, state.dir === "buy" ? 2 : 6);
    }).catch(function () {});
  }
  els["max-btn"].addEventListener("click", function () {
    if (!state.account) return;
    var bal = state.dir === "buy" ? state.balBnb : state.balCtx;
    if (bal == null) return;
    var use = state.dir === "buy" ? (bal > 500000000000000n ? bal - 500000000000000n : 0n) : bal;
    els["amt-in"].value = fmtUnits(use, 18).replace(/,/g, "");
    quote();
  });
  function ensureChain() {
    return window.ethereum.request({ method: "eth_chainId" }).then(function (id) {
      if (parseInt(id, 16) === 56) return;
      return window.ethereum.request({
        method: "wallet_switchEthereumChain", params: [{ chainId: "0x38" }]
      }).catch(function (e) {
        if (e && e.code === 4902) {
          return window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [{ chainId: "0x38", chainName: "BNB Chain",
              nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
              rpcUrls: [RPCS[0]], blockExplorerUrls: ["https://bscscan.com"] }]
          });
        }
        throw e;
      });
    });
  }
  function connect() {
    if (!window.ethereum) { msg(T.noWallet, "err"); return Promise.reject(new Error("no wallet")); }
    return ensureChain().then(function () {
      return window.ethereum.request({ method: "eth_requestAccounts" });
    }).then(function (accts) {
      state.account = accts[0];
      msg(shortAddr(state.account), "ok");
      renderBalances(); renderButton();
    }).catch(function (e) {
      msg(e && e.code === 4001 ? T.rejected : T.wrongChain, "err");
      throw e;
    });
  }
  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on("accountsChanged", function (accts) {
      state.account = accts && accts[0] ? accts[0] : null;
      renderBalances(); renderButton();
    });
    window.ethereum.on("chainChanged", function () { renderButton(); });
  }

  /* ---------- swap execution ---------- */
  function sendTx(tx) {
    return window.ethereum.request({ method: "eth_sendTransaction", params: [tx] });
  }
  function doSwap() {
    var amt = parseUnits(els["amt-in"].value);
    if (!amt || amt <= 0n || state.quoteOut <= 0n) return;
    var minOut = state.quoteOut * BigInt(10000 - state.slipBps) / 10000n;
    var deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
    state.busy = true; renderButton(); msg("");
    ensureChain().then(function () {
      if (state.dir === "buy") {
        var data = SEL.swapETH + word(minOut) + word(128n) + addrWord(state.account) +
          word(deadline) + word(2n) + addrWord(WBNB) + addrWord(CTX);
        return sendTx({ from: state.account, to: ROUTER, value: "0x" + amt.toString(16), data: "0x" + data });
      }
      return ethCall(CTX, SEL.allowance + addrWord(state.account) + addrWord(ROUTER))
        .then(function (res) {
          var allowed = hexToBig(res);
          if (allowed >= amt) return null;
          els["swap-btn"].textContent = T.approve;
          var adata = SEL.approve + addrWord(ROUTER) + word(amt);
          return sendTx({ from: state.account, to: CTX, data: "0x" + adata })
            .then(function (hash) { return waitReceipt(hash); });
        }).then(function () {
          var data = SEL.swapTok + word(amt) + word(minOut) + word(160n) +
            addrWord(state.account) + word(deadline) + word(2n) + addrWord(CTX) + addrWord(WBNB);
          return sendTx({ from: state.account, to: ROUTER, data: "0x" + data });
        });
    }).then(function (hash) {
      msg(T.sent + hash, "ok");
      return waitReceipt(hash);
    }).then(function () {
      state.busy = false;
      renderBalances(); readPool(); quote();
    }).catch(function (e) {
      state.busy = false;
      msg(e && e.code === 4001 ? T.rejected : T.failed, "err");
      renderButton();
    });
  }
  function waitReceipt(hash) {
    return new Promise(function (resolve, reject) {
      var n = 0;
      (function poll() {
        rpc("eth_getTransactionReceipt", [hash]).then(function (r) {
          if (r) { r.status === "0x1" ? resolve(r) : reject(new Error("reverted")); return; }
          if (++n > 60) { resolve(null); return; }
          setTimeout(poll, 3000);
        }).catch(function () { setTimeout(poll, 3000); });
      })();
    });
  }
  els["swap-btn"].addEventListener("click", function () {
    if (!state.live || state.busy) return;
    if (!state.account) { connect(); return; }
    doSwap();
  });

  /* ---------- copy contract address ---------- */
  var copyBtn = $("copy-ctx");
  if (copyBtn) copyBtn.addEventListener("click", function () {
    var done = function () {
      var old = copyBtn.textContent;
      copyBtn.textContent = ZH ? "已复制" : "Copied";
      setTimeout(function () { copyBtn.textContent = old; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(CTX).then(done).catch(done);
    } else done();
  });

  renderPanels();
  els["pool-chip"].textContent = T.reading;
  readPool();
  setInterval(readPool, 30000);
})();
