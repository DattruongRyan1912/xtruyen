package ttsqueue

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"hash/fnv"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

const (
	syntheticSampleRate  = 22050
	syntheticMaxDuration = 300
)

// Synthesizer generates audio bytes and reports the integer duration in seconds.
type Synthesizer interface {
	Synthesize(ctx context.Context, provider, voice, format, text string) ([]byte, int, error)
}

// SyntheticSynthesizer generates a deterministic, valid PCM WAV buffer proportional to text length.
type SyntheticSynthesizer struct{}

// Synthesize builds a valid RIFF/WAVE PCM stream with a minimum duration of 1 second.
func (SyntheticSynthesizer) Synthesize(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
	if err := ctx.Err(); err != nil {
		return nil, 0, err
	}

	durationSeconds := estimateDurationSeconds(text, 40, syntheticMaxDuration)
	samples := syntheticSampleRate * durationSeconds
	dataSize := samples * 2

	buf := bytes.NewBuffer(make([]byte, 0, 44+dataSize))
	buf.WriteString("RIFF")
	_ = binary.Write(buf, binary.LittleEndian, uint32(36+dataSize))
	buf.WriteString("WAVEfmt ")
	_ = binary.Write(buf, binary.LittleEndian, uint32(16))
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(buf, binary.LittleEndian, uint32(syntheticSampleRate))
	_ = binary.Write(buf, binary.LittleEndian, uint32(syntheticSampleRate*2))
	_ = binary.Write(buf, binary.LittleEndian, uint16(2))
	_ = binary.Write(buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	_ = binary.Write(buf, binary.LittleEndian, uint32(dataSize))

	hash := fnv.New32a()
	_, _ = io.WriteString(hash, provider+":"+voice+":"+text)
	frequency := 220.0 + float64(hash.Sum32()%220)

	for i := 0; i < samples; i++ {
		if i&2047 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, 0, err
			}
		}
		sample := int16(math.Sin(2*math.Pi*frequency*float64(i)/syntheticSampleRate) * 5000)
		_ = binary.Write(buf, binary.LittleEndian, sample)
	}
	return buf.Bytes(), durationSeconds, nil
}

// EdgeTTSSynthesizer invokes the edge-tts CLI when explicitly configured via TTS_PROVIDERS.
type EdgeTTSSynthesizer struct {
	Bin  string
	Rate string
}

// Synthesize runs edge-tts against a temporary input file and returns MP3 audio bytes.
func (e EdgeTTSSynthesizer) Synthesize(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
	if err := ctx.Err(); err != nil {
		return nil, 0, err
	}
	bin := strings.TrimSpace(e.Bin)
	if bin == "" {
		bin = lookEdgeTTSBin()
	}
	if bin == "" {
		return nil, 0, fmt.Errorf("edge-tts binary not found")
	}
	rate := strings.TrimSpace(e.Rate)
	if rate == "" {
		rate = strings.TrimSpace(os.Getenv("TTS_RATE"))
	}
	if rate == "" {
		rate = "-10%"
	}
	if strings.TrimSpace(voice) == "" {
		voice = "vi-VN-HoaiMyNeural"
	}

	dir, err := os.MkdirTemp("", "xtruyen-worker-tts-*")
	if err != nil {
		return nil, 0, fmt.Errorf("create tts temp dir: %w", err)
	}
	defer func() { _ = os.RemoveAll(dir) }()

	inputPath := filepath.Join(dir, "speech.txt")
	if err := os.WriteFile(inputPath, []byte(text), 0o600); err != nil {
		return nil, 0, fmt.Errorf("write tts input: %w", err)
	}
	outputPath := filepath.Join(dir, "speech.mp3")

	cmd := exec.CommandContext(ctx, bin, "--rate="+rate, "--voice", voice, "--file", inputPath, "--write-media", outputPath)
	out, err := cmd.CombinedOutput()
	if err != nil {
		if ctx.Err() != nil {
			return nil, 0, ctx.Err()
		}
		return nil, 0, fmt.Errorf("edge-tts failed: %w: %s", err, strings.TrimSpace(string(out)))
	}
	audio, err := os.ReadFile(outputPath)
	if err != nil {
		return nil, 0, fmt.Errorf("read edge-tts output: %w", err)
	}
	if len(audio) < 32 {
		return nil, 0, fmt.Errorf("edge-tts produced empty audio")
	}
	return audio, estimateDurationSeconds(text, 15, 3600), nil
}

// RouterSynthesizer dispatches synthesis to the provider-specific Synthesizer.
type RouterSynthesizer struct {
	providers map[string]Synthesizer
}

// NewDefaultSynthesizer creates a RouterSynthesizer wired for synthetic and edge-tts providers.
func NewDefaultSynthesizer() *RouterSynthesizer {
	return &RouterSynthesizer{
		providers: map[string]Synthesizer{
			"synthetic": SyntheticSynthesizer{},
			"edge-tts":  EdgeTTSSynthesizer{},
		},
	}
}

// Synthesize routes synthesis to the requested provider (defaulting empty provider to synthetic).
func (r *RouterSynthesizer) Synthesize(ctx context.Context, provider, voice, format, text string) ([]byte, int, error) {
	key := strings.ToLower(strings.TrimSpace(provider))
	if key == "" {
		key = "synthetic"
	}
	synth, ok := r.providers[key]
	if !ok || synth == nil {
		return nil, 0, fmt.Errorf("unsupported tts provider %q", provider)
	}
	return synth.Synthesize(ctx, key, voice, format, text)
}

// ParseProviders splits a comma-separated TTS_PROVIDERS value, defaulting to ["synthetic"].
func ParseProviders(raw string) []string {
	parts := strings.Split(raw, ",")
	seen := make(map[string]struct{}, len(parts))
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		normalized := strings.ToLower(strings.TrimSpace(part))
		if normalized == "" {
			continue
		}
		if _, exists := seen[normalized]; exists {
			continue
		}
		seen[normalized] = struct{}{}
		out = append(out, normalized)
	}
	if len(out) == 0 {
		return []string{"synthetic"}
	}
	return out
}

func estimateDurationSeconds(text string, charsPerSecond, maxSeconds int) int {
	runes := utf8.RuneCountInString(strings.TrimSpace(text))
	duration := runes / charsPerSecond
	if duration < 1 {
		return 1
	}
	if maxSeconds > 0 && duration > maxSeconds {
		return maxSeconds
	}
	return duration
}

func lookEdgeTTSBin() string {
	if value := strings.TrimSpace(os.Getenv("TTS_BIN")); value != "" {
		return value
	}
	for _, candidate := range []string{"tools/edge-tts/bin/edge-tts", "edge-tts"} {
		if path, err := exec.LookPath(candidate); err == nil {
			return path
		}
	}
	return ""
}
