package observability

import (
	"fmt"
	"net/http"
	"sync"
	"sync/atomic"
	"time"
)

// Metrics keeps a deliberately small, low-cardinality process snapshot for
// local operations and smoke checks. It never stores URLs, cookies or bodies.
type Metrics struct {
	requests    atomic.Uint64
	errors      atomic.Uint64
	durationNs  atomic.Uint64
	statusMu    sync.RWMutex
	statusCodes map[int]uint64
}

func NewMetrics() *Metrics { return &Metrics{statusCodes: make(map[int]uint64)} }

func (m *Metrics) Observe(status int, duration time.Duration) {
	m.requests.Add(1)
	if status >= http.StatusInternalServerError {
		m.errors.Add(1)
	}
	m.durationNs.Add(uint64(duration))
	m.statusMu.Lock()
	m.statusCodes[status]++
	m.statusMu.Unlock()
}

func (m *Metrics) ServeHTTP(writer http.ResponseWriter) {
	requests := m.requests.Load()
	averageSeconds := float64(m.durationNs.Load()) / float64(time.Second)
	if requests > 0 {
		averageSeconds /= float64(requests)
	}
	m.statusMu.RLock()
	statusCodes := make(map[int]uint64, len(m.statusCodes))
	for status, count := range m.statusCodes {
		statusCodes[status] = count
	}
	m.statusMu.RUnlock()

	writer.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	fmt.Fprintf(writer, "# HELP xtruyen_http_requests_total Total HTTP requests.\n# TYPE xtruyen_http_requests_total counter\nxtruyen_http_requests_total %d\n", requests)
	fmt.Fprintf(writer, "# HELP xtruyen_http_errors_total Total HTTP 5xx responses.\n# TYPE xtruyen_http_errors_total counter\nxtruyen_http_errors_total %d\n", m.errors.Load())
	fmt.Fprintf(writer, "# HELP xtruyen_http_request_duration_seconds_avg Average request duration in seconds.\n# TYPE xtruyen_http_request_duration_seconds_avg gauge\nxtruyen_http_request_duration_seconds_avg %.6f\n", averageSeconds)
	for status, count := range statusCodes {
		fmt.Fprintf(writer, "xtruyen_http_responses_total{status=\"%d\"} %d\n", status, count)
	}
}
