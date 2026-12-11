package runner

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"
)

const defaultInterval = 30 * time.Second

// Job is a unit of work executed by Runner.
type Job func(context.Context) error

// ErrorHandler is invoked when a job fails during a periodic Run tick.
type ErrorHandler func(jobName string, err error)

// Option configures a Runner instance.
type Option func(*Runner)

// WithErrorHandler registers a callback notified whenever a job fails during Run.
func WithErrorHandler(handler ErrorHandler) Option {
	return func(r *Runner) {
		r.onError = handler
	}
}

// Runner executes registered jobs sequentially once or on a periodic interval.
type Runner struct {
	jobs    map[string]Job
	onError ErrorHandler
}

// New constructs a Runner with optional configuration.
func New(opts ...Option) *Runner {
	r := &Runner{jobs: map[string]Job{}}
	for _, opt := range opts {
		if opt != nil {
			opt(r)
		}
	}
	return r
}

// Register adds a named job to the runner.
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

func (r *Runner) sortedJobNames() []string {
	names := make([]string, 0, len(r.jobs))
	for name := range r.jobs {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

// RunOnce executes every registered job once in sorted name order and returns a joined error if any fails.
func (r *Runner) RunOnce(ctx context.Context) error {
	var errs []error
	for _, name := range r.sortedJobNames() {
		if err := r.jobs[name](ctx); err != nil {
			errs = append(errs, fmt.Errorf("run %s: %w", name, err))
		}
	}
	return errors.Join(errs...)
}

func (r *Runner) runTick(ctx context.Context) {
	for _, name := range r.sortedJobNames() {
		if err := r.jobs[name](ctx); err != nil && r.onError != nil {
			r.onError(name, err)
		}
	}
}

// Run executes registered jobs immediately and on each interval tick until ctx is canceled.
// Transient job errors are reported to the configured ErrorHandler without aborting the loop.
func (r *Runner) Run(ctx context.Context, interval time.Duration) error {
	if interval <= 0 {
		interval = defaultInterval
	}
	r.runTick(ctx)
	if err := ctx.Err(); err != nil {
		return err
	}

	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			r.runTick(ctx)
		}
	}
}
