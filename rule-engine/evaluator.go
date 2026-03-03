package main

import (
	"fmt"
	"strings"
	"time"
)

type SensorReading struct {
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

type Alert struct {
	RuleID       string    `bson:"ruleId" json:"ruleId"`
	SensorID     string    `bson:"sensorId" json:"sensorId"`
	FactoryID    string    `bson:"factoryId" json:"factoryId"`
	Type         string    `bson:"type" json:"type"`
	Value        float64   `bson:"value" json:"value"`
	Unit         string    `bson:"unit" json:"unit"`
	Threshold    float64   `bson:"threshold" json:"threshold"`
	Severity     string    `bson:"severity" json:"severity"`
	Message      string    `bson:"message" json:"message"`
	Timestamp    time.Time `bson:"timestamp" json:"timestamp"`
	CreatedAt    time.Time `bson:"createdAt" json:"createdAt"`
	Acknowledged bool      `bson:"acknowledged" json:"acknowledged"`
	NodeID       string    `bson:"nodeId" json:"nodeId"`
	QualityCode  string    `bson:"qualityCode" json:"qualityCode"`
	Source       string    `bson:"source" json:"source"`
}

func (a *Alert) ToJSON() map[string]interface{} {
	return map[string]interface{}{
		"ruleId":       a.RuleID,
		"sensorId":     a.SensorID,
		"factoryId":    a.FactoryID,
		"type":         a.Type,
		"value":        a.Value,
		"unit":         a.Unit,
		"threshold":    a.Threshold,
		"severity":     a.Severity,
		"message":      a.Message,
		"timestamp":    a.Timestamp.Format(time.RFC3339Nano),
		"createdAt":    a.CreatedAt.Format(time.RFC3339Nano),
		"acknowledged": a.Acknowledged,
		"nodeId":       a.NodeID,
		"qualityCode":  a.QualityCode,
		"source":       a.Source,
	}
}

var operators = map[string]func(float64, float64) bool{
	"gt":  func(v, t float64) bool { return v > t },
	"gte": func(v, t float64) bool { return v >= t },
	"lt":  func(v, t float64) bool { return v < t },
	"lte": func(v, t float64) bool { return v <= t },
	"eq":  func(v, t float64) bool { return v == t },
}

func Evaluate(reading *SensorReading, rules []Rule) []*Alert {
	var triggered []*Alert

	for _, rule := range rules {
		op := rule.Condition.Operator
		threshold := rule.Condition.Value

		cmp, ok := operators[op]
		if !ok {
			fmt.Printf("Unknown operator: %s (rule: %s)\n", op, rule.RuleID)
			continue
		}

		if cmp(reading.Value, threshold) {
			message := rule.Message
			message = strings.ReplaceAll(message, "{threshold}", fmt.Sprintf("%g", threshold))
			message = strings.ReplaceAll(message, "{unit}", reading.Unit)
			message = strings.ReplaceAll(message, "{value}", fmt.Sprintf("%g", reading.Value))

			ts := time.Now().UTC()
			if reading.Timestamp != "" {
				if parsed, err := time.Parse(time.RFC3339Nano, reading.Timestamp); err == nil {
					ts = parsed
				}
			}

			qc := reading.QualityCode
			if qc == "" {
				qc = "Good"
			}
			src := reading.Source
			if src == "" {
				src = "opcua"
			}

			triggered = append(triggered, &Alert{
				RuleID:       rule.RuleID,
				SensorID:     reading.SensorID,
				FactoryID:    reading.FactoryID,
				Type:         reading.Type,
				Value:        reading.Value,
				Unit:         reading.Unit,
				Threshold:    threshold,
				Severity:     rule.Severity,
				Message:      message,
				Timestamp:    ts,
				CreatedAt:    time.Now().UTC(),
				Acknowledged: false,
				NodeID:       reading.NodeID,
				QualityCode:  qc,
				Source:       src,
			})
		}
	}

	return triggered
}
