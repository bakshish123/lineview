package main

import "sync"

// Hub fans messages out to every open stream.
type Hub struct {
	mu      sync.Mutex
	clients map[chan []byte]struct{}
	max     int
}

func newHub(max int) *Hub { return &Hub{clients: map[chan []byte]struct{}{}, max: max} }

// Subscribe returns nil when the hub is full.
func (h *Hub) Subscribe() chan []byte {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.clients) >= h.max {
		return nil
	}
	ch := make(chan []byte, 64)
	h.clients[ch] = struct{}{}
	return ch
}

func (h *Hub) Unsubscribe(ch chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.drop(ch)
}

// Broadcast never blocks. A client that is 64 messages behind (about 16 seconds) is
// disconnected; its browser reconnects and catches up from Last-Event-ID, which is cheaper
// than letting one slow reader hold memory or delay everyone else.
func (h *Hub) Broadcast(msg []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.clients {
		select {
		case ch <- msg:
		default:
			h.drop(ch)
		}
	}
}

func (h *Hub) drop(ch chan []byte) {
	if _, ok := h.clients[ch]; ok {
		delete(h.clients, ch)
		close(ch)
	}
}
