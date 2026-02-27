import { useState, useMemo, useCallback } from "react";

export function AlarmManager({ alerts, onAcknowledge }) {
  const [shelvedIds, setShelvedIds] = useState(new Set());

  // Severity counts
  const counts = useMemo(() => {
    const active = alerts.filter((a) => !a.acknowledged && !shelvedIds.has(a._id));
    return {
      critical: active.filter((a) => a.severity === "critical").length,
      warning: active.filter((a) => a.severity === "warning").length,
      acknowledged: alerts.filter((a) => a.acknowledged).length,
      shelved: shelvedIds.size,
      total: alerts.length,
    };
  }, [alerts, shelvedIds]);

  const shelveAlert = useCallback(async (alertId, minutes = 30) => {
    try {
      await fetch(`/api/alerts/${alertId}/shelve`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes }),
      });
      setShelvedIds((prev) => new Set([...prev, alertId]));
    } catch (err) {
      console.error("Shelve error:", err);
    }
  }, []);

  // Filter: show active (not shelved, not ack'd) first, then ack'd
  const sortedAlerts = useMemo(() => {
    return [...alerts].sort((a, b) => {
      const aActive = !a.acknowledged && !shelvedIds.has(a._id);
      const bActive = !b.acknowledged && !shelvedIds.has(b._id);
      if (aActive && !bActive) return -1;
      if (!aActive && bActive) return 1;
      return new Date(b.timestamp) - new Date(a.timestamp);
    });
  }, [alerts, shelvedIds]);

  return (
    <div className="alarm-manager">
      <h2>Alarm Manager</h2>

      {/* Severity counts banner */}
      <div className="alarm-manager__banner">
        <div className="alarm-manager__count alarm-manager__count--critical">
          <span className="alarm-manager__count-value">{counts.critical}</span>
          <span className="alarm-manager__count-label">Critical</span>
        </div>
        <div className="alarm-manager__count alarm-manager__count--warning">
          <span className="alarm-manager__count-value">{counts.warning}</span>
          <span className="alarm-manager__count-label">Warning</span>
        </div>
        <div className="alarm-manager__count alarm-manager__count--ack">
          <span className="alarm-manager__count-value">{counts.acknowledged}</span>
          <span className="alarm-manager__count-label">Ack'd</span>
        </div>
        <div className="alarm-manager__count alarm-manager__count--shelved">
          <span className="alarm-manager__count-value">{counts.shelved}</span>
          <span className="alarm-manager__count-label">Shelved</span>
        </div>
      </div>

      {/* Alarm list */}
      <div className="alarm-manager__list">
        {sortedAlerts.map((alert, i) => {
          const isShelved = shelvedIds.has(alert._id);
          const stateClass = alert.acknowledged
            ? "alarm-item--ack"
            : isShelved
              ? "alarm-item--shelved"
              : "alarm-item--active";

          return (
            <div
              key={alert._id || i}
              className={`alarm-item alarm-item--${alert.severity} ${stateClass}`}
            >
              <div className="alarm-item__header">
                <span className="alarm-item__state-badge">
                  {alert.acknowledged ? "ACK" : isShelved ? "SHELVED" : "ACTIVE"}
                </span>
                <span className={`alarm-item__severity alarm-item__severity--${alert.severity}`}>
                  {alert.severity?.toUpperCase()}
                </span>
                <span className="alarm-item__time">
                  {new Date(alert.timestamp).toLocaleTimeString("en-US")}
                </span>
              </div>
              <p className="alarm-item__message">
                {alert.type}: {alert.value} {alert.unit} (threshold: {alert.threshold})
              </p>
              {alert.nodeId && (
                <p className="alarm-item__nodeid">Node: {alert.nodeId}</p>
              )}
              {alert.source && (
                <span className="alarm-item__source">Source: {alert.source}</span>
              )}
              <div className="alarm-item__actions">
                {!alert.acknowledged && !isShelved && (
                  <>
                    <button
                      className="alarm-item__btn"
                      onClick={() => onAcknowledge(alert._id)}
                    >
                      Acknowledge
                    </button>
                    <button
                      className="alarm-item__btn alarm-item__btn--shelve"
                      onClick={() => shelveAlert(alert._id, 30)}
                    >
                      Shelve 30m
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        {sortedAlerts.length === 0 && (
          <p className="alarm-manager__empty">No alarms</p>
        )}
      </div>
    </div>
  );
}
