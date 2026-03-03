package main

import (
	"encoding/json"
	"log"
	"strings"
	"time"

	mqtt "github.com/eclipse/paho.mqtt.golang"
)

func parseMQTTBrokerURL(url string) string {
	return strings.Replace(url, "mqtt://", "tcp://", 1)
}

func initMQTTCommandHandler(brokerURL string, simInterval int) {
	broker := parseMQTTBrokerURL(brokerURL)

	for {
		opts := mqtt.NewClientOptions().
			AddBroker(broker).
			SetClientID("opcua-server").
			SetAutoReconnect(true)

		client := mqtt.NewClient(opts)
		token := client.Connect()
		token.Wait()
		if token.Error() != nil {
			log.Printf("MQTT connection error: %v — reconnecting in 5s", token.Error())
			time.Sleep(5 * time.Second)
			continue
		}

		log.Printf("MQTT connected to %s", brokerURL)

		client.Subscribe("factory/commands/+", 0, func(c mqtt.Client, msg mqtt.Message) {
			topic := msg.Topic()
			parts := strings.Split(topic, "/")
			if len(parts) < 3 {
				return
			}
			machineID := parts[2]

			var payload struct {
				Command string `json:"command"`
			}
			if err := json.Unmarshal(msg.Payload(), &payload); err != nil {
				log.Printf("Invalid MQTT command payload: %s", msg.Payload())
				return
			}

			success := false
			switch payload.Command {
			case "start":
				success = startMachineSimulation(machineID, simInterval)
			case "stop":
				success = stopMachineSimulation(machineID)
			default:
				log.Printf("Unknown command %q for %s", payload.Command, machineID)
			}

			// Publish status acknowledgment
			status := getMachineState(machineID)
			statusPayload, _ := json.Marshal(map[string]interface{}{
				"machineId": machineID,
				"status":    status,
				"success":   success,
				"timestamp": time.Now().UTC().Format(time.RFC3339Nano),
			})
			client.Publish("factory/status/"+machineID, 0, false, statusPayload)
		})

		log.Printf("Subscribed to factory/commands/+")

		// Block until connection is lost
		for client.IsConnected() {
			time.Sleep(1 * time.Second)
		}
		log.Printf("MQTT connection lost — reconnecting in 5s")
		time.Sleep(5 * time.Second)
	}
}
