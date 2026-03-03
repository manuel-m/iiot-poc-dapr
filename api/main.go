package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/cors"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"

	"api/routes"
)

var (
	port     = envOr("PORT", "3002")
	mongoURL = envOr("MONGO_URL", "mongodb://localhost:27017")
	mongoDB  = envOr("MONGO_DB", "iiot-alerts")
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	ctx := context.Background()
	startTime := time.Now()

	client, err := mongo.Connect(options.Client().ApplyURI(mongoURL))
	if err != nil {
		log.Fatalf("MongoDB connect error: %v", err)
	}
	defer client.Disconnect(ctx)

	db := client.Database(mongoDB)
	alertsColl := db.Collection("alerts")
	rulesColl := db.Collection("rules")

	log.Printf("API connected to MongoDB (alerts, rules)")

	hub := NewHub()
	go hub.Run()

	r := chi.NewRouter()

	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"*"},
		AllowCredentials: true,
	}))

	// Health
	r.Get("/api/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status": "ok",
			"uptime": time.Since(startTime).Seconds(),
		})
	})

	// WebSocket
	r.Get("/ws", func(w http.ResponseWriter, r *http.Request) {
		ServeWs(hub, w, r)
	})

	// Dapr subscriptions
	r.Get("/dapr/subscribe", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode([]map[string]string{
			{"pubsubname": "sensor-pubsub", "topic": "sensor-data", "route": "/sensor-data"},
			{"pubsubname": "sensor-pubsub", "topic": "alerts", "route": "/alerts-sub"},
		})
	})

	// Dapr pub/sub handlers
	r.Post("/sensor-data", func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Data json.RawMessage `json:"data"`
		}
		raw := json.RawMessage{}
		json.NewDecoder(r.Body).Decode(&raw)

		var data json.RawMessage
		if err := json.Unmarshal(raw, &envelope); err == nil && len(envelope.Data) > 0 {
			data = envelope.Data
		} else {
			data = raw
		}

		hub.Broadcast("sensor:data", data)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "SUCCESS"})
	})

	r.Post("/alerts-sub", func(w http.ResponseWriter, r *http.Request) {
		var envelope struct {
			Data json.RawMessage `json:"data"`
		}
		raw := json.RawMessage{}
		json.NewDecoder(r.Body).Decode(&raw)

		var data json.RawMessage
		if err := json.Unmarshal(raw, &envelope); err == nil && len(envelope.Data) > 0 {
			data = envelope.Data
		} else {
			data = raw
		}

		hub.Broadcast("sensor:alert", data)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "SUCCESS"})
	})

	// Mount route handlers
	routes.MountAlerts(r, alertsColl)
	routes.MountRules(r, rulesColl)
	routes.MountSensors(r)
	routes.MountTags(r)
	routes.MountMachines(r, publishCommand)

	addr := fmt.Sprintf(":%s", port)
	log.Printf("API started on http://localhost:%s", port)
	log.Printf("  REST: http://localhost:%s/api", port)
	log.Printf("  WS:   ws://localhost:%s/ws", port)
	log.Printf("  Dapr pub/sub: sensor-data + alerts topics")
	log.Fatal(http.ListenAndServe(addr, r))
}
