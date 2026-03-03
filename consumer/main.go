package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"sync/atomic"
	"time"

	"github.com/go-chi/chi/v5"
	influxdb2 "github.com/influxdata/influxdb-client-go/v2"
	"github.com/influxdata/influxdb-client-go/v2/api"
)

var (
	influxURL    = envOr("INFLUX_URL", "http://localhost:8086")
	influxToken  = envOr("INFLUX_TOKEN", "my-super-secret-token")
	influxOrg    = envOr("INFLUX_ORG", "iiot-poc")
	influxBucket = envOr("INFLUX_BUCKET", "sensors")
	appPort      = envOr("APP_PORT", "3001")

	processed    atomic.Int64
	influxWrites atomic.Int64

	writeAPI api.WriteAPIBlocking
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

type SensorData struct {
	SensorID        string  `json:"sensorId"`
	MachineID       string  `json:"machineId"`
	ClusterID       string  `json:"clusterId"`
	FactoryID       string  `json:"factoryId"`
	Type            string  `json:"type"`
	Value           float64 `json:"value"`
	Unit            string  `json:"unit"`
	Timestamp       string  `json:"timestamp"`
	IsAnomaly       bool    `json:"isAnomaly"`
	NodeID          string  `json:"nodeId"`
	QualityCode     string  `json:"qualityCode"`
	SourceTimestamp string  `json:"sourceTimestamp"`
	ServerTimestamp string  `json:"serverTimestamp"`
	Source          string  `json:"source"`
}

func writeToInflux(data *SensorData) error {
	ts := data.SourceTimestamp
	if ts == "" {
		ts = data.Timestamp
	}
	if ts == "" {
		ts = time.Now().UTC().Format(time.RFC3339Nano)
	}

	t, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil {
		t = time.Now().UTC()
	}

	qc := data.QualityCode
	if qc == "" {
		qc = "Good"
	}
	src := data.Source
	if src == "" {
		src = "opcua"
	}

	p := influxdb2.NewPointWithMeasurement("sensor_reading").
		AddTag("factory", data.FactoryID).
		AddTag("sensor_type", data.Type).
		AddTag("sensor_id", data.SensorID).
		AddTag("node_id", data.NodeID).
		AddTag("quality_code", qc).
		AddTag("source", src).
		AddField("value", data.Value).
		AddField("is_anomaly", data.IsAnomaly).
		SetTime(t)

	if err := writeAPI.WritePoint(context.Background(), p); err != nil {
		return err
	}
	influxWrites.Add(1)
	return nil
}

func main() {
	client := influxdb2.NewClient(influxURL, influxToken)
	writeAPI = client.WriteAPIBlocking(influxOrg, influxBucket)
	defer client.Close()

	log.Printf("Consumer started")
	log.Printf("  InfluxDB: %s (bucket: %s)", influxURL, influxBucket)
	log.Printf("--- Consumer active, waiting for Dapr pub/sub messages ---")

	r := chi.NewRouter()

	// Dapr subscription declaration
	r.Get("/dapr/subscribe", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode([]map[string]string{
			{
				"pubsubname": "sensor-pubsub",
				"topic":      "sensor-data",
				"route":      "/sensor-data",
			},
		})
	})

	// Dapr pub/sub message handler
	r.Post("/sensor-data", func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Data json.RawMessage `json:"data"`
		}
		var data SensorData

		body := json.NewDecoder(r.Body)
		raw := json.RawMessage{}
		if err := body.Decode(&raw); err != nil {
			http.Error(w, `{"error":"invalid json"}`, http.StatusInternalServerError)
			return
		}

		// Try CloudEvent envelope first
		if err := json.Unmarshal(raw, &envelope); err == nil && len(envelope.Data) > 0 {
			json.Unmarshal(envelope.Data, &data)
		} else {
			json.Unmarshal(raw, &data)
		}

		if err := writeToInflux(&data); err != nil {
			log.Printf("InfluxDB write error: %v", err)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}

		count := processed.Add(1)
		if count%10 == 0 {
			log.Printf("Stats: %d processed, %d InfluxDB writes", count, influxWrites.Load())
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "SUCCESS"})
	})

	// Health check
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status": "ok",
			"stats": map[string]int64{
				"processed":    processed.Load(),
				"influx_writes": influxWrites.Load(),
			},
		})
	})

	addr := fmt.Sprintf(":%s", appPort)
	log.Printf("Listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, r))
}
