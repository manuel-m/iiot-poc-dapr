import { useState, useEffect, useCallback } from "react";

export function useRules() {
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchRules = useCallback(async () => {
    try {
      const res = await fetch("/api/rules");
      const json = await res.json();
      setRules(json.data || []);
    } catch (err) {
      console.error("Rules fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRules();
  }, [fetchRules]);

  const updateRule = useCallback(async (id, updates) => {
    try {
      await fetch(`/api/rules/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      setRules((prev) =>
        prev.map((r) => (r._id === id ? { ...r, ...updates } : r))
      );
    } catch (err) {
      console.error("Rule update error:", err);
    }
  }, []);

  const createRule = useCallback(async (rule) => {
    try {
      const res = await fetch("/api/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rule),
      });
      const json = await res.json();
      setRules((prev) => [...prev, json.data]);
    } catch (err) {
      console.error("Rule create error:", err);
    }
  }, []);

  const deleteRule = useCallback(async (id) => {
    try {
      await fetch(`/api/rules/${id}`, { method: "DELETE" });
      setRules((prev) => prev.filter((r) => r._id !== id));
    } catch (err) {
      console.error("Rule delete error:", err);
    }
  }, []);

  return { rules, loading, updateRule, createRule, deleteRule, refetch: fetchRules };
}