package main

import (
	"bytes"
	"log/slog"
	"os"
	"os/exec"
	"strings"
	"testing"
)

func mapLookup(values map[string]string) func(string) (string, bool) {
	return func(key string) (string, bool) {
		val, ok := values[key]
		return val, ok
	}
}

func TestValidateFixtureConfigSafetyGuards(t *testing.T) {
	validEnv := map[string]string{
		"APP_ENV":                "test",
		"DATABASE_URL":           "postgres://xtruyen:secret_e2e_pw@127.0.0.1:15433/novellathai_e2e_wave1?sslmode=disable",
		"WAVE1_FIXTURE_PASSWORD": "e2e-fixture-password",
	}

	t.Run("accepts APP_ENV=test and novellathai_e2e_ database", func(t *testing.T) {
		cfg, err := validateFixtureConfig(mapLookup(validEnv))
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if cfg.DatabaseName != "novellathai_e2e_wave1" {
			t.Fatalf("DatabaseName = %q", cfg.DatabaseName)
		}
	})

	t.Run("refuses non-test APP_ENV", func(t *testing.T) {
		for _, env := range []string{"", "development", "production", "staging"} {
			envMap := map[string]string{
				"APP_ENV":                env,
				"DATABASE_URL":           validEnv["DATABASE_URL"],
				"WAVE1_FIXTURE_PASSWORD": validEnv["WAVE1_FIXTURE_PASSWORD"],
			}
			if _, err := validateFixtureConfig(mapLookup(envMap)); err == nil {
				t.Fatalf("expected refusal for APP_ENV=%q", env)
			}
		}
	})

	t.Run("refuses database name without novellathai_e2e_ prefix", func(t *testing.T) {
		badURLs := []string{
			"",
			"postgres://xtruyen:pw@127.0.0.1:15432/xtruyen?sslmode=disable",
			"postgres://xtruyen:pw@127.0.0.1:15433/novellathai_dev?sslmode=disable",
			"postgres://xtruyen:pw@127.0.0.1:15433/other_e2e_wave1?sslmode=disable",
			"postgres://xtruyen:pw@127.0.0.1:15433/",
			"mysql://xtruyen:pw@127.0.0.1:3306/novellathai_e2e_wave1",
			"://bad-url",
		}
		for _, dbURL := range badURLs {
			envMap := map[string]string{
				"APP_ENV":                "test",
				"DATABASE_URL":           dbURL,
				"WAVE1_FIXTURE_PASSWORD": validEnv["WAVE1_FIXTURE_PASSWORD"],
			}
			if _, err := validateFixtureConfig(mapLookup(envMap)); err == nil {
				t.Fatalf("expected refusal for DATABASE_URL=%q", dbURL)
			}
		}
	})

	t.Run("refuses missing or short fixture password", func(t *testing.T) {
		for _, pw := range []string{"", "short"} {
			envMap := map[string]string{
				"APP_ENV":                "test",
				"DATABASE_URL":           validEnv["DATABASE_URL"],
				"WAVE1_FIXTURE_PASSWORD": pw,
			}
			if _, err := validateFixtureConfig(mapLookup(envMap)); err == nil {
				t.Fatalf("expected refusal for password len=%d", len(pw))
			}
		}
	})

	t.Run("redactDatabaseTarget strips credentials", func(t *testing.T) {
		got := redactDatabaseTarget("postgres://xtruyen:super-secret-password@127.0.0.1:15433/novellathai_e2e_wave1?sslmode=disable")
		if strings.Contains(got, "super-secret-password") || strings.Contains(got, "xtruyen:") {
			t.Fatalf("redaction leaked credentials: %q", got)
		}
		if got != "127.0.0.1:15433/novellathai_e2e_wave1" {
			t.Fatalf("unexpected redacted target: %q", got)
		}
	})
}

func TestBuildFixtureSpecCompleteness(t *testing.T) {
	spec := buildFixtureSpec()

	rolesSeen := map[string]bool{}
	bannedCount := 0
	for _, user := range spec.Users {
		if user.Status == "banned" {
			bannedCount++
		} else {
			rolesSeen[user.Role] = true
		}
	}
	for _, role := range []string{"reader", "editor", "moderator", "admin", "super_admin"} {
		if !rolesSeen[role] {
			t.Fatalf("missing active fixture user for role %q", role)
		}
	}
	if bannedCount != 1 {
		t.Fatalf("bannedCount = %d, want 1", bannedCount)
	}
	if len(spec.PublicStories) < 55 {
		t.Fatalf("public stories = %d, want >= 55", len(spec.PublicStories))
	}
	if len(spec.DraftStories) == 0 || len(spec.HiddenStories) == 0 {
		t.Fatalf("expected draft (%d) and hidden (%d) stories", len(spec.DraftStories), len(spec.HiddenStories))
	}
	for _, story := range spec.PublicStories {
		if len(story.Chapters) < 2 {
			t.Fatalf("story %s has %d chapters, want multiple chapters", story.Slug, len(story.Chapters))
		}
	}
}

func TestRunRefusesBeforeTouchingDatabaseAndLogsNoSecrets(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))

	secretPW := "never-log-this-password"
	err := run(mapLookup(map[string]string{
		"APP_ENV":                "production",
		"DATABASE_URL":           "postgres://xtruyen:db-secret@127.0.0.1:15433/novellathai_e2e_wave1?sslmode=disable",
		"WAVE1_FIXTURE_PASSWORD": secretPW,
	}), logger)
	if err == nil {
		t.Fatal("expected error when APP_ENV=production")
	}
	if strings.Contains(buf.String(), secretPW) || strings.Contains(buf.String(), "db-secret") {
		t.Fatalf("logs leaked secret: %s", buf.String())
	}
}

func TestMainExitsNonZeroWhenSafetyGuardFails(t *testing.T) {
	if os.Getenv("WAVE1_SUBPROCESS_MAIN") == "1" {
		main()
		return
	}
	cmd := exec.Command(os.Args[0], "-test.run=TestMainExitsNonZeroWhenSafetyGuardFails")
	cmd.Env = append(os.Environ(),
		"WAVE1_SUBPROCESS_MAIN=1",
		"APP_ENV=development",
		"DATABASE_URL=postgres://xtruyen:secret@127.0.0.1:15432/xtruyen?sslmode=disable",
		"WAVE1_FIXTURE_PASSWORD=test-password-123",
	)
	out, err := cmd.CombinedOutput()
	if err == nil {
		t.Fatalf("expected non-zero exit from main, output=%s", string(out))
	}
	if strings.Contains(string(out), "test-password-123") || strings.Contains(string(out), "secret@") {
		t.Fatalf("subprocess leaked secret in output: %s", string(out))
	}
}
