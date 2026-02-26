import { useState, useEffect, useCallback } from "react";

export function useMachines() {
  const [machines, setMachines] = useState([]);
  const [clusters, setClusters] = useState([]);

  const fetchMachines = useCallback(async () => {
    try {
      const res = await fetch("/api/machines");
      const json = await res.json();
      setMachines(json.data || []);
    } catch (err) {
      console.error("Machines fetch error:", err);
    }
  }, []);

  const fetchClusters = useCallback(async () => {
    try {
      const res = await fetch("/api/machines/clusters");
      const json = await res.json();
      setClusters(json.data || []);
    } catch (err) {
      console.error("Clusters fetch error:", err);
    }
  }, []);

  useEffect(() => {
    fetchMachines();
    fetchClusters();
  }, [fetchMachines, fetchClusters]);

  const startMachine = useCallback(async (id) => {
    try {
      await fetch(`/api/machines/${id}/start`, { method: "POST" });
    } catch (err) {
      console.error("Start machine error:", err);
    }
  }, []);

  const stopMachine = useCallback(async (id) => {
    try {
      await fetch(`/api/machines/${id}/stop`, { method: "POST" });
    } catch (err) {
      console.error("Stop machine error:", err);
    }
  }, []);

  return { machines, clusters, startMachine, stopMachine };
}
