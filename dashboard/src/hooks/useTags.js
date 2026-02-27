import { useState, useEffect } from "react";

export function useTags() {
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchTags() {
      try {
        const res = await fetch("/api/tags");
        const json = await res.json();
        setTags(json.data || []);
      } catch (err) {
        console.error("Tag fetch error:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchTags();
  }, []);

  return { tags, loading };
}
