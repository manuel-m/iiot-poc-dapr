import { useState } from "react";

export function RulesManager({ rules, onUpdate, onDelete }) {
  const [editingId, setEditingId] = useState(null);
  const [editValue, setEditValue] = useState("");

  const handleEdit = (rule) => {
    setEditingId(rule._id);
    setEditValue(rule.condition.value.toString());
  };

  const handleSave = (rule) => {
    onUpdate(rule._id, {
      condition: { ...rule.condition, value: parseFloat(editValue) },
    });
    setEditingId(null);
  };

  const handleToggle = (rule) => {
    onUpdate(rule._id, { enabled: !rule.enabled });
  };

  return (
    <div className="rules">
      <h3>Threshold Rules</h3>
      {rules.length === 0 ? (
        <p>No rules configured</p>
      ) : (
        <div className="rules__list">
          {rules.map((rule) => (
            <div
              key={rule._id}
              className={`rule ${rule.enabled ? "rule--enabled" : "rule--disabled"}`}
            >
              <div className="rule__header">
                <span className="rule__name">{rule.name}</span>
                <span className={`rule__severity rule__severity--${rule.severity}`}>
                  {rule.severity}
                </span>
              </div>
              <div className="rule__details">
                <span className="rule__sensor">{rule.sensorType}</span>
                <span className="rule__condition">
                  {rule.condition.operator}{" "}
                  {editingId === rule._id ? (
                    <input
                      type="number"
                      className="rule__input"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSave(rule)}
                    />
                  ) : (
                    <strong>{rule.condition.value}</strong>
                  )}
                </span>
              </div>
              <div className="rule__actions">
                {editingId === rule._id ? (
                  <button className="rule__btn" onClick={() => handleSave(rule)}>
                    Save
                  </button>
                ) : (
                  <button className="rule__btn" onClick={() => handleEdit(rule)}>
                    Edit
                  </button>
                )}
                <button
                  className={`rule__btn rule__btn--toggle ${
                    rule.enabled ? "" : "rule__btn--off"
                  }`}
                  onClick={() => handleToggle(rule)}
                >
                  {rule.enabled ? "Enabled" : "Disabled"}
                </button>
                <button
                  className="rule__btn rule__btn--delete"
                  onClick={() => onDelete(rule._id)}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}