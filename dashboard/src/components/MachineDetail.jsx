import { SensorGauge } from "./SensorGauge";
import { SensorChart } from "./SensorChart";
import { AlertList } from "./AlertList";
import { RulesManager } from "./RulesManager";

const SENSOR_TYPES = ["temperature", "pressure", "vibration"];

export function MachineDetail({
  machineId,
  machine,
  latestValues,
  history,
  alerts,
  acknowledgeAlert,
  rules,
  onUpdateRule,
  onDeleteRule,
  thresholds,
  onStart,
  onStop,
}) {
  return (
    <div className="machine-detail">
      <div className="machine-detail__header">
        <h2>
          {machineId}
          {machine && <span className="machine-detail__cluster"> — {machine.clusterName || machine.clusterId}</span>}
        </h2>
        <div className="machine-detail__controls">
          <button className="machine-detail__btn machine-detail__btn--start" onClick={() => onStart(machineId)}>
            Start
          </button>
          <button className="machine-detail__btn machine-detail__btn--stop" onClick={() => onStop(machineId)}>
            Stop
          </button>
        </div>
      </div>

      <section className="gauges">
        {SENSOR_TYPES.map((type) => (
          <SensorGauge
            key={type}
            type={type}
            data={latestValues?.[type]}
            thresholds={thresholds}
          />
        ))}
      </section>

      <section className="charts">
        {SENSOR_TYPES.map((type) => (
          <SensorChart
            key={type}
            type={type}
            data={history?.[type]}
            threshold={thresholds[type]}
          />
        ))}
      </section>

      <section className="alerts-section">
        <AlertList alerts={alerts} onAcknowledge={acknowledgeAlert} />
      </section>

      <section className="rules-section">
        <RulesManager rules={rules} onUpdate={onUpdateRule} onDelete={onDeleteRule} />
      </section>
    </div>
  );
}
