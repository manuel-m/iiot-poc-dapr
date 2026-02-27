import { useState, useEffect, useCallback } from "react";
import { useWebSocket } from "./useWebSocket";

const WS_URL = `ws://${window.location.host}/ws`;
const MAX_HISTORY_POINTS = 50;

export function useSensorData() {
  const { isConnected, lastMessage } = useWebSocket(WS_URL);
  const [latestValues, setLatestValues] = useState({});
  const [history, setHistory] = useState({
    temperature: [],
    pressure: [],
    vibration: [],
  });
  const [alerts, setAlerts] = useState([]);

  // Per-machine latest values: { "machine-001": { temperature: {...}, pressure: {...} } }
  const [machineValues, setMachineValues] = useState({});

  // Per-machine time-series: { "machine-001": { temperature: [{value, time}...], ... } }
  const [machineHistory, setMachineHistory] = useState({});

  // Load initial alerts from REST API
  const fetchAlerts = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts?limit=20");
      const json = await res.json();
      setAlerts(json.data || []);
    } catch (err) {
      console.error("Alert fetch error:", err);
    }
  }, []);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  // Process WebSocket messages
  useEffect(() => {
    if (!lastMessage) return;

    const { event, data } = lastMessage;

    if (event === "sensor:data") {
      // Update latest value (by type — existing behavior)
      setLatestValues((prev) => ({
        ...prev,
        [data.type]: data,
      }));

      // Update per-machine latest values (for ProcessView / TagBrowser)
      if (data.machineId) {
        setMachineValues((prev) => ({
          ...prev,
          [data.machineId]: {
            ...(prev[data.machineId] || {}),
            [data.type]: data,
          },
        }));
      }

      // Append to per-machine history
      if (data.machineId) {
        setMachineHistory((prev) => {
          const machineData = prev[data.machineId] || {};
          const typeHistory = machineData[data.type] || [];
          const newPoint = {
            value: data.value,
            time: new Date(data.timestamp).toLocaleTimeString("en-US"),
          };
          const updated = [...typeHistory, newPoint].slice(-MAX_HISTORY_POINTS);
          return {
            ...prev,
            [data.machineId]: { ...machineData, [data.type]: updated },
          };
        });
      }

      // Append to history
      setHistory((prev) => {
        const typeHistory = prev[data.type] || [];
        const newPoint = {
          value: data.value,
          time: new Date(data.timestamp).toLocaleTimeString("en-US"),
        };
        const updated = [...typeHistory, newPoint].slice(-MAX_HISTORY_POINTS);
        return { ...prev, [data.type]: updated };
      });
    }

    if (event === "sensor:alert") {
      setAlerts((prev) => [data, ...prev].slice(0, 50));
    }
  }, [lastMessage]);

  // Acknowledge an alert
  const acknowledgeAlert = useCallback(async (alertId) => {
    try {
      await fetch(`/api/alerts/${alertId}/ack`, { method: "PATCH" });
      setAlerts((prev) =>
        prev.map((a) =>
          a._id === alertId ? { ...a, acknowledged: true } : a
        )
      );
    } catch (err) {
      console.error("Acknowledge error:", err);
    }
  }, []);

  return { isConnected, latestValues, history, alerts, acknowledgeAlert, machineValues, machineHistory };
}
