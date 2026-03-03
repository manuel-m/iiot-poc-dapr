package routes

import (
	"net/http"

	"github.com/go-chi/chi/v5"
)

type CommandPublisher func(machineID, command string) error

func MountMachines(r chi.Router, publish CommandPublisher) {
	r.Get("/api/machines", func(w http.ResponseWriter, r *http.Request) {
		cfg, err := loadMachinesConfig()
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "Failed to load machines config"})
			return
		}

		clusterMap := make(map[string]string)
		for _, c := range cfg.Clusters {
			clusterMap[c.ClusterID] = c.Name
		}

		machines := make([]map[string]interface{}, 0, len(cfg.Machines))
		for _, m := range cfg.Machines {
			machines = append(machines, map[string]interface{}{
				"machineId":   m.MachineID,
				"clusterId":   m.ClusterID,
				"sensorTypes": m.SensorTypes,
				"intervalMs":  m.IntervalMs,
				"enabled":     m.Enabled,
				"clusterName": clusterMap[m.ClusterID],
			})
		}

		writeJSON(w, 200, map[string]interface{}{
			"data":  machines,
			"count": len(machines),
		})
	})

	r.Get("/api/machines/clusters", func(w http.ResponseWriter, r *http.Request) {
		cfg, err := loadMachinesConfig()
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "Failed to load machines config"})
			return
		}

		clusters := make([]map[string]interface{}, 0, len(cfg.Clusters))
		for _, c := range cfg.Clusters {
			count := 0
			for _, m := range cfg.Machines {
				if m.ClusterID == c.ClusterID {
					count++
				}
			}
			clusters = append(clusters, map[string]interface{}{
				"clusterId":    c.ClusterID,
				"name":         c.Name,
				"machineCount": count,
			})
		}

		writeJSON(w, 200, map[string]interface{}{
			"data":  clusters,
			"count": len(clusters),
		})
	})

	r.Post("/api/machines/{machineId}/start", func(w http.ResponseWriter, r *http.Request) {
		machineID := chi.URLParam(r, "machineId")
		if err := publish(machineID, "start"); err != nil {
			writeJSON(w, 500, map[string]string{"error": "Failed to send start command"})
			return
		}
		writeJSON(w, 200, map[string]interface{}{
			"status":    "ok",
			"machineId": machineID,
			"command":   "start",
		})
	})

	r.Post("/api/machines/{machineId}/stop", func(w http.ResponseWriter, r *http.Request) {
		machineID := chi.URLParam(r, "machineId")
		if err := publish(machineID, "stop"); err != nil {
			writeJSON(w, 500, map[string]string{"error": "Failed to send stop command"})
			return
		}
		writeJSON(w, 200, map[string]interface{}{
			"status":    "ok",
			"machineId": machineID,
			"command":   "stop",
		})
	})
}
