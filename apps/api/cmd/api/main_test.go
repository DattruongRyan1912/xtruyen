package main

import (
	"os"
	"os/exec"
	"testing"
)

func mapLookup(values map[string]string) func(string) (string, bool) {
	return func(key string) (string, bool) {
		val, ok := values[key]
		return val, ok
	}
}

func TestLoadRuntimeConfig(t *testing.T) {
	t.Run("accepts multi-origin CSV and valid cookie domain", func(t *testing.T) {
		cfg, err := loadRuntimeConfig(mapLookup(map[string]string{
			"APP_ENV":       "production",
			"HTTP_ADDR":     ":6080",
			"CORS_ORIGIN":   "https://novellathai.com, https://admin.novellathai.com",
			"COOKIE_DOMAIN": ".novellathai.com",
		}))
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if cfg.Addr != ":6080" || cfg.AppEnv != "production" || cfg.CookieDomain != "novellathai.com" {
			t.Fatalf("unexpected config: %+v", cfg)
		}
	})

	t.Run("defaults cookie domain to empty host-only and wave2 defaults", func(t *testing.T) {
		cfg, err := loadRuntimeConfig(mapLookup(map[string]string{}))
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if cfg.CookieDomain != "" {
			t.Fatalf("expected empty CookieDomain, got %q", cfg.CookieDomain)
		}
		if cfg.CORSOrigin != "http://localhost:3000" {
			t.Fatalf("expected dev default CORSOrigin, got %q", cfg.CORSOrigin)
		}
		if cfg.CoversDir != "data/covers" {
			t.Fatalf("expected default CoversDir=data/covers, got %q", cfg.CoversDir)
		}
		if cfg.AudioDir != "data/audio" {
			t.Fatalf("expected default AudioDir=data/audio, got %q", cfg.AudioDir)
		}
		if cfg.TTSFallbackWAV {
			t.Fatal("expected TTSFallbackWAV=false by default")
		}
	})

	t.Run("loads wave2 env overrides", func(t *testing.T) {
		cfg, err := loadRuntimeConfig(mapLookup(map[string]string{
			"COVERS_DIR":            "/var/lib/xtruyen/covers",
			"AUDIO_DIR":             "/var/lib/xtruyen/audio",
			"WORKER_INTERNAL_TOKEN": "internal-secret-123",
			"TTS_FALLBACK_WAV":      "true",
		}))
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if cfg.CoversDir != "/var/lib/xtruyen/covers" || cfg.AudioDir != "/var/lib/xtruyen/audio" || cfg.WorkerInternalToken != "internal-secret-123" || !cfg.TTSFallbackWAV {
			t.Fatalf("unexpected wave2 config: %+v", cfg)
		}
	})

	t.Run("rejects wildcard and malformed CORS_ORIGIN", func(t *testing.T) {
		for _, cors := range []string{"*", "https://novellathai.com,*", "null", "https://*.novellathai.com", "https://novellathai.com/path", "https://user:pw@novellathai.com"} {
			if _, err := loadRuntimeConfig(mapLookup(map[string]string{
				"APP_ENV":     "production",
				"CORS_ORIGIN": cors,
			})); err == nil {
				t.Fatalf("expected error for CORS_ORIGIN=%q", cors)
			}
		}
	})

	t.Run("rejects invalid COOKIE_DOMAIN", func(t *testing.T) {
		for _, dom := range []string{"http://novellathai.com", "novellathai.com:8080", "novellathai.com/path", "*.novellathai.com", "bad domain", "novellathai.com\r\n"} {
			if _, err := loadRuntimeConfig(mapLookup(map[string]string{
				"CORS_ORIGIN":   "https://novellathai.com",
				"COOKIE_DOMAIN": dom,
			})); err == nil {
				t.Fatalf("expected error for COOKIE_DOMAIN=%q", dom)
			}
		}
	})
}

func TestMainFailsFastOnInvalidStartupEnv(t *testing.T) {
	if os.Getenv("XTRUYEN_TEST_MAIN_SUBPROCESS") == "1" {
		main()
		return
	}

	cases := []struct {
		name string
		env  []string
	}{
		{
			name: "wildcard CORS_ORIGIN",
			env:  []string{"APP_ENV=production", "CORS_ORIGIN=*", "XTRUYEN_STORAGE=memory"},
		},
		{
			name: "invalid COOKIE_DOMAIN",
			env:  []string{"APP_ENV=test", "CORS_ORIGIN=http://localhost:6300", "COOKIE_DOMAIN=http://localhost:6300", "XTRUYEN_STORAGE=memory"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cmd := exec.Command(os.Args[0], "-test.run=TestMainFailsFastOnInvalidStartupEnv")
			cmd.Env = append(os.Environ(), append(tc.env, "XTRUYEN_TEST_MAIN_SUBPROCESS=1")...)
			err := cmd.Run()
			if err == nil {
				t.Fatalf("expected non-zero exit for %s", tc.name)
			}
		})
	}
}
