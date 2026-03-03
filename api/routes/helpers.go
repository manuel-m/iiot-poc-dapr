package routes

import (
	"encoding/json"
	"net/http"

	"go.mongodb.org/mongo-driver/v2/bson"
)

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func serializeDoc(doc bson.M) map[string]interface{} {
	result := make(map[string]interface{}, len(doc))
	for k, v := range doc {
		if k == "_id" {
			if oid, ok := v.(bson.ObjectID); ok {
				result["_id"] = oid.Hex()
				continue
			}
		}
		result[k] = v
	}
	return result
}
