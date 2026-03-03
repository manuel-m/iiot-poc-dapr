package main

import (
	"context"
	"log"
	"sync"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type Condition struct {
	Operator string  `bson:"operator" json:"operator"`
	Value    float64 `bson:"value" json:"value"`
}

type Rule struct {
	RuleID     string    `bson:"ruleId" json:"ruleId"`
	Name       string    `bson:"name" json:"name"`
	SensorType string    `bson:"sensorType" json:"sensorType"`
	Condition  Condition `bson:"condition" json:"condition"`
	Severity   string    `bson:"severity" json:"severity"`
	Message    string    `bson:"message" json:"message"`
	Enabled    bool      `bson:"enabled" json:"enabled"`
}

type RuleLoader struct {
	rulesColl  *mongo.Collection
	alertsColl *mongo.Collection
	mu         sync.RWMutex
	rules      []Rule
}

func NewRuleLoader(rulesColl, alertsColl *mongo.Collection) *RuleLoader {
	return &RuleLoader{
		rulesColl:  rulesColl,
		alertsColl: alertsColl,
	}
}

func (rl *RuleLoader) LoadRules(ctx context.Context) error {
	cursor, err := rl.rulesColl.Find(ctx, bson.M{"enabled": true})
	if err != nil {
		return err
	}
	defer cursor.Close(ctx)

	var rules []Rule
	if err := cursor.All(ctx, &rules); err != nil {
		return err
	}

	rl.mu.Lock()
	rl.rules = rules
	rl.mu.Unlock()

	log.Printf("Rules reloaded: %d active rules", len(rules))
	return nil
}

func (rl *RuleLoader) WatchChanges(ctx context.Context) {
	cs, err := rl.rulesColl.Watch(ctx, mongo.Pipeline{})
	if err != nil {
		log.Printf("Change stream error: %v", err)
		return
	}
	defer cs.Close(ctx)

	for cs.Next(ctx) {
		log.Printf("Rules collection changed — reloading...")
		if err := rl.LoadRules(ctx); err != nil {
			log.Printf("Rule reload error: %v", err)
		}
	}
}

func (rl *RuleLoader) GetRulesForSensor(sensorType string) []Rule {
	rl.mu.RLock()
	defer rl.mu.RUnlock()

	var matching []Rule
	for _, r := range rl.rules {
		if r.SensorType == sensorType {
			matching = append(matching, r)
		}
	}
	return matching
}

func (rl *RuleLoader) Count() int {
	rl.mu.RLock()
	defer rl.mu.RUnlock()
	return len(rl.rules)
}
