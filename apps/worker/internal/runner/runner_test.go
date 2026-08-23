package runner

import (
	"context"
	"testing"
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
