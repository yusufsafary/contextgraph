/* Contextgraph Conversation Layer pilot.
   XMTP browser SDK pinned 6.1.0, production network, EOA signer via
   personal_sign. Rooms gate on live BNB Chain balanceOf reads:
   Binance Agent ID, Nodes v1/v2/v3, Surveyors (OpenSea drop).
   Messages travel off-chain, encrypted end to end, no gas.
   Binance Agentic Wallet cannot personal_sign; agent companion
   identity binding via EIP-712 ships in a later phase. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var statusEl = $("chat-status"), dotEl = $("chat-dot");
  var connectBtn = $("connect-btn"), meEl = $("me-addr");
  var convoEl = $("convo-list"), msgsEl = $("msgs");
  var peerInput = $("peer-input"), newBtn = $("new-chat-btn");
  var sendInput = $("send-input"), sendBtn = $("send-btn");
  var peerLabel = $("peer-label"), roomGrid = $("room-grid"), roomNote = $("room-note");

  var RPCS = [
    "https://bsc-dataseed.bnbchain.org",
    "https://bsc-dataseed1.defibit.io",
    "https://bsc-dataseed1.ninicoin.io",
    "https://bsc.publicnode.com"
  ];
  var CONTRACTS = {
    agentId: "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F",
    nodesV1: "0x08b1323a74530BEDd2188b458eBcC856315d8E0f",
    nodesV2: "0x189DB6602B8D41a0d14CcCc9e999DC3aF895c3f2",
    nodesV3: "0xE71dc7Bb9cB95fa6Ee92c09a9D79a7C26b78eeAF",
    surveyors: "0x81DB6E2De4c405D3FC13D318891c9ee9015147Bc",
    cpass: "0x8BDfAf227D04a7f531c670D39728F9D2adf56aab"
  };
  var ROOMS = [
    { id: "agent", name: "Agent ID room", meta: "Binance Agent ID holders. Agent identity opens conversation.", keys: ["agentId"] },
    { id: "graph", name: "Daily Graph room", meta: "Node holders across v1, v2, v3 lanes. One Graph, one shared drawing, one conversation.", keys: ["nodesV1", "nodesV2", "nodesV3"] },
    { id: "surveyors", name: "Surveyors room", meta: "Surveyors minted on OpenSea, BNB Chain. Living graph faces gather here.", keys: ["surveyors"] },
    { id: "pass", name: "Pass room", meta: "CPASS holders. Pass access, Pass conversation.", keys: ["cpass"] }
  ];

  var sdk = null, client = null, myAddress = null, active = null, poller = null;
  var balances = null;

  function setStatus(text, mode) {
    if (statusEl) statusEl.textContent = text;
    if (dotEl) dotEl.className = "dot" + (mode ? " " + mode : "");
  }
  function short(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : ""; }
  function hexToBytes(hex) {
    var h = hex.replace(/^0x/, ""), out = new Uint8Array(h.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
    return out;
  }
  function padAddr(a) { return "000000000000000000000000" + a.slice(2).toLowerCase(); }

  function rpcCall(to, data) {
    var tries = RPCS.map(function (url) {
      return fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: to, data: data }, "latest"] })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j || j.error || !j.result) throw new Error("rpc");
        return j.result;
      });
    });
    return Promise.any(tries);
  }
  function balanceOf(contract, wallet) {
    return rpcCall(contract, "0x70a08231" + padAddr(wallet))
      .then(function (hex) { return Number(BigInt(hex)); })
      .catch(function () { return 0; });
  }
  function readBalances(wallet) {
    balances = {};
    var jobs = Object.keys(CONTRACTS).map(function (k) {
      return balanceOf(CONTRACTS[k], wallet).then(function (n) { balances[k] = n; });
    });
    return Promise.all(jobs).then(renderRooms);
  }
  function roomOpen(room) {
    if (!balances) return false;
    return room.keys.some(function (k) { return balances[k] > 0; });
  }
  function roomBalance(room) {
    if (!balances) return 0;
    return room.keys.reduce(function (s, k) { return s + (balances[k] || 0); }, 0);
  }
  function renderRooms() {
    if (!roomGrid) return;
    roomGrid.innerHTML = "";
    ROOMS.forEach(function (room) {
      var open = roomOpen(room);
      var d = document.createElement("button");
      d.type = "button";
      d.className = "room";
      d.innerHTML = '<span class="rname"></span><span class="rmeta"></span><span class="pill"></span>';
      d.querySelector(".rname").textContent = room.name;
      d.querySelector(".rmeta").textContent = room.meta +
        (balances ? " Balance in connected wallet: " + roomBalance(room) + "." : "");
      var pill = d.querySelector(".pill");
      pill.textContent = !balances ? "CONNECT TO READ" : open ? "OPEN · HOLDER VERIFIED" : "NO TOKEN HELD";
      if (open) pill.className = "pill live";
      d.addEventListener("click", function () { openRoom(room); });
      roomGrid.appendChild(d);
    });
    if (roomNote) {
      roomNote.textContent = balances
        ? "Gates read live from BNB Chain for " + short(myAddress) + ". Selling a token closes room access on next read. Group rooms open in pilot phase two; direct messages work today between activated wallets."
        : "Connect a wallet. Room gates read Agent ID, Nodes, Surveyors, and CPASS balances live from BNB Chain.";
    }
  }
  function openRoom(room) {
    if (!balances) { setStatus("Connect a wallet first. Room gates need a live holdings read.", "bad"); return; }
    if (!roomOpen(room)) {
      setStatus(room.name + " stays closed: no qualifying token in " + short(myAddress) + ". Mint Nodes daily, or mint Surveyors on OpenSea, then reconnect.", "bad");
      return;
    }
    setStatus(room.name + " gate reads open, holder verified on BNB Chain. Pilot phase one carries direct messages; group room conversation opens in phase two. Message a fellow holder by address below.", "ok");
    if (peerInput) peerInput.focus();
  }
  renderRooms();

  setStatus("Loading XMTP module…");
  import("https://esm.sh/@xmtp/browser-sdk@6.1.0").then(function (mod) {
    sdk = mod;
    setStatus("XMTP module loaded. Connect a wallet to activate an encrypted identity. One signature, no gas.", "ok");
    if (connectBtn) connectBtn.disabled = false;
  }).catch(function (err) {
    setStatus("Chat module unavailable in this browser session (" + (err && err.message ? err.message : "load failed") + "). Room gates still read holdings after wallet connect in a wallet browser.", "bad");
    if (connectBtn) connectBtn.disabled = false;
  });

  function ensureClient() {
    if (client) return Promise.resolve(client);
    if (!window.ethereum) return Promise.reject(new Error("No wallet found. Open this page in a wallet browser or install a wallet extension."));
    return window.ethereum.request({ method: "eth_requestAccounts" }).then(function (accounts) {
      myAddress = accounts[0].toLowerCase();
      return readBalances(myAddress).then(function () {
        if (!sdk) throw new Error("XMTP module not loaded yet. Holdings read complete; reload in a wallet browser for messaging.");
        var provider = window.ethereum;
        var signer = {
          type: "EOA",
          getIdentifier: function () {
            return { identifier: myAddress, identifierKind: sdk.IdentifierKind.Ethereum };
          },
          signMessage: function (message) {
            return provider.request({ method: "personal_sign", params: [message, myAddress] })
              .then(function (sig) { return hexToBytes(sig); });
          }
        };
        setStatus("Sign in a wallet to activate an XMTP identity…");
        return sdk.Client.create(signer, { env: "production", appVersion: "contextgraph/1.0" });
      }).then(function (c) {
        client = c;
        if (meEl) meEl.textContent = "Identity: " + myAddress + " · inbox " + String(c.inboxId).slice(0, 10) + "…";
        setStatus("XMTP identity active for " + short(myAddress) + ". Rooms read from live BNB Chain holdings.", "ok");
        return client;
      });
    });
  }

  function convoLabel(conv) {
    if (conv.name) return conv.name;
    return "Conversation " + String(conv.id).slice(0, 8) + "…";
  }
  function renderConvos() {
    if (!client) return;
    client.conversations.sync().then(function () { return client.conversations.list(); })
      .then(function (list) {
        convoEl.innerHTML = "";
        if (!list.length) {
          convoEl.innerHTML = '<p class="empty-note">No conversations yet. Start one by wallet address.</p>';
          return;
        }
        list.forEach(function (conv) {
          var b = document.createElement("button");
          b.type = "button";
          b.textContent = convoLabel(conv);
          if (active && conv.id === active.id) b.className = "on";
          b.addEventListener("click", function () { openConvo(conv); });
          convoEl.appendChild(b);
        });
      }).catch(function (e) { setStatus("Sync failed: " + e.message, "bad"); });
  }
  function renderMsgs() {
    if (!active) return;
    active.messages().then(function (msgs) {
      msgsEl.innerHTML = "";
      msgs.forEach(function (m) {
        if (typeof m.content !== "string") return;
        var d = document.createElement("div");
        d.className = "msg " + (m.senderInboxId === client.inboxId ? "me" : "them");
        d.textContent = m.content;
        var t = document.createElement("time");
        try { t.textContent = new Date(Number(m.sentAtNs) / 1e6).toLocaleString(); } catch (e) {}
        d.appendChild(t);
        msgsEl.appendChild(d);
      });
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }).catch(function () {});
  }
  function openConvo(conv) {
    active = conv;
    if (peerLabel) peerLabel.textContent = convoLabel(conv);
    if (sendBtn) sendBtn.disabled = false;
    if (sendInput) sendInput.disabled = false;
    renderConvos();
    conv.sync().then(renderMsgs).catch(renderMsgs);
    if (poller) clearInterval(poller);
    poller = setInterval(function () { conv.sync().then(renderMsgs).catch(function () {}); }, 7000);
  }
  function startDm(peer) {
    ensureClient().then(function (c) {
      return c.conversations.createDmWithIdentifier({
        identifier: peer.toLowerCase(), identifierKind: sdk.IdentifierKind.Ethereum
      });
    }).then(function (conv) {
      openConvo(conv);
      if (peerLabel) peerLabel.textContent = "Chat with " + short(peer);
    }).catch(function (e) {
      setStatus("Could not open chat: " + e.message + " A recipient may need one XMTP activation first.", "bad");
    });
  }
  if (connectBtn) connectBtn.addEventListener("click", function () {
    connectBtn.disabled = true;
    ensureClient().then(function () {
      connectBtn.textContent = "Wallet connected";
      renderConvos();
      var peer = new URLSearchParams(location.search).get("peer");
      if (peer && /^0x[0-9a-fA-F]{40}$/.test(peer)) startDm(peer);
    }).catch(function (e) {
      setStatus(e.message, "bad");
      connectBtn.disabled = false;
    });
  });
  if (newBtn) newBtn.addEventListener("click", function () {
    var v = (peerInput.value || "").trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(v)) { setStatus("Paste a full 0x wallet address first.", "bad"); return; }
    startDm(v);
  });
  function send() {
    if (!active || !sendInput.value.trim()) return;
    var text = sendInput.value.trim();
    sendInput.value = "";
    active.send(text).then(renderMsgs).catch(function (e) { setStatus("Send failed: " + e.message, "bad"); });
  }
  if (sendBtn) sendBtn.addEventListener("click", send);
  if (sendInput) sendInput.addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
})();
