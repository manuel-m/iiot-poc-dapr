package main

import (
	"math"
	"math/rand"
	"time"
)

const anomalyProbability = 0.1

type sensorConfig struct {
	Unit       string
	Min        float64
	Max        float64
	AnomalyMin float64
	AnomalyMax float64
}

var sensorConfigs = map[string]sensorConfig{
	"temperature": {Unit: "°C", Min: 20, Max: 80, AnomalyMin: 90, AnomalyMax: 120},
	"pressure":    {Unit: "bar", Min: 1.0, Max: 10.0, AnomalyMin: 12.0, AnomalyMax: 20.0},
	"vibration":   {Unit: "mm/s", Min: 0.5, Max: 5.0, AnomalyMin: 7.0, AnomalyMax: 15.0},
}

func randomInRange(min, max float64) float64 {
	return math.Round((min+rand.Float64()*(max-min))*100) / 100
}

func generateValue(sensorType string) (float64, bool) {
	cfg, ok := sensorConfigs[sensorType]
	if !ok {
		return 0.0, false
	}

	isAnomaly := rand.Float64() < anomalyProbability
	if isAnomaly {
		return randomInRange(cfg.AnomalyMin, cfg.AnomalyMax), true
	}
	return randomInRange(cfg.Min, cfg.Max), false
}

func simulationLoop(mc MachineConfig, intervalMs int, stop chan struct{}) {
	ticker := time.NewTicker(time.Duration(intervalMs) * time.Millisecond)
	defer ticker.Stop()

	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			for _, sensorType := range mc.SensorTypes {
				nodeIDStr := mc.MachineID + "." + sensorType
				value, _ := generateValue(sensorType)
				setVariableValue(nodeIDStr, value)
			}
		}
	}
}
