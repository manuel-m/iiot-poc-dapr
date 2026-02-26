function setupWebSocket(wss) {
  function broadcast(event, data) {
    const payload = JSON.stringify({ event, data });
    wss.clients.forEach((client) => {
      if (client.readyState === 1) {
        // WebSocket.OPEN
        client.send(payload);
      }
    });
  }

  // Connection management
  wss.on("connection", (ws) => {
    console.log(`WS client connected (total: ${wss.clients.size})`);

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw);
        if (msg.type === "ping") {
          ws.send(JSON.stringify({ event: "pong" }));
        }
      } catch {}
    });

    ws.on("close", () => {
      console.log(`WS client disconnected (total: ${wss.clients.size})`);
    });
  });

  // Return broadcast function for use in Dapr subscription routes
  return { broadcast };
}

module.exports = { setupWebSocket };