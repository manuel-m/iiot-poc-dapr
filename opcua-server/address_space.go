package main

import (
	"log"
	"sync"
	"time"

	"github.com/awcullen/opcua/server"
	"github.com/awcullen/opcua/ua"
)

var (
	// Variable node references: "machine-001.temperature" → *VariableNode
	variableNodes = make(map[string]*server.VariableNode)
	variableMu    sync.RWMutex

	// Per-machine config: machineId → machine config
	machineConfigs = make(map[string]MachineConfig)

	// Per-machine simulation state
	machineStates = make(map[string]string)
	statesMu      sync.RWMutex

	// Per-machine simulation cancel func
	machineCancels = make(map[string]chan struct{})
	cancelsMu      sync.Mutex
)

type MachineConfig struct {
	MachineID   string
	ClusterID   string
	SensorTypes []string
	IntervalMs  int
	Enabled     bool
}

func buildAddressSpace(srv *server.Server, config *MachinesConfig) {
	nm := srv.NamespaceManager()
	nsIdx := nm.Add("http://iiot-poc/IIoTFactory")

	// Create IIoTFactory folder under Objects
	factoryFolder := server.NewObjectNode(
		srv,
		ua.NewNodeIDString(nsIdx, "IIoTFactory"),
		ua.NewQualifiedName(nsIdx, "IIoTFactory"),
		ua.NewLocalizedText("IIoTFactory", "en"),
		ua.LocalizedText{},
		nil,
		[]ua.Reference{
			{ReferenceTypeID: ua.ReferenceTypeIDHasTypeDefinition, IsInverse: false, TargetID: ua.NewExpandedNodeID(ua.ObjectTypeIDFolderType)},
			{ReferenceTypeID: ua.ReferenceTypeIDOrganizes, IsInverse: true, TargetID: ua.NewExpandedNodeID(ua.ObjectIDObjectsFolder)},
		},
		0,
	)

	var nodes []server.Node
	nodes = append(nodes, factoryFolder)

	// Group machines by cluster
	clusterMachines := make(map[string][]int) // clusterId → index in config.Machines
	for i, m := range config.Machines {
		clusterMachines[m.ClusterID] = append(clusterMachines[m.ClusterID], i)
		machineConfigs[m.MachineID] = MachineConfig{
			MachineID:   m.MachineID,
			ClusterID:   m.ClusterID,
			SensorTypes: m.SensorTypes,
			IntervalMs:  m.IntervalMs,
			Enabled:     m.Enabled,
		}
	}

	for _, cluster := range config.Clusters {
		// Create cluster folder
		clusterFolder := server.NewObjectNode(
			srv,
			ua.NewNodeIDString(nsIdx, cluster.ClusterID),
			ua.NewQualifiedName(nsIdx, cluster.ClusterID),
			ua.NewLocalizedText(cluster.ClusterID, "en"),
			ua.LocalizedText{},
			nil,
			[]ua.Reference{
				{ReferenceTypeID: ua.ReferenceTypeIDHasTypeDefinition, IsInverse: false, TargetID: ua.NewExpandedNodeID(ua.ObjectTypeIDFolderType)},
				{ReferenceTypeID: ua.ReferenceTypeIDOrganizes, IsInverse: true, TargetID: ua.NewExpandedNodeID(ua.NewNodeIDString(nsIdx, "IIoTFactory"))},
			},
			0,
		)
		nodes = append(nodes, clusterFolder)

		for _, machineIdx := range clusterMachines[cluster.ClusterID] {
			machine := config.Machines[machineIdx]

			// Create machine object
			machineObj := server.NewObjectNode(
				srv,
				ua.NewNodeIDString(nsIdx, machine.MachineID),
				ua.NewQualifiedName(nsIdx, machine.MachineID),
				ua.NewLocalizedText(machine.MachineID, "en"),
				ua.LocalizedText{},
				nil,
				[]ua.Reference{
					{ReferenceTypeID: ua.ReferenceTypeIDHasTypeDefinition, IsInverse: false, TargetID: ua.NewExpandedNodeID(ua.ObjectTypeIDBaseObjectType)},
					{ReferenceTypeID: ua.ReferenceTypeIDOrganizes, IsInverse: true, TargetID: ua.NewExpandedNodeID(ua.NewNodeIDString(nsIdx, cluster.ClusterID))},
				},
				0,
			)
			nodes = append(nodes, machineObj)

			for _, sensorType := range machine.SensorTypes {
				nodeIDStr := machine.MachineID + "." + sensorType

				varNode := server.NewVariableNode(
					srv,
					ua.NewNodeIDString(nsIdx, nodeIDStr),
					ua.NewQualifiedName(nsIdx, sensorType),
					ua.NewLocalizedText(sensorType, "en"),
					ua.LocalizedText{},
					nil,
					[]ua.Reference{
						{ReferenceTypeID: ua.ReferenceTypeIDHasTypeDefinition, IsInverse: false, TargetID: ua.NewExpandedNodeID(ua.VariableTypeIDBaseDataVariableType)},
						{ReferenceTypeID: ua.ReferenceTypeIDHasComponent, IsInverse: true, TargetID: ua.NewExpandedNodeID(ua.NewNodeIDString(nsIdx, machine.MachineID))},
					},
					ua.NewDataValue(float64(0.0), ua.Good, time.Now().UTC(), 0, time.Now().UTC(), 0),
					ua.DataTypeIDDouble,
					ua.ValueRankScalar,
					nil,
					ua.AccessLevelsCurrentRead|ua.AccessLevelsCurrentWrite,
					100.0,
					false,
					nil,
				)
				nodes = append(nodes, varNode)
				variableNodes[nodeIDStr] = varNode
			}
		}
	}

	nm.AddNodes(nodes...)
	log.Printf("Address space built: %d sensor variables", len(variableNodes))
}

func setVariableValue(nodeIDStr string, value float64) {
	variableMu.RLock()
	varNode, ok := variableNodes[nodeIDStr]
	variableMu.RUnlock()
	if !ok {
		return
	}
	varNode.SetValue(ua.NewDataValue(
		value,
		ua.Good,
		time.Now().UTC(),
		0,
		time.Now().UTC(),
		0,
	))
}

func startMachineSimulation(machineID string, intervalMs int) bool {
	stopMachineSimulation(machineID)

	mc, ok := machineConfigs[machineID]
	if !ok {
		log.Printf("Unknown machine: %s", machineID)
		return false
	}

	stop := make(chan struct{})
	cancelsMu.Lock()
	machineCancels[machineID] = stop
	cancelsMu.Unlock()

	statesMu.Lock()
	machineStates[machineID] = "running"
	statesMu.Unlock()

	go simulationLoop(mc, intervalMs, stop)
	log.Printf("Simulation started for %s", machineID)
	return true
}

func stopMachineSimulation(machineID string) bool {
	cancelsMu.Lock()
	ch, wasRunning := machineCancels[machineID]
	if wasRunning {
		close(ch)
		delete(machineCancels, machineID)
	}
	cancelsMu.Unlock()

	statesMu.Lock()
	machineStates[machineID] = "stopped"
	statesMu.Unlock()

	if wasRunning {
		log.Printf("Simulation stopped for %s", machineID)
	}
	return true
}

func getMachineState(machineID string) string {
	statesMu.RLock()
	defer statesMu.RUnlock()
	if s, ok := machineStates[machineID]; ok {
		return s
	}
	return "unknown"
}

func startSimulation(config *MachinesConfig, intervalMs int) {
	for _, machine := range config.Machines {
		if !machine.Enabled {
			continue
		}
		startMachineSimulation(machine.MachineID, intervalMs)
	}
}
