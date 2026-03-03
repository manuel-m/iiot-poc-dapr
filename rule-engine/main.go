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

	"github.com/go-chi/chi/v5"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

var (
	appPort    = envOr("APP_PORT", "3003")
	daprPort   = envOr("DAPR_HTTP_PORT", "3500")
	mongoURL   = envOr("MONGO_URL", "mongodb://localhost:27017")
	mongoDB    = envOr("MONGO_DB", "iiot-alerts")
	pubsubName = "sensor-pubsub"
	alertTopic = "alerts"

	processed       atomic.Int64
	alertsTriggered atomic.Int64
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	ctx := context.Background()

	client, err := mongo.Connect(options.Client().ApplyURI(mongoURL))
	if err != nil {
		log.Fatalf("MongoDB connect error: %v", err)
	}
	defer client.Disconnect(ctx)

	db := client.Database(mongoDB)
	alertsColl := db.Collection("alerts")
	rulesColl := db.Collection("rules")

	// Create indexes
	alertsColl.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "timestamp", Value: -1}},
	})
	alertsColl.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "severity", Value: 1}, {Key: "acknowledged", Value: 1}},
	})

	// Initialize rule loader
	rl := NewRuleLoader(rulesColl, alertsColl)
	if err := rl.LoadRules(ctx); err != nil {
		log.Fatalf("Failed to load rules: %v", err)
	}
	go rl.WatchChanges(ctx)

	log.Printf("Rule Engine started on port %s", appPort)
	log.Printf("  MongoDB: %s/%s", mongoURL, mongoDB)
	log.Printf("  Dapr sidecar: http://localhost:%s", daprPort)
	log.Printf("  Rules loaded: %d", rl.Count())
	log.Printf("--- Rule Engine active, waiting for sensor data ---")

	httpClient := &http.Client{}

	r := chi.NewRouter()

	r.Get("/dapr/subscribe", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode([]map[string]string{
			{
				"pubsubname": pubsubName,
				"topic":      "sensor-data",
				"route":      "/sensor-data",
			},
		})
	})

	r.Post("/sensor-data", func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Data json.RawMessage `json:"data"`
		}
		var reading SensorReading

		raw := json.RawMessage{}
		if err := json.NewDecoder(r.Body).Decode(&raw); err != nil {
			http.Error(w, `{"error":"invalid json"}`, 500)
			return
		}

		if err := json.Unmarshal(raw, &envelope); err == nil && len(envelope.Data) > 0 {
			json.Unmarshal(envelope.Data, &reading)
		} else {
			json.Unmarshal(raw, &reading)
		}

		processed.Add(1)

		rules := rl.GetRulesForSensor(reading.Type)
		if len(rules) == 0 {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]string{"status": "SUCCESS"})
			return
		}

		alerts := Evaluate(&reading, rules)

		for _, alert := range alerts {
			// Write to MongoDB
			if _, err := alertsColl.InsertOne(ctx, alert); err != nil {
				log.Printf("MongoDB insert error: %v", err)
			}

			// Publish to Dapr
			alertPayload := alert.ToJSON()
			daprURL := fmt.Sprintf("http://localhost:%s/v1.0/publish/%s/%s", daprPort, pubsubName, alertTopic)
			body, _ := json.Marshal(alertPayload)
			resp, err := httpClient.Post(daprURL, "application/json", bytes.NewReader(body))
			if err != nil {
				log.Printf("Dapr publish error: %v", err)
			} else {
				resp.Body.Close()
			}

			alertsTriggered.Add(1)
			log.Printf("ALERT [%s]: %s", alert.Severity, alert.Message)
		}

		count := processed.Load()
		if count%30 == 0 {
			log.Printf("Stats: %d evaluated, %d alerts triggered", count, alertsTriggered.Load())
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "SUCCESS"})
	})

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status":      "ok",
			"rulesLoaded": rl.Count(),
			"stats": map[string]int64{
				"processed":        processed.Load(),
				"alerts_triggered": alertsTriggered.Load(),
			},
		})
	})

	addr := fmt.Sprintf(":%s", appPort)
	log.Printf("Listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, r))
}
