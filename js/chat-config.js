/* Contextgraph chat runtime config.
   backendUrl null = hosted XMTP pilot for direct messages.
   Set backendUrl to own XMTP backend origin and chat switches to
   SDK 8 group rooms on that backend. Worker verifies holdings,
   queues joins for admin bot, stores BAW companion bindings. */
window.CG_CHAT_CONFIG = {
  workerUrl: "https://contextgraph-chat.houseartbase.workers.dev",
  backendUrl: null
};
