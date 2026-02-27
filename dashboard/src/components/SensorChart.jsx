import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";

const COLORS = {
  temperature: "#ef4444",
  pressure: "#3b82f6",
  vibration: "#f59e0b",
};

export function SensorChart({ type, data, threshold }) {
  if (!data || data.length === 0) {
    return (
      <div className="chart chart--empty">
        <h3>{type}</h3>
        <p>Waiting for data...</p>
      </div>
    );
  }

  return (
    <div className="chart">
      <h3>{type.charAt(0).toUpperCase() + type.slice(1)}</h3>
      <ResponsiveContainer width="100%" height={80}>
        <LineChart data={data} margin={{ top: 2, right: 4, bottom: 0, left: -20 }}>
          <XAxis dataKey="time" tick={{ fontSize: 8 }} interval="preserveStartEnd" />
          <YAxis tick={{ fontSize: 8 }} width={30} />
          <Tooltip />
          {threshold && <ReferenceLine
            y={threshold}
            stroke="red"
            strokeDasharray="5 5"
            label="Threshold"
          />}
          <Line
            type="monotone"
            dataKey="value"
            stroke={COLORS[type]}
            dot={false}
            strokeWidth={2}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}