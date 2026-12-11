package runner

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

func TestRunnerRunsJobsInOrder(t *testing.T) {
	runner := New()
	order := make([]string, 0, 2)
	if err := runner.Register("b", func(context.Context) error { order = append(order, "b"); return nil }); err != nil {
		t.Fatal(err)
	}
	if err := runner.Register("a", func(context.Context) error { order = append(order, "a"); return nil }); err != nil {
		t.Fatal(err)
	}
	if err := runner.RunOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(order) != 2 || order[0] != "a" || order[1] != "b" {
		t.Fatalf("order = %#v", order)
	}
}

func TestRunner_SurvivesTransientErrorInLoop(t *testing.T) {
	transientErr := errors.New("temporary upstream failure")

	t.Run("RunOnce returns error immediately on failure", func(t *testing.T) {
		r := New()
		if err := r.Register("publish-due", func(context.Context) error {
			return transientErr
		}); err != nil {
			t.Fatal(err)
		}
		err := r.RunOnce(context.Background())
		if !errors.Is(err, transientErr) {
			t.Fatalf("RunOnce error = %v, want %v", err, transientErr)
		}
	})

	t.Run("Run survives error on first call, runs subsequent ticks, and exits cleanly on cancel", func(t *testing.T) {
		var errorCalls atomic.Int32
		r := New(WithErrorHandler(func(jobName string, err error) {
			if jobName == "flaky" && errors.Is(err, transientErr) {
				errorCalls.Add(1)
			}
		}))

		var calls atomic.Int32
		var healthyCalls atomic.Int32
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()

		if err := r.Register("flaky", func(context.Context) error {
			n := calls.Add(1)
			if n == 1 {
				return transientErr
			}
			if n >= 2 {
				cancel()
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		if err := r.Register("healthy", func(context.Context) error {
			healthyCalls.Add(1)
			return nil
		}); err != nil {
			t.Fatal(err)
		}

		err := r.Run(ctx, 10*time.Millisecond)
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("Run error = %v, want context.Canceled", err)
		}
		if got := calls.Load(); got < 2 {
			t.Fatalf("flaky job calls = %d, want >= 2", got)
		}
		if got := errorCalls.Load(); got != 1 {
			t.Fatalf("error handler calls = %d, want 1", got)
		}
		if got := healthyCalls.Load(); got < 2 {
			t.Fatalf("healthy job calls = %d, want >= 2", got)
		}
	})
}
