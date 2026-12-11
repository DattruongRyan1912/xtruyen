package media

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const MaxAudioUploadBytes = 50 << 20

var (
	ErrInvalidAudio  = errors.New("invalid audio file")
	ErrAudioTooLarge = errors.New("audio file exceeds maximum size")
)

type AudioMetadata struct {
	MimeType        string
	Ext             string
	ByteSize        int64
	ChecksumSHA256  string
	DurationSeconds int
}

type AudioStorage struct {
	Dir string
}

func NewAudioStorage(dir string) *AudioStorage {
	if strings.TrimSpace(dir) == "" {
		dir = filepath.Join(FindRepoRoot(), "data", "audio")
	} else if !filepath.IsAbs(dir) {
		dir = filepath.Join(FindRepoRoot(), dir)
	}
	return &AudioStorage{Dir: dir}
}

func ValidateAudio(data []byte) (AudioMetadata, error) {
	if len(data) == 0 {
		return AudioMetadata{}, fmt.Errorf("%w: empty payload", ErrInvalidAudio)
	}
	if len(data) > MaxAudioUploadBytes {
		return AudioMetadata{}, fmt.Errorf("%w: %d > %d", ErrAudioTooLarge, len(data), MaxAudioUploadBytes)
	}

	var mimeType, ext string
	durationSeconds := 0

	switch {
	case isWAV(data):
		mimeType, ext = "audio/wav", "wav"
		durationSeconds = estimateWAVDuration(data)
	case isMP3(data):
		mimeType, ext = "audio/mpeg", "mp3"
		durationSeconds = max(1, len(data)/16000)
	default:
		return AudioMetadata{}, fmt.Errorf("%w: unsupported audio format", ErrInvalidAudio)
	}

	sum := sha256.Sum256(data)
	return AudioMetadata{
		MimeType:        mimeType,
		Ext:             ext,
		ByteSize:        int64(len(data)),
		ChecksumSHA256:  hex.EncodeToString(sum[:]),
		DurationSeconds: durationSeconds,
	}, nil
}

func isWAV(data []byte) bool {
	return len(data) >= 12 && bytes.Equal(data[0:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WAVE"))
}

func isMP3(data []byte) bool {
	// ID3v2 header
	if len(data) >= 10 && bytes.Equal(data[0:3], []byte("ID3")) && data[3] < 0xFF && data[4] < 0xFF &&
		data[6] < 0x80 && data[7] < 0x80 && data[8] < 0x80 && data[9] < 0x80 {
		return true
	}
	// Raw MPEG audio frame sync
	if len(data) >= 4 && data[0] == 0xFF && (data[1]&0xE0) == 0xE0 {
		versionBits := (data[1] >> 3) & 0x03
		layerBits := (data[1] >> 1) & 0x03
		bitrateIdx := (data[2] >> 4) & 0x0F
		sampleRateIdx := (data[2] >> 2) & 0x03
		if versionBits != 1 && layerBits != 0 && bitrateIdx != 0x0F && sampleRateIdx != 0x03 {
			return true
		}
	}
	return false
}

func estimateWAVDuration(data []byte) int {
	var byteRate uint32
	var dataSize uint32
	offset := 12
	for offset+8 <= len(data) {
		chunkID := string(data[offset : offset+4])
		chunkSize := binary.LittleEndian.Uint32(data[offset+4 : offset+8])
		payloadStart := offset + 8
		payloadEnd := payloadStart + int(chunkSize)
		if payloadStart > len(data) {
			break
		}
		if chunkID == "fmt " && len(data) >= payloadStart+12 {
			byteRate = binary.LittleEndian.Uint32(data[payloadStart+8 : payloadStart+12])
		} else if chunkID == "data" {
			dataSize = chunkSize
		}
		next := payloadEnd + int(chunkSize&1)
		if next <= offset || next > len(data) {
			break
		}
		offset = next
	}
	if byteRate > 0 && dataSize > 0 {
		secs := int((uint64(dataSize) + uint64(byteRate)/2) / uint64(byteRate))
		if secs < 1 {
			return 1
		}
		return secs
	}
	return 1
}

func (s *AudioStorage) SaveUpload(storySlug, chapterSlug string, data []byte) (string, string, AudioMetadata, error) {
	meta, err := ValidateAudio(data)
	if err != nil {
		return "", "", AudioMetadata{}, err
	}
	storageKey := filepath.ToSlash(filepath.Join("uploads", sanitize(storySlug), sanitize(chapterSlug)+"-"+meta.ChecksumSHA256[:12]+"."+meta.Ext))
	absPath, err := s.ResolveKey(storageKey)
	if err != nil {
		return "", "", AudioMetadata{}, err
	}
	if err := os.MkdirAll(filepath.Dir(absPath), 0o755); err != nil {
		return "", "", AudioMetadata{}, fmt.Errorf("create audio dir: %w", err)
	}
	if err := writeAtomic(absPath, data); err != nil {
		return "", "", AudioMetadata{}, fmt.Errorf("save audio file: %w", err)
	}
	return storageKey, absPath, meta, nil
}

func (s *AudioStorage) SaveTTSFallbackWAV(storySlug, chapterSlug, voice string, durationSeconds int) (string, string, AudioMetadata, error) {
	if durationSeconds < 1 {
		durationSeconds = 1
	}
	data := SyntheticWAV(storySlug+":"+chapterSlug+":"+voice, durationSeconds)
	sum := sha256.Sum256(data)
	checksum := hex.EncodeToString(sum[:])
	storageKey := filepath.ToSlash(filepath.Join("tts", sanitize(storySlug), sanitize(chapterSlug)+"-"+checksum[:12]+".wav"))
	absPath, err := s.ResolveKey(storageKey)
	if err != nil {
		return "", "", AudioMetadata{}, err
	}
	if err := os.MkdirAll(filepath.Dir(absPath), 0o755); err != nil {
		return "", "", AudioMetadata{}, fmt.Errorf("create audio dir: %w", err)
	}
	if err := writeAtomic(absPath, data); err != nil {
		return "", "", AudioMetadata{}, fmt.Errorf("save tts wav fallback: %w", err)
	}
	return storageKey, absPath, AudioMetadata{
		MimeType:        "audio/wav",
		Ext:             "wav",
		ByteSize:        int64(len(data)),
		ChecksumSHA256:  checksum,
		DurationSeconds: durationSeconds,
	}, nil
}

func (s *AudioStorage) ResolveKey(storageKey string) (string, error) {
	if storageKey == "" || strings.ContainsRune(storageKey, 0) || strings.Contains(storageKey, `\`) || strings.HasPrefix(storageKey, "/") {
		return "", fmt.Errorf("%w: invalid storage key", ErrInvalidAudio)
	}
	cleaned := filepath.Clean(filepath.FromSlash(storageKey))
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) || filepath.IsAbs(cleaned) {
		return "", fmt.Errorf("%w: invalid storage key", ErrInvalidAudio)
	}
	absDir, err := filepath.Abs(s.Dir)
	if err != nil {
		return "", err
	}
	absTarget, err := filepath.Abs(filepath.Join(absDir, cleaned))
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(absDir, absTarget)
	if err != nil || rel == "." || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", fmt.Errorf("%w: storage key escapes audio dir", ErrInvalidAudio)
	}
	if realDir, err := filepath.EvalSymlinks(absDir); err == nil {
		if realTarget, err := filepath.EvalSymlinks(absTarget); err == nil {
			if realRel, err := filepath.Rel(realDir, realTarget); err != nil || realRel == "." || strings.HasPrefix(realRel, "..") || filepath.IsAbs(realRel) {
				return "", fmt.Errorf("%w: symlink escapes audio dir", ErrInvalidAudio)
			}
		}
	}
	return absTarget, nil
}

func ServeAudioFile(writer http.ResponseWriter, request *http.Request, absPath, mimeType, downloadName string) error {
	file, err := os.Open(absPath)
	if err != nil {
		return err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		return os.ErrNotExist
	}
	if mimeType == "" {
		mimeType = "audio/mpeg"
	}
	if downloadName == "" {
		downloadName = filepath.Base(absPath)
	}
	writer.Header().Set("Content-Type", mimeType)
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	writer.Header().Set("Content-Disposition", "inline; filename="+sanitize(downloadName))
	writer.Header().Set("Accept-Ranges", "bytes")
	writer.Header().Set("Cache-Control", "public, max-age=3600")
	writer.Header().Set("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length, Content-Type")
	http.ServeContent(writer, request, downloadName, info.ModTime(), file)
	return nil
}
