package media

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const MaxCoverBytes = 5 << 20

var (
	CoverFilenamePattern = regexp.MustCompile(`^[a-f0-9]{16,64}\.(jpg|png|webp)$`)
	ErrInvalidCover      = errors.New("invalid cover image")
	ErrCoverTooLarge     = errors.New("cover image exceeds maximum size")
)

type CoverMetadata struct {
	MimeType       string
	Ext            string
	ByteSize       int64
	ChecksumSHA256 string
	Width          int
	Height         int
}

type CoverStore struct {
	Dir string
}

func NewCoverStore(dir string) *CoverStore {
	if strings.TrimSpace(dir) == "" {
		dir = filepath.Join(FindRepoRoot(), "data", "covers")
	} else if !filepath.IsAbs(dir) {
		dir = filepath.Join(FindRepoRoot(), dir)
	}
	return &CoverStore{Dir: dir}
}

func ValidateCover(data []byte) (CoverMetadata, error) {
	if len(data) == 0 {
		return CoverMetadata{}, fmt.Errorf("%w: empty payload", ErrInvalidCover)
	}
	if len(data) > MaxCoverBytes {
		return CoverMetadata{}, fmt.Errorf("%w: %d > %d", ErrCoverTooLarge, len(data), MaxCoverBytes)
	}

	var mimeType, ext string
	var width, height int

	switch {
	case bytes.HasPrefix(data, []byte{0xFF, 0xD8, 0xFF}):
		cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil || format != "jpeg" {
			return CoverMetadata{}, fmt.Errorf("%w: invalid jpeg", ErrInvalidCover)
		}
		mimeType, ext, width, height = "image/jpeg", "jpg", cfg.Width, cfg.Height

	case bytes.HasPrefix(data, []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}):
		cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil || format != "png" {
			return CoverMetadata{}, fmt.Errorf("%w: invalid png", ErrInvalidCover)
		}
		mimeType, ext, width, height = "image/png", "png", cfg.Width, cfg.Height

	case len(data) >= 20 && string(data[0:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		w, h, err := decodeWebPDimensions(data)
		if err != nil {
			return CoverMetadata{}, fmt.Errorf("%w: %v", ErrInvalidCover, err)
		}
		mimeType, ext, width, height = "image/webp", "webp", w, h

	default:
		return CoverMetadata{}, fmt.Errorf("%w: unsupported image format", ErrInvalidCover)
	}

	if width <= 0 || height <= 0 {
		return CoverMetadata{}, fmt.Errorf("%w: invalid dimensions", ErrInvalidCover)
	}

	sum := sha256.Sum256(data)
	return CoverMetadata{
		MimeType:       mimeType,
		Ext:            ext,
		ByteSize:       int64(len(data)),
		ChecksumSHA256: hex.EncodeToString(sum[:]),
		Width:          width,
		Height:         height,
	}, nil
}

func decodeWebPDimensions(data []byte) (int, int, error) {
	offset := 12
	for offset+8 <= len(data) {
		chunkID := string(data[offset : offset+4])
		chunkSize := int(binary.LittleEndian.Uint32(data[offset+4 : offset+8]))
		payloadStart := offset + 8
		payloadEnd := payloadStart + chunkSize
		if payloadStart > len(data) || payloadEnd > len(data) || chunkSize < 0 {
			return 0, 0, errors.New("truncated webp chunk")
		}
		payload := data[payloadStart:payloadEnd]

		switch chunkID {
		case "VP8X":
			if len(payload) < 10 {
				return 0, 0, errors.New("invalid VP8X chunk")
			}
			w := (int(payload[4]) | int(payload[5])<<8 | int(payload[6])<<16) + 1
			h := (int(payload[7]) | int(payload[8])<<8 | int(payload[9])<<16) + 1
			return w, h, nil
		case "VP8L":
			if len(payload) < 5 || payload[0] != 0x2f {
				return 0, 0, errors.New("invalid VP8L chunk")
			}
			v := binary.LittleEndian.Uint32(payload[1:5])
			w := int(v&0x3FFF) + 1
			h := int((v>>14)&0x3FFF) + 1
			return w, h, nil
		case "VP8 ":
			if len(payload) < 10 || payload[3] != 0x9d || payload[4] != 0x01 || payload[5] != 0x2a {
				return 0, 0, errors.New("invalid VP8 chunk")
			}
			w := int(binary.LittleEndian.Uint16(payload[6:8]) & 0x3FFF)
			h := int(binary.LittleEndian.Uint16(payload[8:10]) & 0x3FFF)
			return w, h, nil
		}

		// Chunks are padded to even byte boundaries.
		nextOffset := payloadEnd + (chunkSize & 1)
		if nextOffset <= offset {
			break
		}
		offset = nextOffset
	}
	return 0, 0, errors.New("webp dimensions not found")
}

func (s *CoverStore) Save(data []byte) (string, CoverMetadata, error) {
	meta, err := ValidateCover(data)
	if err != nil {
		return "", CoverMetadata{}, err
	}
	filename := meta.ChecksumSHA256[:32] + "." + meta.Ext
	targetPath, _, err := s.ResolvePath(filename)
	if err != nil {
		return "", CoverMetadata{}, err
	}
	if err := os.MkdirAll(filepath.Dir(targetPath), 0o755); err != nil {
		return "", CoverMetadata{}, fmt.Errorf("create covers dir: %w", err)
	}
	if err := writeAtomic(targetPath, data); err != nil {
		return "", CoverMetadata{}, fmt.Errorf("save cover file: %w", err)
	}
	return filename, meta, nil
}

func (s *CoverStore) ResolvePath(filename string) (string, string, error) {
	if !CoverFilenamePattern.MatchString(filename) {
		return "", "", fmt.Errorf("%w: invalid filename", ErrInvalidCover)
	}
	absDir, err := filepath.Abs(s.Dir)
	if err != nil {
		return "", "", err
	}
	absTarget, err := filepath.Abs(filepath.Join(absDir, filename))
	if err != nil {
		return "", "", err
	}
	rel, err := filepath.Rel(absDir, absTarget)
	if err != nil || rel == "." || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", "", fmt.Errorf("%w: path escapes covers dir", ErrInvalidCover)
	}
	mimeType := "application/octet-stream"
	switch filepath.Ext(filename) {
	case ".jpg":
		mimeType = "image/jpeg"
	case ".png":
		mimeType = "image/png"
	case ".webp":
		mimeType = "image/webp"
	}
	return absTarget, mimeType, nil
}

func ServeCover(writer http.ResponseWriter, request *http.Request, store *CoverStore, filename string) error {
	if store == nil {
		return os.ErrNotExist
	}
	absPath, mimeType, err := store.ResolvePath(filename)
	if err != nil {
		return err
	}
	file, err := os.Open(absPath)
	if err != nil {
		return err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		return os.ErrNotExist
	}
	writer.Header().Set("Content-Type", mimeType)
	writer.Header().Set("X-Content-Type-Options", "nosniff")
	writer.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(writer, request, filename, info.ModTime(), file)
	return nil
}
