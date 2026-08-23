package media

import (
	"bytes"
	"encoding/binary"
	"hash/fnv"
	"io"
	"math"
	"net/http"
	"time"
)

// SyntheticWAV produces a small deterministic PCM stream for local QA. It does
// not contain copied or third-party audio and is safe to regenerate on demand.
func SyntheticWAV(key string, durationSeconds int) []byte {
	if durationSeconds < 1 {
		durationSeconds = 1
	}
	if durationSeconds > 600 {
		durationSeconds = 600
	}
	const sampleRate = 22050
	samples := sampleRate * durationSeconds
	dataSize := samples * 2
	buffer := bytes.NewBuffer(make([]byte, 0, 44+dataSize))
	buffer.WriteString("RIFF")
	_ = binary.Write(buffer, binary.LittleEndian, uint32(36+dataSize))
	buffer.WriteString("WAVEfmt ")
	_ = binary.Write(buffer, binary.LittleEndian, uint32(16))
	_ = binary.Write(buffer, binary.LittleEndian, uint16(1))
	_ = binary.Write(buffer, binary.LittleEndian, uint16(1))
	_ = binary.Write(buffer, binary.LittleEndian, uint32(sampleRate))
	_ = binary.Write(buffer, binary.LittleEndian, uint32(sampleRate*2))
	_ = binary.Write(buffer, binary.LittleEndian, uint16(2))
	_ = binary.Write(buffer, binary.LittleEndian, uint16(16))
	buffer.WriteString("data")
	_ = binary.Write(buffer, binary.LittleEndian, uint32(dataSize))
	hash := fnv.New32a()
	_, _ = io.WriteString(hash, key)
	frequency := 220.0 + float64(hash.Sum32()%220)
	for index := 0; index < samples; index++ {
		value := int16(math.Sin(2*math.Pi*frequency*float64(index)/sampleRate) * 5000)
		_ = binary.Write(buffer, binary.LittleEndian, value)
	}
	return buffer.Bytes()
}

func ServeWAV(writer http.ResponseWriter, request *http.Request, key string, durationSeconds int) {
	data := SyntheticWAV(key, durationSeconds)
	writer.Header().Set("Content-Type", "audio/wav")
	writer.Header().Set("Content-Disposition", "inline; filename=synthetic-track.wav")
	writer.Header().Set("Cache-Control", "public, max-age=3600")
	http.ServeContent(writer, request, "synthetic-track.wav", time.Unix(0, 0), bytes.NewReader(data))
}
