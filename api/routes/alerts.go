package routes

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

func MountAlerts(r chi.Router, coll *mongo.Collection) {
	r.Get("/api/alerts", func(w http.ResponseWriter, r *http.Request) {
		filter := bson.M{}

		if sev := r.URL.Query().Get("severity"); sev != "" {
			filter["severity"] = sev
		}
		if ack := r.URL.Query().Get("acknowledged"); ack != "" {
			filter["acknowledged"] = ack == "true"
		}

		limit := 20
		if l := r.URL.Query().Get("limit"); l != "" {
			if n, err := strconv.Atoi(l); err == nil {
				limit = n
			}
		}

		opts := options.Find().SetSort(bson.D{{Key: "timestamp", Value: -1}}).SetLimit(int64(limit))
		cursor, err := coll.Find(r.Context(), filter, opts)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "MongoDB read error"})
			return
		}
		defer cursor.Close(r.Context())

		var results []bson.M
		if err := cursor.All(r.Context(), &results); err != nil {
			writeJSON(w, 500, map[string]string{"error": "MongoDB read error"})
			return
		}

		alerts := make([]map[string]interface{}, 0, len(results))
		for _, doc := range results {
			alerts = append(alerts, serializeDoc(doc))
		}

		writeJSON(w, 200, map[string]interface{}{
			"data":  alerts,
			"count": len(alerts),
		})
	})

	r.Patch("/api/alerts/{alertId}/ack", func(w http.ResponseWriter, r *http.Request) {
		alertID := chi.URLParam(r, "alertId")
		oid, err := bson.ObjectIDFromHex(alertID)
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid alert ID"})
			return
		}

		result, err := coll.UpdateOne(r.Context(),
			bson.M{"_id": oid},
			bson.M{"$set": bson.M{
				"acknowledged":   true,
				"acknowledgedAt": time.Now().UTC(),
			}},
		)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "MongoDB update error"})
			return
		}
		if result.MatchedCount == 0 {
			writeJSON(w, 404, map[string]string{"error": "Alert not found"})
			return
		}

		writeJSON(w, 200, map[string]interface{}{
			"success": true,
			"message": "Alert acknowledged",
		})
	})

	r.Patch("/api/alerts/{alertId}/shelve", func(w http.ResponseWriter, r *http.Request) {
		alertID := chi.URLParam(r, "alertId")
		oid, err := bson.ObjectIDFromHex(alertID)
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid alert ID"})
			return
		}

		var body struct {
			Minutes int `json:"minutes"`
		}
		body.Minutes = 30
		json.NewDecoder(r.Body).Decode(&body)
		if body.Minutes <= 0 {
			body.Minutes = 30
		}

		now := time.Now().UTC()
		shelvedUntil := now.Add(time.Duration(body.Minutes) * time.Minute)

		result, err := coll.UpdateOne(r.Context(),
			bson.M{"_id": oid},
			bson.M{"$set": bson.M{
				"shelved":      true,
				"shelvedUntil": shelvedUntil,
				"shelvedAt":    now,
			}},
		)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "MongoDB update error"})
			return
		}
		if result.MatchedCount == 0 {
			writeJSON(w, 404, map[string]string{"error": "Alert not found"})
			return
		}

		writeJSON(w, 200, map[string]interface{}{
			"success": true,
			"message": "Alert shelved until " + shelvedUntil.Format(time.RFC3339),
		})
	})
}
