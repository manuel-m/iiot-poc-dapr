package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"sync/atomic"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/gopcua/opcua"
	"github.com/gopcua/opcua/monitor"
	"github.com/gopcua/opcua/ua"
)

var (
	appPort            = envOr("APP_PORT", "3004")
	daprPort           = envOr("DAPR_HTTP_PORT", "3500")
	opcuaEndpoint      = envOr("OPCUA_ENDPOINT", "opc.tcp://opcua-server:4840/UA/IIoTServer")
	pubsubName         = "sensor-pubsub"
	topic              = "sensor-data"
	publishingInterval = envOrInt("PUBLISHING_INTERVAL_MS", 1000)
	samplingInterval   = envOrInt("SAMPLING_INTERVAL_MS", 1000)

	published atomic.Int64
	errors    atomic.Int64
)

var sensorUnits = map[string]string{
	"temperature": "°C",
	"pressure":    "bar",
	"vibration":   "mm/s",
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envOrInt(key string, fallback int) int {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	var n int
	fmt.Sscanf(v, "%d", &n)
	if n <= 0 {
		return fallback
	}
	return n
}

func mapQualityCode(code ua.StatusCode) string {
	switch {
	case code == ua.StatusOK || code == ua.StatusGood:
		return "Good"
	default:
		name := fmt.Sprintf("%v", code)
		if len(name) > 0 {
			switch {
			case contains(name, "Good"):
				return "Good"
			case contains(name, "Uncertain"):
				return "Uncertain"
			}
		}
		return "Bad"
	}
}

func contains(s, substr string) bool {
	return len(s) >= len(substr) && searchString(s, substr)
}

func searchString(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

func startGateway(ctx context.Context, httpClient *http.Client) error {
	log.Printf("Connecting to OPC UA server: %s", opcuaEndpoint)

	var c *opcua.Client
	var err error

	// Retry connection with backoff
	for attempt := 1; attempt <= 30; attempt++ {
		c, err = opcua.NewClient(opcuaEndpoint, opcua.SecurityMode(ua.MessageSecurityModeNone))
		if err != nil {
			log.Printf("Connection attempt %d/30 failed: %v", attempt, err)
			time.Sleep(3 * time.Second)
			continue
		}
		if err = c.Connect(ctx); err != nil {
			log.Printf("Connection attempt %d/30 failed: %v", attempt, err)
			time.Sleep(3 * time.Second)
			continue
		}
		break
	}
	if err != nil {
		return fmt.Errorf("failed to connect to OPC UA server after 30 attempts: %w", err)
	}
	log.Printf("Connected to OPC UA server")

	// Discover sensor nodes
	sensorNodes, err := discoverSensorNodes(ctx, c)
	if err != nil {
		return fmt.Errorf("discovery error: %w", err)
	}
	if len(sensorNodes) == 0 {
		return fmt.Errorf("no sensor nodes discovered")
	}

	// Build sensor map
	sensorMap := make(map[string]*SensorInfo)
	for i := range sensorNodes {
		sensorMap[sensorNodes[i].NodeID] = &sensorNodes[i]
	}

	// Create node monitor
	m, err := monitor.NewNodeMonitor(c)
	if err != nil {
		return fmt.Errorf("monitor creation error: %w", err)
	}

	ch := make(chan *monitor.DataChangeMessage, 256)

	// Subscribe to all sensor nodes
	var nodeIDs []string
	for _, s := range sensorNodes {
		nodeIDs = append(nodeIDs, s.NodeID)
	}

	sub, err := m.ChanSubscribe(
		ctx,
		&opcua.SubscriptionParameters{
			Interval: time.Duration(publishingInterval) * time.Millisecond,
		},
		ch,
		nodeIDs...,
	)
	if err != nil {
		return fmt.Errorf("subscription error: %w", err)
	}
	defer sub.Unsubscribe(ctx)

	log.Printf("Monitoring %d sensor nodes", len(sensorNodes))

	// Process data changes
	for {
		select {
		case <-ctx.Done():
			return nil
		case msg := <-ch:
			if msg.Error != nil {
				log.Printf("Data change error: %v", msg.Error)
				continue
			}

			nodeID := msg.NodeID.String()
			sensor, ok := sensorMap[nodeID]
			if !ok {
				continue
			}

			now := time.Now().UTC()
			val := 0.0
			if v, ok := msg.Value.Value().(float64); ok {
				val = v
			}

			qualityCode := "Good"
			sourceTS := now.Format(time.RFC3339Nano)
			serverTS := now.Format(time.RFC3339Nano)

			if msg.Status != ua.StatusOK {
				qualityCode = mapQualityCode(msg.Status)
			}
			if !msg.SourceTimestamp.IsZero() {
				sourceTS = msg.SourceTimestamp.Format(time.RFC3339Nano)
			}
			if !msg.ServerTimestamp.IsZero() {
				serverTS = msg.ServerTimestamp.Format(time.RFC3339Nano)
			}

			sensorData := map[string]interface{}{
				"sensorId":        fmt.Sprintf("%s-%s-01", sensor.MachineID, sensor.SensorType),
				"machineId":       sensor.MachineID,
				"clusterId":       sensor.ClusterID,
				"factoryId":       sensor.ClusterID,
				"type":            sensor.SensorType,
				"value":           val,
				"unit":            sensorUnits[sensor.SensorType],
				"timestamp":       now.Format(time.RFC3339Nano),
				"isAnomaly":       false,
				"nodeId":          sensor.NodeID,
				"qualityCode":     qualityCode,
				"sourceTimestamp": sourceTS,
				"serverTimestamp": serverTS,
				"source":          "opcua",
			}

			go publishToDapr(httpClient, sensorData)
		}
	}
}

func publishToDapr(httpClient *http.Client, data map[string]interface{}) {
	daprURL := fmt.Sprintf("http://localhost:%s/v1.0/publish/%s/%s", daprPort, pubsubName, topic)
	body, _ := json.Marshal(data)
	resp, err := httpClient.Post(daprURL, "application/json", bytes.NewReader(body))
	if err != nil {
		errors.Add(1)
		log.Printf("Dapr publish error: %v", err)
		return
	}
	resp.Body.Close()

	count := published.Add(1)
	if count%50 == 0 {
		log.Printf("Stats: %d published, %d errors", count, errors.Load())
	}
}

func main() {
	ctx := context.Background()
	httpClient := &http.Client{Timeout: 10 * time.Second}

	// Start gateway in background
	go func() {
		if err := startGateway(ctx, httpClient); err != nil {
			log.Printf("Gateway startup error: %v", err)
		}
	}()

	r := chi.NewRouter()
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status": "ok",
			"stats": map[string]int64{
				"published": published.Load(),
				"errors":    errors.Load(),
			},
		})
	})

	addr := fmt.Sprintf(":%s", appPort)
	log.Printf("OPC UA Gateway health endpoint on port %s", appPort)
	log.Fatal(http.ListenAndServe(addr, r))
}
