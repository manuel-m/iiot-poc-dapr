package routes

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"

	"github.com/go-chi/chi/v5"
)

var (
	machinesFile = envOrRoutes("MACHINES_FILE", "/app/machines.json")

	alarmLimits = map[string]map[string]interface{}{
		"temperature": {"unit": "°C", "hiHi": 100.0, "hi": 85.0, "lo": 15.0, "loLo": 5.0},
		"pressure":    {"unit": "bar", "hiHi": 15.0, "hi": 11.0, "lo": 0.5, "loLo": 0.2},
		"vibration":   {"unit": "mm/s", "hiHi": 10.0, "hi": 6.0, "lo": nil, "loLo": nil},
	}

	typeMap = map[string]string{
		"temperature": "TEMP",
		"pressure":    "PRESS",
		"vibration":   "VIB",
	}
)

type machinesConfig struct {
	Clusters []struct {
		ClusterID string `json:"clusterId"`
		Name      string `json:"name"`
	} `json:"clusters"`
	Machines []struct {
		MachineID   string   `json:"machineId"`
		ClusterID   string   `json:"clusterId"`
		SensorTypes []string `json:"sensorTypes"`
		IntervalMs  int      `json:"intervalMs"`
		Enabled     bool     `json:"enabled"`
	} `json:"machines"`
}

func loadMachinesConfig() (*machinesConfig, error) {
	data, err := os.ReadFile(machinesFile)
	if err != nil {
		return nil, err
	}
	var cfg machinesConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, err
	}
	return &cfg, nil
}

func generateTagName(machineID, sensorType string) string {
	num := strings.TrimPrefix(machineID, "machine-")
	abbr := typeMap[sensorType]
	if abbr == "" {
		abbr = strings.ToUpper(sensorType)
	}
	return fmt.Sprintf("M%s_%s", num, abbr)
}

func buildTagRegistry() []map[string]interface{} {
	cfg, err := loadMachinesConfig()
	if err != nil {
		return []map[string]interface{}{}
	}

	var tags []map[string]interface{}
	for _, machine := range cfg.Machines {
		for _, sensorType := range machine.SensorTypes {
			limits := alarmLimits[sensorType]
			tag := map[string]interface{}{
				"tagName":         generateTagName(machine.MachineID, sensorType),
				"nodeId":          fmt.Sprintf("ns=2;s=%s.%s", machine.MachineID, sensorType),
				"machineId":       machine.MachineID,
				"clusterId":       machine.ClusterID,
				"sensorType":      sensorType,
				"description":     fmt.Sprintf("%s sensor on %s", sensorType, machine.MachineID),
				"engineeringUnit": "",
				"hiHi":            nil,
				"hi":              nil,
				"lo":              nil,
				"loLo":            nil,
			}
			if limits != nil {
				tag["engineeringUnit"] = limits["unit"]
				tag["hiHi"] = limits["hiHi"]
				tag["hi"] = limits["hi"]
				tag["lo"] = limits["lo"]
				tag["loLo"] = limits["loLo"]
			}
			tags = append(tags, tag)
		}
	}
	return tags
}

func MountTags(r chi.Router) {
	r.Get("/api/tags", func(w http.ResponseWriter, r *http.Request) {
		tags := buildTagRegistry()
		writeJSON(w, 200, map[string]interface{}{
			"data":  tags,
			"count": len(tags),
		})
	})

	r.Get("/api/tags/*", func(w http.ResponseWriter, r *http.Request) {
		nodeID := chi.URLParam(r, "*")
		tags := buildTagRegistry()
		for _, tag := range tags {
			if tag["nodeId"] == nodeID {
				writeJSON(w, 200, map[string]interface{}{"data": tag})
				return
			}
		}
		writeJSON(w, 404, map[string]string{"error": "Tag not found"})
	})
}
