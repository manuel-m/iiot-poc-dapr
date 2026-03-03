package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

type condition struct {
	Operator string  `bson:"operator"`
	Value    float64 `bson:"value"`
}

type rule struct {
	RuleID     string    `bson:"ruleId"`
	Name       string    `bson:"name"`
	SensorType string    `bson:"sensorType"`
	Condition  condition `bson:"condition"`
	Severity   string    `bson:"severity"`
	Message    string    `bson:"message"`
	Enabled    bool      `bson:"enabled"`
	CreatedAt  time.Time `bson:"createdAt"`
	UpdatedAt  time.Time `bson:"updatedAt"`
}

func main() {
	mongoURL := envOr("MONGO_URL", "mongodb://localhost:27017")
	mongoDB := envOr("MONGO_DB", "iiot-alerts")

	ctx := context.Background()
	client, err := mongo.Connect(options.Client().ApplyURI(mongoURL))
	if err != nil {
		log.Fatalf("MongoDB connect error: %v", err)
	}
	defer client.Disconnect(ctx)

	coll := client.Database(mongoDB).Collection("rules")
	now := time.Now().UTC()

	defaultRules := []rule{
		{
			RuleID:     "rule-temp-high",
			Name:       "High Temperature Alert",
			SensorType: "temperature",
			Condition:  condition{Operator: "gt", Value: 85},
			Severity:   "critical",
			Message:    "Temperature exceeds {threshold} {unit}",
			Enabled:    true,
			CreatedAt:  now,
			UpdatedAt:  now,
		},
		{
			RuleID:     "rule-pressure-high",
			Name:       "High Pressure Alert",
			SensorType: "pressure",
			Condition:  condition{Operator: "gt", Value: 11},
			Severity:   "critical",
			Message:    "Pressure exceeds {threshold} {unit}",
			Enabled:    true,
			CreatedAt:  now,
			UpdatedAt:  now,
		},
		{
			RuleID:     "rule-vibration-high",
			Name:       "High Vibration Alert",
			SensorType: "vibration",
			Condition:  condition{Operator: "gt", Value: 6},
			Severity:   "warning",
			Message:    "Vibration exceeds {threshold} {unit}",
			Enabled:    true,
			CreatedAt:  now,
			UpdatedAt:  now,
		},
	}

	for _, r := range defaultRules {
		_, err := coll.UpdateOne(
			ctx,
			bson.M{"ruleId": r.RuleID},
			bson.M{"$setOnInsert": r},
			options.UpdateOne().SetUpsert(true),
		)
		if err != nil {
			log.Printf("Error seeding %s: %v", r.RuleID, err)
			continue
		}
		fmt.Printf("Seeded: %s (%s)\n", r.RuleID, r.Name)
	}

	fmt.Printf("\nDone. %d default rules seeded.\n", len(defaultRules))
}
