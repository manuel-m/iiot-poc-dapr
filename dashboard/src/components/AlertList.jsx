export function AlertList({ alerts, onAcknowledge }) {
  if (alerts.length === 0) {
    return (
      <div className="alerts">
        <h3>Alerts</h3>
        <p>No alerts</p>
      </div>
    );
  }

  return (
    <div className="alerts">
      <h3>Alerts ({alerts.filter((a) => !a.acknowledged).length} active)</h3>
      <div className="alerts__list">
        {alerts.map((alert, i) => (
          <div
            key={alert._id || i}
            className={`alert alert--${alert.severity} ${
              alert.acknowledged ? "alert--ack" : ""
            }`}
          >
            <div className="alert__header">
              <span className="alert__severity">
                {alert.severity === "critical" ? "CRIT" : "WARN"}{" "}
                {alert.severity}
              </span>
              <span className="alert__time">
                {new Date(alert.timestamp).toLocaleTimeString("en-US")}
              </span>
            </div>
            <p className="alert__message">
              {alert.type}: {alert.value} {alert.unit} (threshold:{" "}
              {alert.threshold})
            </p>
            {!alert.acknowledged && (
              <button
                className="alert__ack-btn"
                onClick={() => onAcknowledge(alert._id)}
              >
                Acknowledge
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}