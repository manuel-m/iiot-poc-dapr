const log = require("../logger").child({ component: "websocket" });

function setupWebSocket(wss) {
  function broadcast(event, data) {
    const payload = JSON.stringify({ event, data });
    let errors = 0;
    wss.clients.forEach((client) => {
      if (client.readyState === 1) {
        // WebSocket.OPEN
        try {
          client.send(payload);
        } catch (err) {
          errors++;
          log.error({ err }, "WebSocket broadcast error");
        }
      }
    });
  }

  // Connection management
  wss.on("connection", (ws) => {
    log.info({ clientCount: wss.clients.size }, "WebSocket client connected");

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw);
        if (msg.type === "ping") {
          ws.send(JSON.stringify({ event: "pong" }));
        }
      } catch {}
    });

    ws.on("close", () => {
      log.info({ clientCount: wss.clients.size }, "WebSocket client disconnected");
    });
  });

  // Return broadcast function for use in Dapr subscription routes
  return { broadcast };
}

module.exports = { setupWebSocket };
