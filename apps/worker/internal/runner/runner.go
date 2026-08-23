package runner

import (
	"context"
	"fmt"
	"sort"
	"time"
)

type Job func(context.Context) error

type Runner struct{ jobs map[string]Job }

func New() *Runner { return &Runner{jobs: map[string]Job{}} }

func (r *Runner) Register(name string, job Job) error {
	if name == "" || job == nil {
		return fmt.Errorf("job name and function are required")
	}
	if _, exists := r.jobs[name]; exists {
		return fmt.Errorf("job %q is already registered", name)
	}
	r.jobs[name] = job
	return nil
}

func (r *Runner) RunOnce(ctx context.Context) error {
	names := make([]string, 0, len(r.jobs))
	for name := range r.jobs {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if err := r.jobs[name](ctx); err != nil {
			return fmt.Errorf("run %s: %w", name, err)
		}
	}
	return nil
}

func (r *Runner) Run(ctx context.Context, interval time.Duration) error {
	if interval <= 0 {
		interval = 5 * time.Minute
	}
	if err := r.RunOnce(ctx); err != nil {
		return err
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			if err := r.RunOnce(ctx); err != nil {
				return err
			}
		}
	}
}
