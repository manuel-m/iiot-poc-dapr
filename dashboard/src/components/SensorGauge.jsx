export function SensorGauge({ type, data, thresholds }) {
  if (!data) {
    return (
      <div className="gauge gauge--empty">
        <h3>{type}</h3>
        <p className="gauge__value">--</p>
        <p className="gauge__label">Waiting for data...</p>
      </div>
    );
  }

  const isAlert = data.value > thresholds[type];
  const className = `gauge ${isAlert ? "gauge--alert" : "gauge--normal"}`;

  return (
    <div className={className}>
      <h3>{type.charAt(0).toUpperCase() + type.slice(1)}</h3>
      <p className="gauge__value">
        {data.value} <span className="gauge__unit">{data.unit}</span>
      </p>
      <p className="gauge__label">
        Threshold: {thresholds[type]} {data.unit}
      </p>
      <p className="gauge__time">
        {new Date(data.timestamp).toLocaleTimeString("en-US")}
      </p>
    </div>
  );
}