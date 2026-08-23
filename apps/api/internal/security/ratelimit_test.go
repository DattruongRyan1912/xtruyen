package security

import (
	"context"
	"testing"
	"time"
)

func TestMemoryLimiterBoundsRequests(t *testing.T) {
	limiter := NewMemoryLimiter()
	ctx := context.Background()
	if allowed, _ := limiter.Allow(ctx, "test", 2, time.Minute); !allowed {
		t.Fatal("first request was denied")
	}
	if allowed, _ := limiter.Allow(ctx, "test", 2, time.Minute); !allowed {
		t.Fatal("second request was denied")
	}
	if allowed, _ := limiter.Allow(ctx, "test", 2, time.Minute); allowed {
		t.Fatal("third request was allowed")
	}
}
