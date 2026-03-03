package routes

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"
	influxdb2 "github.com/influxdata/influxdb-client-go/v2"
	iapi "github.com/influxdata/influxdb-client-go/v2/api"
)

var (
	influxURL   = envOrRoutes("INFLUX_URL", "http://localhost:8086")
	influxToken = envOrRoutes("INFLUX_TOKEN", "my-super-secret-token")
	influxOrg   = envOrRoutes("INFLUX_ORG", "iiot-poc")

	validRanges = map[string]bool{"5m": true, "15m": true, "30m": true, "1h": true, "6h": true, "24h": true}
	validTypes  = map[string]bool{"temperature": true, "pressure": true, "vibration": true}

	influxClient influxdb2.Client
	queryAPI     iapi.QueryAPI
)

func envOrRoutes(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func init() {
	influxClient = influxdb2.NewClient(influxURL, influxToken)
	queryAPI = influxClient.QueryAPI(influxOrg)
}

func MountSensors(r chi.Router) {
	r.Get("/api/sensors/latest", func(w http.ResponseWriter, r *http.Request) {
		query := `from(bucket: "sensors")
			|> range(start: -5m)
			|> filter(fn: (r) => r._measurement == "sensor_reading")
			|> filter(fn: (r) => r._field == "value")
			|> group(columns: ["sensor_type"])
			|> last()`

		result, err := queryAPI.Query(context.Background(), query)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "InfluxDB read error"})
			return
		}

		var results []map[string]interface{}
		for result.Next() {
			record := result.Record()
			results = append(results, map[string]interface{}{
				"sensorType": record.ValueByKey("sensor_type"),
				"factory":    record.ValueByKey("factory"),
				"sensorId":   record.ValueByKey("sensor_id"),
				"value":      record.Value(),
				"timestamp":  record.Time().Format("2006-01-02T15:04:05.000Z07:00"),
			})
		}

		if results == nil {
			results = []map[string]interface{}{}
		}

		writeJSON(w, 200, map[string]interface{}{
			"data": results,
		})
	})

	r.Get("/api/sensors/history", func(w http.ResponseWriter, r *http.Request) {
		sensorType := r.URL.Query().Get("type")
		if !validTypes[sensorType] {
			sensorType = "temperature"
		}
		timeRange := r.URL.Query().Get("range")
		if !validRanges[timeRange] {
			timeRange = "1h"
		}

		query := fmt.Sprintf(`from(bucket: "sensors")
			|> range(start: -%s)
			|> filter(fn: (r) => r._measurement == "sensor_reading")
			|> filter(fn: (r) => r.sensor_type == "%s")
			|> filter(fn: (r) => r._field == "value")
			|> aggregateWindow(every: 10s, fn: mean, createEmpty: false)`, timeRange, sensorType)

		result, err := queryAPI.Query(context.Background(), query)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "InfluxDB read error"})
			return
		}

		var results []map[string]interface{}
		for result.Next() {
			record := result.Record()
			var val interface{}
			if v, ok := record.Value().(float64); ok {
				val = math.Round(v*100) / 100
			} else {
				val = record.Value()
			}
			results = append(results, map[string]interface{}{
				"value":     val,
				"timestamp": record.Time().Format("2006-01-02T15:04:05.000Z07:00"),
			})
		}

		if results == nil {
			results = []map[string]interface{}{}
		}

		writeJSON(w, 200, map[string]interface{}{
			"type":  sensorType,
			"range": timeRange,
			"data":  results,
		})
	})
}
