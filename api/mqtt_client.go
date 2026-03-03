package main

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"
	"sync"

	mqtt "github.com/eclipse/paho.mqtt.golang"
)

var (
	mqttBrokerURL = envOr("MQTT_BROKER_URL", "mqtt://localhost:1883")
	mqttClient    mqtt.Client
	mqttOnce      sync.Once
)

func parseBrokerURL(url string) string {
	// Convert mqtt://host:port to tcp://host:port for paho
	return strings.Replace(url, "mqtt://", "tcp://", 1)
}

func getMQTTClient() mqtt.Client {
	mqttOnce.Do(func() {
		broker := parseBrokerURL(os.Getenv("MQTT_BROKER_URL"))
		if broker == "" {
			broker = "tcp://localhost:1883"
		}
		opts := mqtt.NewClientOptions().AddBroker(broker).SetClientID("api-service")
		mqttClient = mqtt.NewClient(opts)
		if token := mqttClient.Connect(); token.Wait() && token.Error() != nil {
			log.Printf("MQTT connect error: %v", token.Error())
			return
		}
		log.Printf("MQTT connected to %s", broker)
	})
	return mqttClient
}

func publishCommand(machineID, command string) error {
	client := getMQTTClient()
	if client == nil || !client.IsConnected() {
		return fmt.Errorf("MQTT not connected")
	}
	topic := fmt.Sprintf("factory/commands/%s", machineID)
	payload, _ := json.Marshal(map[string]string{"command": command})
	token := client.Publish(topic, 0, false, payload)
	token.Wait()
	return token.Error()
}
