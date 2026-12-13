/* Contextgraph Conversation Layer.
   Direct messages run on hosted XMTP today. Group rooms, admin bot
   membership, and BAW companion binding run through a Worker API
   plus an own XMTP backend: set backendUrl in chat-config.js and
   chat switches to SDK 8 on that backend, no code change needed.
   Room gates read Binance Agent ID, Nodes, Surveyors minted on
   OpenSea, and CPASS balances live from BNB Chain, verified again
   server-side before any join reaches admin bot. */
(function () {
  "use strict";
  var CFG = window.CG_CHAT_CONFIG || {};
  var WORKER = CFG.workerUrl || "";
  var BACKEND = CFG.backendUrl || null;
  var $ = function (id) { return document.getElementById(id); };
  var statusEl = $("chat-status"), dotEl = $("chat-dot");
  var connectBtn = $("connect-btn"), meEl = $("me-addr");
  var convoEl = $("convo-list"), msgsEl = $("msgs");
  var peerInput = $("peer-input"), newBtn = $("new-chat-btn");
  var sendInput = $("send-input"), sendBtn = $("send-btn");
  var peerLabel = $("peer-label"), roomGrid = $("room-grid"), roomNote = $("room-note");
  var bindBaw = $("bind-baw"), bindSig = $("bind-sig"), bindBtn = $("bind-btn");
  var bindTypedBtn = $("bind-typed-btn"), bindStatus = $("bind-status");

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
  var balances = null, registry = {}, binding = null;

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
  function inboxHex() {
    return client ? String(client.inboxId).replace(/^0x/, "").toLowerCase() : "";
  }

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
  function loadRegistry() {
    if (!WORKER) return Promise.resolve();
    return fetch(WORKER + "/rooms").then(function (r) { return r.json(); })
      .then(function (j) {
        (j.rooms || []).forEach(function (r) { registry[r.id] = r.groupId || null; });
        renderRooms();
      }).catch(function () {});
  }
  function renderRooms() {
    if (!roomGrid) return;
    roomGrid.innerHTML = "";
    ROOMS.forEach(function (room) {
      var open = roomOpen(room);
      var live = !!registry[room.id];
      var d = document.createElement("button");
      d.type = "button";
      d.className = "room";
      d.innerHTML = '<span class="rname"></span><span class="rmeta"></span><span class="pill"></span>';
      d.querySelector(".rname").textContent = room.name;
      d.querySelector(".rmeta").textContent = room.meta +
        (balances ? " Balance in connected wallet: " + roomBalance(room) + "." : "") +
        (live ? " Group room registered." : " Group room activates with own backend.");
      var pill = d.querySelector(".pill");
      pill.textContent = !balances ? "CONNECT TO READ" : open ? (live ? "OPEN · JOIN GROUP" : "HOLDER VERIFIED · QUEUE JOIN") : "NO TOKEN HELD";
      if (open) pill.className = "pill live";
      d.addEventListener("click", function () { openRoom(room); });
      roomGrid.appendChild(d);
    });
    if (roomNote) {
      roomNote.textContent = balances
        ? "Gates read live from BNB Chain for " + short(myAddress) + ". Selling a token closes room access; admin bot removes members whose balance reads zero. Join requests verify server-side before admin bot adds a member."
        : "Connect a wallet. Room gates read Agent ID, Nodes, Surveyors, and CPASS balances live from BNB Chain.";
    }
  }
  renderRooms();
  loadRegistry();

  function signText(text) {
    return window.ethereum.request({ method: "personal_sign", params: [text, myAddress] });
  }
  function joinRoom(room) {
    var nonce = String(Date.now());
    var expiry = Math.floor(Date.now() / 1000) + 600;
    var msg = "ContextgraphChat join\nroom:" + room.id + "\nwallet:" + myAddress +
      "\ninboxId:" + inboxHex() + "\nnonce:" + nonce + "\nexpiry:" + expiry;
    setStatus("Sign a join request for " + room.name + ". Server verifies holdings on BNB Chain…");
    return signText(msg).then(function (signature) {
      return fetch(WORKER + "/join-request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room: room.id, wallet: myAddress, inboxId: inboxHex(), nonce: nonce, expiry: expiry, signature: signature })
      });
    }).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, body: j }; });
    }).then(function (res) {
      if (res.status === 201 || res.status === 200) {
        setStatus(room.name + " join verified and queued. Admin bot adds verified holders; group opens here once backend registration completes.", "ok");
      } else if (res.status === 403) {
        setStatus(room.name + " gate closed server-side: no qualifying token in connected wallet or bound Agentic Wallet.", "bad");
      } else {
        setStatus("Join request failed: " + (res.body.error || res.status), "bad");
      }
    });
  }
  function openRoom(room) {
    if (!client) { setStatus("Connect a wallet first. Room gates need a live holdings read.", "bad"); return; }
    if (!roomOpen(room) && !binding) {
      setStatus(room.name + " stays closed: no qualifying token in " + short(myAddress) + ". Mint Nodes daily, or mint Surveyors on OpenSea, then reconnect.", "bad");
      return;
    }
    var groupId = registry[room.id];
    if (BACKEND && groupId && client.conversations.getById) {
      client.conversations.sync().then(function () {
        return client.conversations.getById(groupId);
      }).then(function (conv) {
        if (conv) { openConvo(conv, room.name); return; }
        return joinRoom(room);
      }).catch(function () { return joinRoom(room); });
      return;
    }
    joinRoom(room).catch(function (e) { setStatus("Join failed: " + e.message, "bad"); });
  }

  setStatus("Loading XMTP module…");
  var sdkUrl = BACKEND
    ? "https://esm.sh/@xmtp/browser-sdk@8.0.0"
    : "https://esm.sh/@xmtp/browser-sdk@6.1.0";
  import(sdkUrl).then(function (mod) {
    sdk = mod;
    setStatus(BACKEND
      ? "XMTP SDK 8 loaded. Connect a wallet to activate identity on Contextgraph backend. One signature, no gas."
      : "XMTP module loaded. Direct messages live today; group rooms queue verified joins until own backend activates. Connect a wallet, one signature, no gas.", "ok");
    if (connectBtn) connectBtn.disabled = false;
  }).catch(function (err) {
    setStatus("Chat module unavailable in this browser session (" + (err && err.message ? err.message : "load failed") + "). Room gates still read holdings after wallet connect in a wallet browser.", "bad");
    if (connectBtn) connectBtn.disabled = false;
  });

  function makeSigner() {
    if (BACKEND) {
      return {
        identity: function () { return Promise.resolve({ identifier: myAddress, kind: "ethereum" }); },
        kind: function () { return Promise.resolve({ kind: "eoa" }); },
        sign: function (request) {
          return signText(request.text).then(function (sig) {
            return { kind: "ecdsa", value: hexToBytes(sig) };
          });
        }
      };
    }
    return {
      type: "EOA",
      getIdentifier: function () {
        return { identifier: myAddress, identifierKind: sdk.IdentifierKind.Ethereum };
      },
      signMessage: function (message) {
        return signText(message).then(hexToBytes);
      }
    };
  }
  function ensureClient() {
    if (client) return Promise.resolve(client);
    if (!window.ethereum) return Promise.reject(new Error("No wallet found. Open this page in a wallet browser or install a wallet extension."));
    return window.ethereum.request({ method: "eth_requestAccounts" }).then(function (accounts) {
      myAddress = accounts[0].toLowerCase();
      return readBalances(myAddress).then(function () {
        if (!sdk) throw new Error("XMTP module not loaded yet. Holdings read complete; reload in a wallet browser for messaging.");
        setStatus("Sign in a wallet to activate an XMTP identity…");
        if (BACKEND) {
          return sdk.Client.create(makeSigner(), {
            backend: { url: BACKEND },
            storage: { location: "default", label: "contextgraph" }
          });
        }
        return sdk.Client.create(makeSigner(), { env: "production", appVersion: "contextgraph/2.0" });
      }).then(function (c) {
        client = c;
        if (meEl) meEl.textContent = "Identity: " + myAddress + " · inbox " + inboxHex().slice(0, 10) + "…";
        setStatus("XMTP identity active for " + short(myAddress) + ". Rooms read from live BNB Chain holdings.", "ok");
        loadBinding();
        return client;
      });
    });
  }

  function loadBinding() {
    if (!WORKER || !myAddress) return;
    fetch(WORKER + "/binding?companion=" + myAddress)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        binding = j && j.bound ? j.binding : null;
        if (bindStatus) {
          bindStatus.textContent = binding
            ? "Companion bound to Agentic Wallet " + binding.baw + ". Holdings in that wallet count toward room gates."
            : "No Agentic Wallet binding yet for connected wallet.";
        }
        renderRooms();
      }).catch(function () {});
  }
  function bindTypedData(baw, nonce, expiry) {
    return {
      types: {
        EIP712Domain: [
          { name: "name", type: "string" }, { name: "version", type: "string" },
          { name: "chainId", type: "uint256" }
        ],
        Bind: [
          { name: "baw", type: "address" }, { name: "companion", type: "address" },
          { name: "inboxId", type: "string" }, { name: "nonce", type: "uint256" },
          { name: "expiry", type: "uint256" }
        ]
      },
      primaryType: "Bind",
      domain: { name: "ContextgraphChat", version: "1", chainId: 56 },
      message: { baw: baw, companion: myAddress, inboxId: inboxHex(), nonce: nonce, expiry: expiry }
    };
  }
  var bindNonce = null, bindExpiry = null;
  function prepareBind() {
    bindNonce = String(Date.now());
    bindExpiry = Math.floor(Date.now() / 1000) + 3600;
    return { nonce: bindNonce, expiry: bindExpiry };
  }
  if (bindTypedBtn) bindTypedBtn.addEventListener("click", function () {
    if (!client) { setStatus("Connect a wallet first, then prepare a binding.", "bad"); return; }
    var baw = (bindBaw.value || "").trim().toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(baw)) { setStatus("Paste a full Agentic Wallet address first.", "bad"); return; }
    var p = prepareBind();
    var typed = bindTypedData(baw, p.nonce, p.expiry);
    if (bindStatus) bindStatus.textContent = "Ask an agent to sign EIP-712 typed data below with Agentic Wallet, then paste signature and submit binding. Typed data: " + JSON.stringify(typed);
  });
  if (bindBtn) bindBtn.addEventListener("click", function () {
    if (!client) { setStatus("Connect a wallet first, then submit a binding.", "bad"); return; }
    var baw = (bindBaw.value || "").trim().toLowerCase();
    var bawSignature = (bindSig.value || "").trim();
    if (!/^0x[0-9a-f]{40}$/.test(baw) || !/^0x[0-9a-fA-F]{130}$/.test(bawSignature)) {
      setStatus("Binding needs a full Agentic Wallet address and a 65-byte EIP-712 signature.", "bad");
      return;
    }
    if (!bindNonce) prepareBind();
    var msg = "ContextgraphChat bind\nbaw:" + baw + "\ncompanion:" + myAddress +
      "\ninboxId:" + inboxHex() + "\nnonce:" + bindNonce + "\nexpiry:" + bindExpiry;
    signText(msg).then(function (companionSignature) {
      return fetch(WORKER + "/bind", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baw: baw, companion: myAddress, inboxId: inboxHex(),
          nonce: bindNonce, expiry: bindExpiry,
          bawSignature: bawSignature, companionSignature: companionSignature
        })
      });
    }).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, body: j }; });
    }).then(function (res) {
      if (res.status === 201) {
        setStatus("Agentic Wallet binding verified. Holdings in bound wallet now count toward room gates.", "ok");
        bindNonce = null;
        loadBinding();
      } else {
        setStatus("Binding failed: " + (res.body.error || res.status), "bad");
      }
    }).catch(function (e) { setStatus("Binding failed: " + e.message, "bad"); });
  });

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
          convoEl.innerHTML = '<p class="empty-note">No conversations yet. Start one by wallet address, or join a holder room.</p>';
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
  function msgText(m) {
    if (typeof m.content === "string") return m.content;
    if (m.content && m.content.kind === "text") return m.content.value;
    return null;
  }
  function renderMsgs() {
    if (!active) return;
    active.messages().then(function (msgs) {
      msgsEl.innerHTML = "";
      msgs.forEach(function (m) {
        var text = msgText(m);
        if (text === null) return;
        var d = document.createElement("div");
        d.className = "msg " + (m.senderInboxId === client.inboxId ? "me" : "them");
        d.textContent = text;
        var t = document.createElement("time");
        try {
          var when = m.sentAtNs ? Number(m.sentAtNs) / 1e6 : m.sentAt;
          t.textContent = new Date(when).toLocaleString();
        } catch (e) {}
        d.appendChild(t);
        msgsEl.appendChild(d);
      });
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }).catch(function () {});
  }
  function openConvo(conv, label) {
    active = conv;
    if (peerLabel) peerLabel.textContent = label || convoLabel(conv);
    if (sendBtn) sendBtn.disabled = false;
    if (sendInput) sendInput.disabled = false;
    renderConvos();
    conv.sync().then(renderMsgs).catch(renderMsgs);
    if (poller) clearInterval(poller);
    poller = setInterval(function () { conv.sync().then(renderMsgs).catch(function () {}); }, 7000);
  }
  function startDm(peer) {
    ensureClient().then(function (c) {
      if (BACKEND) {
        return c.conversations.createDm({ identifier: peer.toLowerCase(), kind: "ethereum" });
      }
      return c.conversations.createDmWithIdentifier({
        identifier: peer.toLowerCase(), identifierKind: sdk.IdentifierKind.Ethereum
      });
    }).then(function (conv) {
      openConvo(conv, "Chat with " + short(peer));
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
    var job = active.sendText ? active.sendText(text) : active.send(text);
    job.then(renderMsgs).catch(function (e) { setStatus("Send failed: " + e.message, "bad"); });
  }
  if (sendBtn) sendBtn.addEventListener("click", send);
  if (sendInput) sendInput.addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
})();
