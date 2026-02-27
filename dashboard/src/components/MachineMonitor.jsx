import { SensorGauge } from "./SensorGauge";
import { SensorChart } from "./SensorChart";

const SENSOR_TYPES = ["temperature", "pressure", "vibration"];

export function MachineMonitor({
  machineId,
  machineValues,
  machineHistory,
  thresholds,
  onStart,
  onStop,
}) {
  if (!machineId) {
    return (
      <div className="machine-monitor machine-monitor--empty">
        <p>Select a machine from the tag browser to view its sensors.</p>
      </div>
    );
  }

  const values = machineValues[machineId] || {};
  const history = machineHistory[machineId] || {};

  return (
    <div className="machine-monitor">
      <div className="machine-monitor__header">
        <h2>{machineId}</h2>
        <div className="machine-monitor__controls">
          <button
            className="machine-monitor__btn machine-monitor__btn--start"
            onClick={() => onStart(machineId)}
          >
            Start
          </button>
          <button
            className="machine-monitor__btn machine-monitor__btn--stop"
            onClick={() => onStop(machineId)}
          >
            Stop
          </button>
        </div>
      </div>

      <section className="machine-monitor__gauges">
        {SENSOR_TYPES.map((type) => (
          <SensorGauge
            key={type}
            type={type}
            data={values[type]}
            thresholds={thresholds}
          />
        ))}
      </section>

      <section className="machine-monitor__charts">
        {SENSOR_TYPES.map((type) => (
          <SensorChart
            key={type}
            type={type}
            data={history[type] || []}
            threshold={thresholds[type]}
          />
        ))}
      </section>
    </div>
  );
}
