package routes

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

func MountRules(r chi.Router, coll *mongo.Collection) {
	r.Get("/api/rules", func(w http.ResponseWriter, r *http.Request) {
		opts := options.Find().SetSort(bson.D{{Key: "sensorType", Value: 1}})
		cursor, err := coll.Find(r.Context(), bson.M{}, opts)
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

		rules := make([]map[string]interface{}, 0, len(results))
		for _, doc := range results {
			rules = append(rules, serializeDoc(doc))
		}

		writeJSON(w, 200, map[string]interface{}{
			"data":  rules,
			"count": len(rules),
		})
	})

	r.Post("/api/rules", func(w http.ResponseWriter, r *http.Request) {
		var body map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid JSON"})
			return
		}

		now := time.Now().UTC()
		rule := bson.M{
			"ruleId":     body["ruleId"],
			"name":       body["name"],
			"sensorType": body["sensorType"],
			"condition":  body["condition"],
			"severity":   getStringOr(body, "severity", "warning"),
			"message":    getStringOr(body, "message", ""),
			"enabled":    getBoolOr(body, "enabled", true),
			"createdAt":  now,
			"updatedAt":  now,
		}

		result, err := coll.InsertOne(r.Context(), rule)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "MongoDB write error"})
			return
		}

		rule["_id"] = result.InsertedID
		writeJSON(w, 201, map[string]interface{}{
			"data": serializeDoc(rule),
		})
	})

	r.Put("/api/rules/{ruleId}", func(w http.ResponseWriter, r *http.Request) {
		ruleID := chi.URLParam(r, "ruleId")
		oid, err := bson.ObjectIDFromHex(ruleID)
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid rule ID"})
			return
		}

		var body map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid JSON"})
			return
		}

		delete(body, "_id")
		body["updatedAt"] = time.Now().UTC()

		result, err := coll.UpdateOne(r.Context(),
			bson.M{"_id": oid},
			bson.M{"$set": body},
		)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "MongoDB update error"})
			return
		}
		if result.MatchedCount == 0 {
			writeJSON(w, 404, map[string]string{"error": "Rule not found"})
			return
		}

		writeJSON(w, 200, map[string]interface{}{
			"success": true,
			"message": "Rule updated",
		})
	})

	r.Delete("/api/rules/{ruleId}", func(w http.ResponseWriter, r *http.Request) {
		ruleID := chi.URLParam(r, "ruleId")
		oid, err := bson.ObjectIDFromHex(ruleID)
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": "Invalid rule ID"})
			return
		}

		result, err := coll.DeleteOne(r.Context(), bson.M{"_id": oid})
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": "MongoDB delete error"})
			return
		}
		if result.DeletedCount == 0 {
			writeJSON(w, 404, map[string]string{"error": "Rule not found"})
			return
		}

		writeJSON(w, 200, map[string]interface{}{
			"success": true,
			"message": "Rule deleted",
		})
	})
}

func getStringOr(m map[string]interface{}, key, fallback string) string {
	if v, ok := m[key].(string); ok {
		return v
	}
	return fallback
}

func getBoolOr(m map[string]interface{}, key string, fallback bool) bool {
	if v, ok := m[key].(bool); ok {
		return v
	}
	return fallback
}
