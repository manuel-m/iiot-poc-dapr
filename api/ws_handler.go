package main

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"

	"github.com/gorilla/websocket"
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

type wsClient struct {
	conn *websocket.Conn
	mu   sync.Mutex
}

func (c *wsClient) writeMessage(msgType int, data []byte) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.conn.WriteMessage(msgType, data)
}

type Hub struct {
	mu      sync.RWMutex
	clients map[*wsClient]bool
}

func NewHub() *Hub {
	return &Hub{
		clients: make(map[*wsClient]bool),
	}
}

func (h *Hub) Run() {}

func (h *Hub) Register(c *wsClient) {
	h.mu.Lock()
	h.clients[c] = true
	h.mu.Unlock()
	log.Printf("WS client connected (total: %d)", h.Count())
}

func (h *Hub) Unregister(c *wsClient) {
	h.mu.Lock()
	_, exists := h.clients[c]
	delete(h.clients, c)
	h.mu.Unlock()
	if exists {
		c.conn.Close()
		log.Printf("WS client disconnected (total: %d)", h.Count())
	}
}

func (h *Hub) Count() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clients)
}

func (h *Hub) Broadcast(event string, data json.RawMessage) {
	msg, _ := json.Marshal(map[string]interface{}{
		"event": event,
		"data":  data,
	})

	h.mu.RLock()
	clients := make([]*wsClient, 0, len(h.clients))
	for c := range h.clients {
		clients = append(clients, c)
	}
	h.mu.RUnlock()

	for _, c := range clients {
		go func(client *wsClient) {
			if err := client.writeMessage(websocket.TextMessage, msg); err != nil {
				h.Unregister(client)
			}
		}(c)
	}
}

func ServeWs(hub *Hub, w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("WS upgrade error: %v", err)
		return
	}

	client := &wsClient{conn: conn}
	hub.Register(client)

	// Read loop to handle ping/pong
	go func() {
		defer hub.Unregister(client)
		for {
			_, msg, err := conn.ReadMessage()
			if err != nil {
				break
			}
			var m map[string]interface{}
			if json.Unmarshal(msg, &m) == nil {
				if m["type"] == "ping" {
					pong, _ := json.Marshal(map[string]string{"event": "pong"})
					client.writeMessage(websocket.TextMessage, pong)
				}
			}
		}
	}()
}
