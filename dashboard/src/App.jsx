import { useState } from "react";
import { useSensorData } from "./hooks/useSensorData";
import { useRules } from "./hooks/useRules";
import { useMachines } from "./hooks/useMachines";
import { AlertList } from "./components/AlertList";
import { ConnectionStatus } from "./components/ConnectionStatus";
import { RulesManager } from "./components/RulesManager";
import { ProcessView } from "./components/ProcessView";
import { AlarmManager } from "./components/AlarmManager";
import { TagBrowser } from "./components/TagBrowser";
import { MachineMonitor } from "./components/MachineMonitor";
import "./App.css";

const TABS = [
  { id: "monitor", label: "Monitor" },
  { id: "process", label: "Process View" },
  { id: "alarms", label: "Alarms" },
];

function App() {
  const [activeTab, setActiveTab] = useState("monitor");
  const [selectedMachineId, setSelectedMachineId] = useState(null);
  const { isConnected, latestValues, history, alerts, acknowledgeAlert, machineValues, machineHistory } =
    useSensorData();
  const { rules, updateRule, deleteRule } = useRules();
  const { machines, clusters, startMachine, stopMachine } = useMachines();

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
      {activeTab === "monitor" && (
        <>
          <div className="monitor-layout">
            <div className="monitor-layout__sidebar">
              <TagBrowser
                machineValues={machineValues}
                onSelectMachine={setSelectedMachineId}
                selectedMachineId={selectedMachineId}
              />
            </div>
            <div className="monitor-layout__main">
              <MachineMonitor
                machineId={selectedMachineId}
                machineValues={machineValues}
                machineHistory={machineHistory}
                thresholds={thresholds}
                onStart={startMachine}
                onStop={stopMachine}
              />
            </div>
          </div>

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
    </div>
  );
}

export default App;
