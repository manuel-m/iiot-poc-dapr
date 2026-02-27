import { useState } from "react";
import { useSensorData } from "./hooks/useSensorData";
import { useRules } from "./hooks/useRules";
import { useMachines } from "./hooks/useMachines";
import { SensorGauge } from "./components/SensorGauge";
import { SensorChart } from "./components/SensorChart";
import { AlertList } from "./components/AlertList";
import { ConnectionStatus } from "./components/ConnectionStatus";
import { RulesManager } from "./components/RulesManager";
import { ProcessView } from "./components/ProcessView";
import { AlarmManager } from "./components/AlarmManager";
import { TagBrowser } from "./components/TagBrowser";
import "./App.css";

const SENSOR_TYPES = ["temperature", "pressure", "vibration"];
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "process", label: "Process View" },
  { id: "alarms", label: "Alarms" },
  { id: "tags", label: "Tag Browser" },
];

function App() {
  const [activeTab, setActiveTab] = useState("overview");
  const { isConnected, latestValues, history, alerts, acknowledgeAlert, machineValues } =
    useSensorData();
  const { rules, updateRule, deleteRule } = useRules();
  const { machines, clusters } = useMachines();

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

      {/* Tab navigation */}
      <nav className="tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`tabs__btn ${activeTab === tab.id ? "tabs__btn--active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
            {tab.id === "alarms" && alerts.filter((a) => !a.acknowledged).length > 0 && (
              <span className="tabs__badge">
                {alerts.filter((a) => !a.acknowledged).length}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* Tab content */}
      {activeTab === "overview" && (
        <>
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
        </>
      )}

      {activeTab === "process" && (
        <ProcessView
          machines={machines}
          clusters={clusters}
          machineValues={machineValues}
        />
      )}

      {activeTab === "alarms" && (
        <AlarmManager alerts={alerts} onAcknowledge={acknowledgeAlert} />
      )}

      {activeTab === "tags" && (
        <TagBrowser machineValues={machineValues} />
      )}
    </div>
  );
}

export default App;
