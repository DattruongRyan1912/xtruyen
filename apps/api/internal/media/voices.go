package media

import (
	"fmt"
	"regexp"
	"strings"
)

var narrationCleanupPatterns = []struct {
	pattern     *regexp.Regexp
	replacement string
}{
	{regexp.MustCompile(`(?i)Nội dung synthetic phục vụ kiểm thử catalog, reader, audio và trạng thái sản phẩm\.?`), ""},
	{regexp.MustCompile(`(?i)Nội dung chỉ phục vụ kiểm thử[^.]*\.?`), ""},
	{regexp.MustCompile(`(?i)\s*[—-]\s*Dữ liệu(?:\s*[.!?])?`), ""},
	{regexp.MustCompile(`(?i)synthetic`), ""},
	{regexp.MustCompile(`(?i)prototype`), ""},
}

type Voice struct {
	ID       string
	ShortID  string
	Label    string
	Language string
	Sample   string
}

const DefaultVoice = "vi-VN-HoaiMyNeural"

var Voices = []Voice{
	{
		ID:       "vi-VN-HoaiMyNeural",
		ShortID:  "vi-female",
		Label:    "Hoài My · nữ, tiếng Việt",
		Language: "vi",
		Sample:   "Xin chào. Đây là giọng đọc truyện tiếng Việt, chậm rãi và thân thiện. Buổi tối trên triền núi, gió thổi qua rừng thông, mang theo mùi đất ẩm và ánh đèn vàng nơi cuối đường.",
	},
	{
		ID:       "vi-VN-NamMinhNeural",
		ShortID:  "vi-male",
		Label:    "Nam Minh · nam, tiếng Việt",
		Language: "vi",
		Sample:   "Xin chào. Đây là giọng nam đọc truyện, rõ ràng và điềm tĩnh. Người kể chuyện bước trên lối đá, nhớ lại lời hẹn cũ và những chương chưa viết.",
	},
	{
		ID:       "th-TH-PremwadeeNeural",
		ShortID:  "th-female",
		Label:    "Premwadee · หญิง, ไทย",
		Language: "th",
		Sample:   "สวัสดีค่ะ นี่คือเสียงบรรยายเรื่องราวภาษาไทยที่นุ่มนวล เป็นกันเอง และฟังดูเป็นธรรมชาติ เหมาะสำหรับฟังนิยายช้าๆ ในยามค่ำคืน",
	},
	{
		ID:       "zh-CN-XiaoxiaoNeural",
		ShortID:  "zh-female",
		Label:    "晓晓 · 女, 中文",
		Language: "zh",
		Sample:   "你好。这是一段用于小说朗读的中文语音，语气平稳、亲切，适合慢慢听故事，像在灯下翻开新的一章。",
	},
}

func ParseVoice(raw string) (string, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		return DefaultVoice, nil
	}
	for _, voice := range Voices {
		if strings.EqualFold(voice.ID, value) || strings.EqualFold(voice.ShortID, value) {
			return voice.ID, nil
		}
	}
	return "", fmt.Errorf("unsupported voice %q", raw)
}

func FindVoice(id string) (Voice, bool) {
	parsed, err := ParseVoice(id)
	if err != nil {
		return Voice{}, false
	}
	for _, voice := range Voices {
		if voice.ID == parsed {
			return voice, true
		}
	}
	return Voice{}, false
}

func NarrationText(title, content string) string {
	title = narrationCopy(title)
	content = narrationCopy(content)
	switch {
	case title != "" && content != "":
		if strings.HasPrefix(content, title) {
			return content
		}
		return title + ". " + content
	case content != "":
		return content
	default:
		return title
	}
}

func narrationCopy(value string) string {
	for _, cleanup := range narrationCleanupPatterns {
		value = cleanup.pattern.ReplaceAllString(value, cleanup.replacement)
	}
	return strings.Join(strings.Fields(value), " ")
}
