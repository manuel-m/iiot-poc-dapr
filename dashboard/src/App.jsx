import { useSensorData } from "./hooks/useSensorData";
import { useRules } from "./hooks/useRules";
import { SensorGauge } from "./components/SensorGauge";
import { SensorChart } from "./components/SensorChart";
import { AlertList } from "./components/AlertList";
import { ConnectionStatus } from "./components/ConnectionStatus";
import { RulesManager } from "./components/RulesManager";
import "./App.css";

const SENSOR_TYPES = ["temperature", "pressure", "vibration"];

function App() {
  const { isConnected, latestValues, history, alerts, acknowledgeAlert } =
    useSensorData();
  const { rules, updateRule, deleteRule } = useRules();

  // Build thresholds dynamically from rules
  const thresholds = {};
  rules.forEach((rule) => {
    if (rule.enabled && rule.condition.operator === "gt") {
      thresholds[rule.sensorType] = rule.condition.value;
    }
  });

  return (
    <div className="app">
      <header className="header">
        <h1>IIoT Dashboard — Sensor Monitoring</h1>
        <ConnectionStatus isConnected={isConnected} />
      </header>

      <section className="gauges">
        {SENSOR_TYPES.map((type) => (
          <SensorGauge
            key={type}
            type={type}
            data={latestValues[type]}
            thresholds={thresholds}
          />
        ))}
      </section>

      <section className="charts">
        {SENSOR_TYPES.map((type) => (
          <SensorChart key={type} type={type} data={history[type]} threshold={thresholds[type]} />
        ))}
      </section>

      <section className="alerts-section">
        <AlertList alerts={alerts} onAcknowledge={acknowledgeAlert} />
      </section>

      <section className="rules-section">
        <RulesManager
          rules={rules}
          onUpdate={updateRule}
          onDelete={deleteRule}
        />
      </section>
    </div>
  );
}

export default App;