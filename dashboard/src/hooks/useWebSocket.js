import { useEffect, useRef, useState, useCallback } from "react";

const HEARTBEAT_INTERVAL = 5000;
const HEARTBEAT_TIMEOUT = 3000;

export function useWebSocket(url) {
  const wsRef = useRef(null);
  const heartbeatRef = useRef(null);
  const timeoutRef = useRef(null);
  const [isConnected, setIsConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState(null);

  const clearTimers = useCallback(() => {
    clearInterval(heartbeatRef.current);
    clearTimeout(timeoutRef.current);
  }, []);

  const connect = useCallback(() => {
    const ws = new WebSocket(url);

    ws.onopen = () => {
      console.log("WebSocket connected");
      setIsConnected(true);

      // Start heartbeat ping
      clearTimers();
      heartbeatRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
          timeoutRef.current = setTimeout(() => {
            console.log("WebSocket heartbeat timeout, closing...");
            setIsConnected(false);
            ws.close();
          }, HEARTBEAT_TIMEOUT);
        }
      }, HEARTBEAT_INTERVAL);
    };

    ws.onmessage = (event) => {
      // Any message from server clears the heartbeat timeout
      clearTimeout(timeoutRef.current);
      try {
        const parsed = JSON.parse(event.data);
        if (parsed.event === "pong") return;
        setLastMessage(parsed);
      } catch (err) {
        console.error("WS parse error:", err);
      }
    };

    ws.onclose = () => {
      console.log("WebSocket disconnected, reconnecting in 3s...");
      clearTimers();
      setIsConnected(false);
      setTimeout(connect, 3000);
    };

    ws.onerror = (err) => {
      console.error("WebSocket error:", err);
      ws.close();
    };

    wsRef.current = ws;
  }, [url, clearTimers]);

  useEffect(() => {
    connect();
    return () => {
      clearTimers();
      if (wsRef.current) wsRef.current.close();
    };
  }, [connect, clearTimers]);

  return { isConnected, lastMessage };
}
