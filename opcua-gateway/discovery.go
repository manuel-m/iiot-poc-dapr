package main

import (
	"context"
	"log"

	"github.com/gopcua/opcua"
	"github.com/gopcua/opcua/id"
	"github.com/gopcua/opcua/ua"
)

type SensorInfo struct {
	NodeID     string
	BrowseName string
	ClusterID  string
	MachineID  string
	SensorType string
}

func discoverSensorNodes(ctx context.Context, c *opcua.Client) ([]SensorInfo, error) {
	var discovered []SensorInfo

	// Browse Objects folder to find IIoTFactory
	objectsID := ua.NewNumericNodeID(0, id.ObjectsFolder)
	children, err := browse(ctx, c, objectsID)
	if err != nil {
		return nil, err
	}

	var factoryID *ua.NodeID
	for _, child := range children {
		if child.BrowseName.Name == "IIoTFactory" {
			factoryID = child.NodeID.NodeID
			break
		}
	}

	if factoryID == nil {
		log.Printf("IIoTFactory folder not found in address space")
		return discovered, nil
	}

	// Browse clusters
	clusters, err := browse(ctx, c, factoryID)
	if err != nil {
		return nil, err
	}

	for _, cluster := range clusters {
		clusterID := cluster.BrowseName.Name

		// Browse machines
		machines, err := browse(ctx, c, cluster.NodeID.NodeID)
		if err != nil {
			continue
		}

		for _, machine := range machines {
			machineID := machine.BrowseName.Name

			// Browse sensor variables
			sensors, err := browse(ctx, c, machine.NodeID.NodeID)
			if err != nil {
				continue
			}

			for _, sensor := range sensors {
				if sensor.NodeClass == ua.NodeClassVariable {
					discovered = append(discovered, SensorInfo{
						NodeID:     sensor.NodeID.NodeID.String(),
						BrowseName: sensor.BrowseName.Name,
						ClusterID:  clusterID,
						MachineID:  machineID,
						SensorType: sensor.BrowseName.Name,
					})
				}
			}
		}
	}

	log.Printf("Discovered %d sensor nodes via browse", len(discovered))
	return discovered, nil
}

func browse(ctx context.Context, c *opcua.Client, nodeID *ua.NodeID) ([]*ua.ReferenceDescription, error) {
	req := &ua.BrowseRequest{
		NodesToBrowse: []*ua.BrowseDescription{
			{
				NodeID:          nodeID,
				BrowseDirection: ua.BrowseDirectionForward,
				ReferenceTypeID: ua.NewNumericNodeID(0, id.HierarchicalReferences),
				IncludeSubtypes: true,
				ResultMask:      uint32(ua.BrowseResultMaskAll),
			},
		},
	}

	resp, err := c.Browse(ctx, req)
	if err != nil {
		return nil, err
	}

	if len(resp.Results) == 0 {
		return nil, nil
	}

	return resp.Results[0].References, nil
}
