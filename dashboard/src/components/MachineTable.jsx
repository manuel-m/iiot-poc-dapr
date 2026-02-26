export function MachineTable({
  machines,
  clusters,
  clusterFilter,
  onClusterChange,
  selectedMachineId,
  onSelectMachine,
  latestValues,
}) {
  return (
    <div className="machine-table">
      <div className="machine-table__header">
        <h2>Machines</h2>
        <select
          className="machine-table__filter"
          value={clusterFilter}
          onChange={(e) => onClusterChange(e.target.value)}
        >
          <option value="">All Clusters</option>
          {clusters.map((c) => (
            <option key={c.clusterId} value={c.clusterId}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <table className="machine-table__table">
        <thead>
          <tr>
            <th>Machine</th>
            <th>Cluster</th>
            <th>Temp</th>
            <th>Pressure</th>
            <th>Vibration</th>
          </tr>
        </thead>
        <tbody>
          {machines.map((m) => {
            const vals = latestValues[m.machineId] || {};
            const isSelected = m.machineId === selectedMachineId;
            return (
              <tr
                key={m.machineId}
                className={`machine-table__row ${isSelected ? "machine-table__row--selected" : ""}`}
                onClick={() => onSelectMachine(m.machineId)}
              >
                <td>{m.machineId}</td>
                <td>{m.clusterName || m.clusterId}</td>
                <td>{vals.temperature?.value ?? "--"}</td>
                <td>{vals.pressure?.value ?? "--"}</td>
                <td>{vals.vibration?.value ?? "--"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
