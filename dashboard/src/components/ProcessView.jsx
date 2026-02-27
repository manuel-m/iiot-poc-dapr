import { useMemo } from "react";

const CLUSTER_COLORS = {
  "cluster-A": "#3b82f6",
  "cluster-B": "#8b5cf6",
  "cluster-C": "#06b6d4",
};

const THRESHOLDS = {
  temperature: { hi: 85, hiHi: 100 },
  pressure: { hi: 11, hiHi: 15 },
  vibration: { hi: 6, hiHi: 10 },
};

function getMachineStatus(machineValues) {
  if (!machineValues || Object.keys(machineValues).length === 0) return "offline";

  for (const [type, data] of Object.entries(machineValues)) {
    const limits = THRESHOLDS[type];
    if (!limits) continue;
    if (data.value >= limits.hiHi) return "alarm";
    if (data.value >= limits.hi) return "warning";
  }
  return "normal";
}

const STATUS_COLORS = {
  normal: "#22c55e",
  warning: "#f59e0b",
  alarm: "#ef4444",
  offline: "#475569",
};

export function ProcessView({ machines, clusters, machineValues }) {
  // Group machines by cluster for layout
  const clusterGroups = useMemo(() => {
    const groups = {};
    for (const cluster of clusters) {
      groups[cluster.clusterId] = {
        ...cluster,
        machines: machines.filter((m) => m.clusterId === cluster.clusterId),
      };
    }
    return groups;
  }, [machines, clusters]);

  const clusterEntries = Object.entries(clusterGroups);

  return (
    <div className="process-view">
      <h2>Process View — Factory Floor</h2>
      <svg viewBox="0 0 1000 600" className="process-view__svg">
        {/* Background */}
        <rect x="0" y="0" width="1000" height="600" fill="#0f172a" rx="8" />

        {/* Title */}
        <text x="500" y="30" textAnchor="middle" fill="#94a3b8" fontSize="14">
          IIoT Factory — Synoptic Overview
        </text>

        {clusterEntries.map(([clusterId, cluster], ci) => {
          const clusterX = 20;
          const clusterY = 50 + ci * 185;
          const clusterColor = CLUSTER_COLORS[clusterId] || "#64748b";

          return (
            <g key={clusterId}>
              {/* Cluster background */}
              <rect
                x={clusterX}
                y={clusterY}
                width="960"
                height="170"
                fill="#1e293b"
                rx="6"
                stroke={clusterColor}
                strokeWidth="1"
                opacity="0.7"
              />
              <text
                x={clusterX + 10}
                y={clusterY + 20}
                fill={clusterColor}
                fontSize="13"
                fontWeight="bold"
              >
                {cluster.name || clusterId}
              </text>

              {/* Machines as rectangles */}
              {cluster.machines.map((machine, mi) => {
                const mx = clusterX + 15 + mi * 94;
                const my = clusterY + 32;
                const vals = machineValues[machine.machineId] || {};
                const status = getMachineStatus(vals);
                const color = STATUS_COLORS[status];

                return (
                  <g key={machine.machineId}>
                    {/* Machine box */}
                    <rect
                      x={mx}
                      y={my}
                      width="86"
                      height="125"
                      fill="#0f172a"
                      rx="4"
                      stroke={color}
                      strokeWidth="2"
                    />
                    {/* Machine ID */}
                    <text x={mx + 43} y={my + 16} textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="bold">
                      {machine.machineId.replace("machine-", "M")}
                    </text>
                    {/* Status indicator dot */}
                    <circle cx={mx + 76} cy={my + 12} r="4" fill={color} />

                    {/* Sensor values */}
                    {["temperature", "pressure", "vibration"].map((type, si) => {
                      const sensorVal = vals[type];
                      const label = type === "temperature" ? "T" : type === "pressure" ? "P" : "V";
                      const valColor = sensorVal && THRESHOLDS[type] && sensorVal.value >= THRESHOLDS[type].hi
                        ? "#ef4444"
                        : "#94a3b8";

                      return (
                        <g key={type}>
                          <text
                            x={mx + 8}
                            y={my + 38 + si * 30}
                            fill="#64748b"
                            fontSize="9"
                          >
                            {label}:
                          </text>
                          <text
                            x={mx + 78}
                            y={my + 38 + si * 30}
                            textAnchor="end"
                            fill={valColor}
                            fontSize="10"
                            fontWeight="bold"
                          >
                            {sensorVal ? sensorVal.value.toFixed(1) : "--"}
                          </text>
                          <text
                            x={mx + 43}
                            y={my + 48 + si * 30}
                            textAnchor="middle"
                            fill="#475569"
                            fontSize="7"
                          >
                            {sensorVal?.qualityCode || ""}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Legend */}
        <g transform="translate(20, 575)">
          {Object.entries(STATUS_COLORS).map(([label, color], i) => (
            <g key={label} transform={`translate(${i * 120}, 0)`}>
              <rect x="0" y="-8" width="12" height="12" fill={color} rx="2" />
              <text x="16" y="2" fill="#94a3b8" fontSize="10" textTransform="capitalize">
                {label}
              </text>
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
