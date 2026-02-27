import { useMemo, useState } from "react";
import { useTags } from "../hooks/useTags";

export function TagBrowser({ machineValues, onSelectMachine, selectedMachineId }) {
  const { tags, loading } = useTags();
  const [expandedClusters, setExpandedClusters] = useState(new Set());
  const [expandedMachines, setExpandedMachines] = useState(new Set());

  // Build tree: cluster > machine > sensor tags
  const tree = useMemo(() => {
    const clusterMap = {};
    for (const tag of tags) {
      if (!clusterMap[tag.clusterId]) {
        clusterMap[tag.clusterId] = { clusterId: tag.clusterId, machines: {} };
      }
      if (!clusterMap[tag.clusterId].machines[tag.machineId]) {
        clusterMap[tag.clusterId].machines[tag.machineId] = [];
      }
      clusterMap[tag.clusterId].machines[tag.machineId].push(tag);
    }
    return clusterMap;
  }, [tags]);

  const toggleCluster = (clusterId) => {
    setExpandedClusters((prev) => {
      const next = new Set(prev);
      next.has(clusterId) ? next.delete(clusterId) : next.add(clusterId);
      return next;
    });
  };

  const toggleMachine = (machineId) => {
    setExpandedMachines((prev) => {
      const next = new Set(prev);
      next.has(machineId) ? next.delete(machineId) : next.add(machineId);
      return next;
    });
    if (onSelectMachine) {
      onSelectMachine(machineId);
    }
  };

  function getQualityBadgeClass(quality) {
    if (!quality) return "tag-quality--unknown";
    if (quality === "Good") return "tag-quality--good";
    if (quality === "Uncertain") return "tag-quality--uncertain";
    return "tag-quality--bad";
  }

  if (loading) {
    return (
      <div className="tag-browser">
        <h2>Tag Browser</h2>
        <p>Loading tags...</p>
      </div>
    );
  }

  return (
    <div className="tag-browser">
      <h2>Tag Browser — OPC UA Address Space</h2>
      <div className="tag-browser__tree">
        {/* Factory root */}
        <div className="tag-tree__node tag-tree__node--root">
          <span className="tag-tree__icon">&#128464;</span> IIoTFactory
          <span className="tag-tree__count">{tags.length} tags</span>
        </div>

        {Object.entries(tree).map(([clusterId, cluster]) => {
          const isClusterOpen = expandedClusters.has(clusterId);
          const machineEntries = Object.entries(cluster.machines);

          return (
            <div key={clusterId} className="tag-tree__cluster">
              <div
                className="tag-tree__node tag-tree__node--cluster"
                onClick={() => toggleCluster(clusterId)}
              >
                <span className="tag-tree__arrow">{isClusterOpen ? "\u25BC" : "\u25B6"}</span>
                <span className="tag-tree__icon">&#128193;</span>
                {clusterId}
                <span className="tag-tree__count">{machineEntries.length} machines</span>
              </div>

              {isClusterOpen && machineEntries.map(([machineId, machineTags]) => {
                const isMachineOpen = expandedMachines.has(machineId);
                const vals = machineValues[machineId] || {};

                return (
                  <div key={machineId} className="tag-tree__machine">
                    <div
                      className={`tag-tree__node tag-tree__node--machine${selectedMachineId === machineId ? " tag-tree__node--selected" : ""}`}
                      onClick={() => toggleMachine(machineId)}
                    >
                      <span className="tag-tree__arrow">{isMachineOpen ? "\u25BC" : "\u25B6"}</span>
                      <span className="tag-tree__icon">&#9881;</span>
                      {machineId}
                      <span className="tag-tree__count">{machineTags.length} sensors</span>
                    </div>

                    {isMachineOpen && machineTags.map((tag) => {
                      const liveData = vals[tag.sensorType];
                      const quality = liveData?.qualityCode || null;

                      return (
                        <div key={tag.nodeId} className="tag-tree__node tag-tree__node--tag">
                          <div className="tag-tree__tag-row">
                            <span className="tag-tree__tag-name">{tag.tagName}</span>
                            <span className="tag-tree__tag-value">
                              {liveData ? liveData.value.toFixed(2) : "--"}
                              <span className="tag-tree__tag-unit">{tag.engineeringUnit}</span>
                            </span>
                            <span className={`tag-quality ${getQualityBadgeClass(quality)}`}>
                              {quality || "N/A"}
                            </span>
                          </div>
                          <div className="tag-tree__tag-meta">
                            <span>NodeId: {tag.nodeId}</span>
                            {tag.hiHi != null && (
                              <span className="tag-tree__limits">
                                LoLo: {tag.loLo ?? "--"} | Lo: {tag.lo ?? "--"} | Hi: {tag.hi} | HiHi: {tag.hiHi}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
