package media

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type CLI struct {
	Bin  string
	Rate string
}

func rateFlag(rate string) string {
	return "--rate=" + rate
}

func LookCLI() string {
	if value := strings.TrimSpace(os.Getenv("TTS_BIN")); value != "" {
		return value
	}
	root := FindRepoRoot()
	candidates := []string{
		filepath.Join(root, "tools", "edge-tts", "bin", "edge-tts"),
		"tools/edge-tts/bin/edge-tts",
		"edge-tts",
	}
	for _, candidate := range candidates {
		if path, err := exec.LookPath(candidate); err == nil {
			return path
		}
		if filepath.IsAbs(candidate) {
			if _, err := os.Stat(candidate); err == nil {
				return candidate
			}
		}
	}
	return ""
}

func (c CLI) Synthesize(ctx context.Context, voice, text string) ([]byte, error) {
	result, err := c.SynthesizeTimed(ctx, voice, text)
	if err != nil {
		return nil, err
	}
	return result.Audio, nil
}

func (c CLI) SynthesizeTimed(ctx context.Context, voice, text string) (SynthesisResult, error) {
	bin := c.Bin
	if bin == "" {
		bin = LookCLI()
	}
	if bin == "" {
		return SynthesisResult{}, fmt.Errorf("edge-tts is not installed; run python3 -m venv tools/edge-tts && tools/edge-tts/bin/pip install edge-tts")
	}
	rate := c.Rate
	if rate == "" {
		rate = "-10%"
	}
	dir, err := os.MkdirTemp("", "xtruyen-tts-*")
	if err != nil {
		return SynthesisResult{}, fmt.Errorf("tts temp dir: %w", err)
	}
	defer func() { _ = os.RemoveAll(dir) }()
	input := filepath.Join(dir, "speech.txt")
	if err := os.WriteFile(input, []byte(text), 0o644); err != nil {
		return SynthesisResult{}, fmt.Errorf("write tts text: %w", err)
	}
	output := filepath.Join(dir, "speech.mp3")
	subtitles := filepath.Join(dir, "speech.vtt")
	var lastErr error
	for attempt := 1; attempt <= 4; attempt++ {
		_ = os.Remove(output)
		_ = os.Remove(subtitles)
		cmd := exec.CommandContext(ctx, bin, rateFlag(rate), "--voice", voice, "--file", input, "--write-media", output, "--write-subtitles", subtitles)
		stderr, err := cmd.CombinedOutput()
		if err == nil {
			audio, readErr := os.ReadFile(output)
			if readErr != nil {
				return SynthesisResult{}, fmt.Errorf("read tts output: %w", readErr)
			}
			if len(audio) < 32 {
				lastErr = fmt.Errorf("edge-tts returned empty audio")
			} else {
				rawCues, cueErr := os.ReadFile(subtitles)
				if cueErr != nil {
					lastErr = fmt.Errorf("read tts subtitles: %w", cueErr)
				} else if cues, parseErr := parseSubtitles(rawCues); parseErr != nil {
					lastErr = parseErr
				} else {
					return SynthesisResult{Audio: audio, Cues: cues}, nil
				}
			}
		} else {
			lastErr = fmt.Errorf("edge-tts: %w: %s", err, strings.TrimSpace(string(stderr)))
		}
		select {
		case <-ctx.Done():
			return SynthesisResult{}, ctx.Err()
		case <-time.After(time.Duration(attempt*2) * time.Second):
		}
	}
	return SynthesisResult{}, lastErr
}

func parseSubtitles(data []byte) ([]CaptionCue, error) {
	normalized := strings.ReplaceAll(string(data), "\r\n", "\n")
	lines := strings.Split(strings.TrimSpace(normalized), "\n")
	cues := make([]CaptionCue, 0, len(lines)/3)
	for index := 0; index < len(lines); index++ {
		line := strings.TrimSpace(strings.TrimPrefix(lines[index], "\ufeff"))
		if !strings.Contains(line, "-->") {
			continue
		}
		parts := strings.SplitN(line, "-->", 2)
		start, err := parseSubtitleTime(strings.TrimSpace(parts[0]))
		if err != nil {
			return nil, fmt.Errorf("parse subtitle start %q: %w", parts[0], err)
		}
		endToken := strings.Fields(strings.TrimSpace(parts[1]))
		if len(endToken) == 0 {
			return nil, fmt.Errorf("parse subtitle end %q", parts[1])
		}
		end, err := parseSubtitleTime(endToken[0])
		if err != nil {
			return nil, fmt.Errorf("parse subtitle end %q: %w", endToken[0], err)
		}
		textLines := make([]string, 0, 2)
		for index++; index < len(lines); index++ {
			textLine := strings.TrimSpace(lines[index])
			if textLine == "" {
				break
			}
			if strings.Contains(textLine, "-->") {
				index--
				break
			}
			textLines = append(textLines, textLine)
		}
		text := strings.Join(textLines, " ")
		if text != "" && end > start {
			cues = append(cues, CaptionCue{StartSeconds: start, EndSeconds: end, Text: text})
		}
	}
	if len(cues) == 0 {
		return nil, fmt.Errorf("edge-tts returned no subtitle cues")
	}
	return cues, nil
}

func parseSubtitleTime(value string) (float64, error) {
	parts := strings.Split(strings.ReplaceAll(value, ",", "."), ":")
	if len(parts) != 3 {
		return 0, fmt.Errorf("invalid timestamp")
	}
	hours, err := strconv.Atoi(parts[0])
	if err != nil {
		return 0, err
	}
	minutes, err := strconv.Atoi(parts[1])
	if err != nil {
		return 0, err
	}
	seconds, err := strconv.ParseFloat(parts[2], 64)
	if err != nil {
		return 0, err
	}
	return float64(hours*3600+minutes*60) + seconds, nil
}

func FindRepoRoot() string {
	dir, err := os.Getwd()
	if err != nil {
		return "."
	}
	start := dir
	for range 8 {
		if _, err := os.Stat(filepath.Join(dir, "pnpm-workspace.yaml")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return start
}
