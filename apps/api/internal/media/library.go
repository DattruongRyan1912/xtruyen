package media

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/sync/singleflight"
)

type Synthesizer interface {
	Synthesize(ctx context.Context, voice, text string) ([]byte, error)
}

type CaptionCue struct {
	StartSeconds float64 `json:"startSeconds"`
	EndSeconds   float64 `json:"endSeconds"`
	Text         string  `json:"text"`
}

type SynthesisResult struct {
	Audio []byte
	Cues  []CaptionCue
}

type TimedSynthesizer interface {
	SynthesizeTimed(ctx context.Context, voice, text string) (SynthesisResult, error)
}

type Library struct {
	Dir   string
	Synth Synthesizer
	group singleflight.Group
}

func NewLibrary(dir string, synth Synthesizer) *Library {
	if dir == "" {
		dir = filepath.Join(FindRepoRoot(), "data", "audio")
	} else if !filepath.IsAbs(dir) {
		dir = filepath.Join(FindRepoRoot(), dir)
	}
	return &Library{Dir: dir, Synth: synth}
}

func (l *Library) Path(voice, storySlug, chapterSlug, text string) string {
	sum := sha256.Sum256([]byte(voice + "\n" + text))
	hash := hex.EncodeToString(sum[:])[:12]
	return filepath.Join(l.Dir, sanitize(voice), sanitize(storySlug), sanitize(chapterSlug)+"-"+hash+".mp3")
}

func (l *Library) Cached(voice, storySlug, chapterSlug, text string) (string, bool) {
	path := l.Path(voice, storySlug, chapterSlug, text)
	info, err := os.Stat(path)
	return path, err == nil && info.Size() > 32
}

func (l *Library) captionsPath(audioPath string) string {
	return strings.TrimSuffix(audioPath, filepath.Ext(audioPath)) + ".captions.json"
}

func (l *Library) captionsCached(audioPath string) bool {
	info, err := os.Stat(l.captionsPath(audioPath))
	return err == nil && info.Size() > 2
}

func (l *Library) Ensure(ctx context.Context, voice, storySlug, chapterSlug, text string) (string, bool, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return "", false, fmt.Errorf("tts text is empty")
	}
	path, ok := l.Cached(voice, storySlug, chapterSlug, text)
	_, timed := l.Synth.(TimedSynthesizer)
	if ok && (!timed || l.captionsCached(path)) {
		return path, true, nil
	}
	if l.Synth == nil {
		return "", false, fmt.Errorf("tts synthesizer is not configured")
	}
	value, err, _ := l.group.Do(path, func() (any, error) {
		if cachedPath, exists := l.Cached(voice, storySlug, chapterSlug, text); exists && (!timed || l.captionsCached(cachedPath)) {
			return path, nil
		}
		var result SynthesisResult
		if timedSynth, supportsTiming := l.Synth.(TimedSynthesizer); supportsTiming {
			var err error
			result, err = timedSynth.SynthesizeTimed(ctx, voice, text)
			if err != nil {
				return "", err
			}
			if len(result.Cues) == 0 {
				return "", fmt.Errorf("tts synthesizer returned no caption cues")
			}
		} else {
			data, err := l.Synth.Synthesize(ctx, voice, text)
			if err != nil {
				return "", err
			}
			result.Audio = data
		}
		if len(result.Audio) < 32 {
			return "", fmt.Errorf("tts synthesizer returned empty audio")
		}
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return "", fmt.Errorf("create audio dir: %w", err)
		}
		if err := writeAtomic(path, result.Audio); err != nil {
			return "", fmt.Errorf("commit audio file: %w", err)
		}
		if timed {
			encoded, err := json.Marshal(result.Cues)
			if err != nil {
				return "", fmt.Errorf("encode caption cues: %w", err)
			}
			if err := writeAtomic(l.captionsPath(path), encoded); err != nil {
				return "", fmt.Errorf("commit caption cues: %w", err)
			}
		}
		return path, nil
	})
	if err != nil {
		return "", false, err
	}
	return value.(string), false, nil
}

func (l *Library) Captions(ctx context.Context, voice, storySlug, chapterSlug, text string) ([]CaptionCue, bool, error) {
	if _, ok := l.Synth.(TimedSynthesizer); !ok {
		return nil, false, fmt.Errorf("tts synthesizer does not provide caption timing")
	}
	path, cached, err := l.Ensure(ctx, voice, storySlug, chapterSlug, text)
	if err != nil {
		return nil, cached, err
	}
	data, err := os.ReadFile(l.captionsPath(path))
	if err != nil {
		return nil, cached, fmt.Errorf("read caption cues: %w", err)
	}
	var cues []CaptionCue
	if err := json.Unmarshal(data, &cues); err != nil {
		return nil, cached, fmt.Errorf("decode caption cues: %w", err)
	}
	if len(cues) == 0 {
		return nil, cached, fmt.Errorf("caption cues are empty")
	}
	return cues, cached, nil
}

func (l *Library) Serve(writer http.ResponseWriter, request *http.Request, voice, storySlug, chapterSlug, text string) (bool, error) {
	// Keep synthesis independent of the HTTP client so a Cloudflare/proxy
	// timeout does not kill the render. The next play can hit the cache.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	path, cached, err := l.Ensure(ctx, voice, storySlug, chapterSlug, text)
	if err != nil {
		return cached, err
	}
	file, err := os.Open(path)
	if err != nil {
		return cached, fmt.Errorf("open audio file: %w", err)
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return cached, fmt.Errorf("stat audio file: %w", err)
	}
	writer.Header().Set("Content-Type", "audio/mpeg")
	writer.Header().Set("Content-Disposition", "inline; filename="+chapterSlug+".mp3")
	writer.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	writer.Header().Set("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length, Content-Type")
	http.ServeContent(writer, request, chapterSlug+".mp3", info.ModTime(), file)
	return cached, nil
}

func sanitize(value string) string {
	cleaned := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_':
			return r
		default:
			return '-'
		}
	}, value)
	cleaned = strings.Trim(cleaned, "-")
	if cleaned == "" {
		return "item"
	}
	return cleaned
}

func writeAtomic(path string, data []byte) error {
	temp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+"-*.tmp")
	if err != nil {
		return err
	}
	tempPath := temp.Name()
	defer func() { _ = os.Remove(tempPath) }()
	if _, err := temp.Write(data); err != nil {
		_ = temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tempPath, 0o644); err != nil {
		return err
	}
	return os.Rename(tempPath, path)
}
