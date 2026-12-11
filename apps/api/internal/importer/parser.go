package importer

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/DattruongRyan1912/xtruyen/apps/api/internal/domain"
)

const (
	MaxImportBytes           = 10 << 20
	MaxEPUBDecompressedBytes = 25 << 20
	MaxImportChapters        = 500
)

var ErrInvalidImportFile = errors.New("invalid import file")

type ParseOptions struct {
	Filename    string
	Format      string
	StorySlug   string
	StoryTitle  string
	AuthorName  string
	Description string
}

type ParsedBatch struct {
	SourceFormat   string
	StorySlug      string
	StoryTitle     string
	AuthorName     string
	Description    string
	ChecksumSHA256 string
	Checksum       string
	Items          []domain.AdminImportPreviewItemInput
}

var (
	reChapterHeading = regexp.MustCompile(`(?i)^(?:#+\s*)?(?:chương|chuong|chapter)\s+(\d+(?:\.\d+)?)(?:\s*[:\-–—.]\s*(.*))?$`)
	reScriptTag      = regexp.MustCompile(`(?is)<script\b[^>]*>.*?</script>`)
	reStyleTag       = regexp.MustCompile(`(?is)<style\b[^>]*>.*?</style>`)
	reTitleTag       = regexp.MustCompile(`(?is)<title\b[^>]*>(.*?)</title>`)
	reHeadingTag     = regexp.MustCompile(`(?is)<h[1-3]\b[^>]*>(.*?)</h[1-3]>`)
	reBlockBreakTag  = regexp.MustCompile(`(?i)</?(?:p|div|br|h[1-6]|li|tr|section|article)\b[^>]*>`)
	reAnyTag         = regexp.MustCompile(`(?s)<[^>]+>`)
)

func Parse(data []byte, opts ParseOptions) (ParsedBatch, error) {
	if len(data) == 0 {
		return ParsedBatch{}, fmt.Errorf("%w: file is empty", ErrInvalidImportFile)
	}
	if len(data) > MaxImportBytes {
		return ParsedBatch{}, fmt.Errorf("%w: file exceeds 10MB limit", ErrInvalidImportFile)
	}

	format, err := resolveFormat(data, opts.Filename, opts.Format)
	if err != nil {
		return ParsedBatch{}, err
	}

	sum := sha256.Sum256(data)
	checksum := hex.EncodeToString(sum[:])

	var batch ParsedBatch
	switch format {
	case "txt":
		batch, err = parseTXT(data, opts)
	case "json":
		batch, err = parseJSON(data, opts)
	case "epub":
		batch, err = parseEPUB(data, opts)
	default:
		return ParsedBatch{}, fmt.Errorf("%w: unsupported format %q", ErrInvalidImportFile, format)
	}
	if err != nil {
		return ParsedBatch{}, err
	}

	batch.SourceFormat = format
	batch.ChecksumSHA256 = checksum
	batch.Checksum = checksum

	if strings.TrimSpace(opts.StoryTitle) != "" {
		batch.StoryTitle = strings.TrimSpace(opts.StoryTitle)
	}
	if strings.TrimSpace(batch.StoryTitle) == "" {
		base := strings.TrimSuffix(filepath.Base(opts.Filename), filepath.Ext(opts.Filename))
		base = strings.TrimSpace(strings.ReplaceAll(base, "-", " "))
		if base == "" {
			base = "Imported Story"
		}
		batch.StoryTitle = base
	}
	if strings.TrimSpace(opts.AuthorName) != "" {
		batch.AuthorName = strings.TrimSpace(opts.AuthorName)
	}
	if strings.TrimSpace(opts.Description) != "" {
		batch.Description = strings.TrimSpace(opts.Description)
	}
	if strings.TrimSpace(opts.StorySlug) != "" {
		batch.StorySlug = domain.SlugifyText(opts.StorySlug)
	} else {
		batch.StorySlug = domain.SlugifyText(batch.StoryTitle)
	}
	if batch.StorySlug == "" {
		return ParsedBatch{}, fmt.Errorf("%w: story slug could not be derived", ErrInvalidImportFile)
	}

	if len(batch.Items) == 0 {
		return ParsedBatch{}, fmt.Errorf("%w: no chapters found in import file", ErrInvalidImportFile)
	}
	if len(batch.Items) > MaxImportChapters {
		return ParsedBatch{}, fmt.Errorf("%w: chapter count %d exceeds %d limit", ErrInvalidImportFile, len(batch.Items), MaxImportChapters)
	}

	return batch, nil
}

func resolveFormat(data []byte, filename, explicit string) (string, error) {
	if f := strings.ToLower(strings.TrimSpace(explicit)); f != "" {
		switch f {
		case "txt", "json", "epub":
			return f, nil
		default:
			return "", fmt.Errorf("%w: format must be txt, json, or epub", ErrInvalidImportFile)
		}
	}
	ext := strings.ToLower(strings.TrimSpace(filepath.Ext(filename)))
	switch ext {
	case ".txt", ".md":
		return "txt", nil
	case ".json":
		return "json", nil
	case ".epub":
		return "epub", nil
	case ".html", ".htm", ".xml", ".svg", ".exe", ".bin":
		return "", fmt.Errorf("%w: unsupported file extension %q", ErrInvalidImportFile, ext)
	}
	if bytes.HasPrefix(data, []byte("PK\x03\x04")) {
		return "epub", nil
	}
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) > 0 && (trimmed[0] == '{' || trimmed[0] == '[') {
		return "json", nil
	}
	return "txt", nil
}

func validateUTF8NoNUL(data []byte) (string, error) {
	if bytes.IndexByte(data, 0) >= 0 {
		return "", fmt.Errorf("%w: NUL bytes are not allowed", ErrInvalidImportFile)
	}
	if !utf8.Valid(data) {
		return "", fmt.Errorf("%w: invalid UTF-8 encoding", ErrInvalidImportFile)
	}
	text := string(data)
	text = strings.TrimPrefix(text, "\uFEFF")
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	return text, nil
}

func parseTXT(data []byte, _ ParseOptions) (ParsedBatch, error) {
	text, err := validateUTF8NoNUL(data)
	if err != nil {
		return ParsedBatch{}, err
	}
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return ParsedBatch{}, fmt.Errorf("%w: text file has no content", ErrInvalidImportFile)
	}

	var out ParsedBatch
	lines := strings.Split(text, "\n")

	type rawChapter struct {
		number float64
		title  string
		lines  []string
	}
	chapters := make([]rawChapter, 0)
	var current *rawChapter
	headerLines := make([]string, 0)

	for _, line := range lines {
		lineTrimmed := strings.TrimSpace(line)
		if match := reChapterHeading.FindStringSubmatch(lineTrimmed); match != nil {
			if current != nil {
				chapters = append(chapters, *current)
			}
			num, parseErr := strconv.ParseFloat(match[1], 64)
			if parseErr != nil || num <= 0 {
				num = float64(len(chapters) + 1)
			}
			title := lineTrimmed
			if strings.HasPrefix(title, "#") {
				title = strings.TrimSpace(strings.TrimLeft(title, "#"))
			}
			current = &rawChapter{
				number: num,
				title:  title,
				lines:  make([]string, 0),
			}
			continue
		}
		if current == nil {
			headerLines = append(headerLines, line)
		} else {
			current.lines = append(current.lines, line)
		}
	}
	if current != nil {
		chapters = append(chapters, *current)
	}

	// Extract optional metadata from header lines before first chapter
	var bodyFallback []string
	for _, h := range headerLines {
		ht := strings.TrimSpace(h)
		if ht == "" {
			continue
		}
		lower := strings.ToLower(ht)
		switch {
		case strings.HasPrefix(lower, "title:"):
			out.StoryTitle = strings.TrimSpace(ht[len("title:"):])
		case strings.HasPrefix(lower, "story:"):
			out.StoryTitle = strings.TrimSpace(ht[len("story:"):])
		case strings.HasPrefix(lower, "author:"):
			out.AuthorName = strings.TrimSpace(ht[len("author:"):])
		case strings.HasPrefix(lower, "description:"):
			out.Description = strings.TrimSpace(ht[len("description:"):])
		default:
			bodyFallback = append(bodyFallback, h)
		}
	}

	if len(chapters) == 0 {
		body := strings.TrimSpace(strings.Join(bodyFallback, "\n"))
		if body == "" {
			body = trimmed
		}
		chapters = append(chapters, rawChapter{
			number: 1,
			title:  "Chương 1",
			lines:  []string{body},
		})
	}

	usedNumbers := make(map[float64]bool, len(chapters))
	usedSlugs := make(map[string]bool, len(chapters))
	items := make([]domain.AdminImportPreviewItemInput, 0, len(chapters))
	seq := 1
	for _, ch := range chapters {
		body := strings.TrimSpace(strings.Join(ch.lines, "\n"))
		if body == "" {
			continue
		}
		num := ch.number
		for num <= 0 || usedNumbers[num] {
			num = float64(seq)
			if usedNumbers[num] {
				num += 0.01
			}
		}
		usedNumbers[num] = true

		slug := chapterSlugFromNumber(num)
		for usedSlugs[slug] {
			slug = fmt.Sprintf("%s-%d", slug, seq)
		}
		usedSlugs[slug] = true

		items = append(items, buildImportItem(seq, num, slug, ch.title, body))
		seq++
		if len(items) > MaxImportChapters {
			return ParsedBatch{}, fmt.Errorf("%w: chapter count exceeds %d limit", ErrInvalidImportFile, MaxImportChapters)
		}
	}

	out.Items = items
	return out, nil
}

type jsonBatchPayload struct {
	StorySlug   string               `json:"storySlug"`
	StoryTitle  string               `json:"storyTitle"`
	Title       string               `json:"title"`
	AuthorName  string               `json:"authorName"`
	Author      string               `json:"author"`
	Description string               `json:"description"`
	Chapters    []jsonChapterPayload `json:"chapters"`
}

type jsonChapterPayload struct {
	Number      float64 `json:"number"`
	Slug        string  `json:"slug"`
	Title       string  `json:"title"`
	Content     string  `json:"content"`
	ContentBody string  `json:"contentBody"`
	Body        string  `json:"body"`
}

func parseJSON(data []byte, _ ParseOptions) (ParsedBatch, error) {
	text, err := validateUTF8NoNUL(data)
	if err != nil {
		return ParsedBatch{}, err
	}
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return ParsedBatch{}, fmt.Errorf("%w: json file is empty", ErrInvalidImportFile)
	}

	var payload jsonBatchPayload
	if strings.HasPrefix(trimmed, "[") {
		if err := json.Unmarshal([]byte(trimmed), &payload.Chapters); err != nil {
			return ParsedBatch{}, fmt.Errorf("%w: invalid json chapters array: %v", ErrInvalidImportFile, err)
		}
	} else {
		if err := json.Unmarshal([]byte(trimmed), &payload); err != nil {
			return ParsedBatch{}, fmt.Errorf("%w: invalid json object: %v", ErrInvalidImportFile, err)
		}
	}

	if len(payload.Chapters) == 0 {
		return ParsedBatch{}, fmt.Errorf("%w: json has no chapters", ErrInvalidImportFile)
	}
	if len(payload.Chapters) > MaxImportChapters {
		return ParsedBatch{}, fmt.Errorf("%w: chapter count %d exceeds %d limit", ErrInvalidImportFile, len(payload.Chapters), MaxImportChapters)
	}

	storyTitle := strings.TrimSpace(payload.StoryTitle)
	if storyTitle == "" {
		storyTitle = strings.TrimSpace(payload.Title)
	}
	author := strings.TrimSpace(payload.AuthorName)
	if author == "" {
		author = strings.TrimSpace(payload.Author)
	}

	usedNumbers := make(map[float64]bool, len(payload.Chapters))
	usedSlugs := make(map[string]bool, len(payload.Chapters))
	items := make([]domain.AdminImportPreviewItemInput, 0, len(payload.Chapters))

	for idx, ch := range payload.Chapters {
		seq := idx + 1
		body := ch.Content
		if strings.TrimSpace(body) == "" {
			body = ch.ContentBody
		}
		if strings.TrimSpace(body) == "" {
			body = ch.Body
		}
		body = strings.TrimSpace(body)
		if body == "" {
			return ParsedBatch{}, fmt.Errorf("%w: chapter %d has empty content", ErrInvalidImportFile, seq)
		}
		if strings.ContainsRune(body, 0) || strings.ContainsRune(ch.Title, 0) || strings.ContainsRune(ch.Slug, 0) {
			return ParsedBatch{}, fmt.Errorf("%w: NUL byte in chapter %d", ErrInvalidImportFile, seq)
		}

		num := ch.Number
		if num == 0 {
			num = float64(seq)
		}
		if num <= 0 {
			return ParsedBatch{}, fmt.Errorf("%w: chapter %d has invalid number", ErrInvalidImportFile, seq)
		}
		if usedNumbers[num] {
			return ParsedBatch{}, fmt.Errorf("%w: duplicate chapter number %v", ErrInvalidImportFile, num)
		}
		usedNumbers[num] = true

		slug := strings.TrimSpace(ch.Slug)
		if slug == "" {
			slug = chapterSlugFromNumber(num)
		} else {
			slug = domain.SlugifyText(slug)
		}
		if usedSlugs[slug] {
			return ParsedBatch{}, fmt.Errorf("%w: duplicate chapter slug %q", ErrInvalidImportFile, slug)
		}
		usedSlugs[slug] = true

		title := strings.TrimSpace(ch.Title)
		if title == "" {
			title = fmt.Sprintf("Chương %s", strconv.FormatFloat(num, 'f', -1, 64))
		}
		items = append(items, buildImportItem(seq, num, slug, title, body))
	}

	return ParsedBatch{
		StorySlug:   strings.TrimSpace(payload.StorySlug),
		StoryTitle:  storyTitle,
		AuthorName:  author,
		Description: strings.TrimSpace(payload.Description),
		Items:       items,
	}, nil
}

type epubContainerXML struct {
	Rootfiles []struct {
		FullPath string `xml:"full-path,attr"`
	} `xml:"rootfiles>rootfile"`
}

type epubOPF struct {
	Metadata struct {
		Title       string `xml:"title"`
		Creator     string `xml:"creator"`
		Description string `xml:"description"`
	} `xml:"metadata"`
	Manifest []struct {
		ID        string `xml:"id,attr"`
		Href      string `xml:"href,attr"`
		MediaType string `xml:"media-type,attr"`
	} `xml:"manifest>item"`
	Spine []struct {
		IDRef string `xml:"idref,attr"`
	} `xml:"spine>itemref"`
}

func parseEPUB(data []byte, _ ParseOptions) (ParsedBatch, error) {
	trimmed := bytes.TrimSpace(data)
	if bytes.HasPrefix(bytes.ToLower(trimmed), []byte("<!doctype")) || bytes.HasPrefix(bytes.ToLower(trimmed), []byte("<html")) {
		return ParsedBatch{}, fmt.Errorf("%w: HTML payload is not a valid EPUB archive", ErrInvalidImportFile)
	}

	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return ParsedBatch{}, fmt.Errorf("%w: invalid EPUB zip archive: %v", ErrInvalidImportFile, err)
	}

	byName := make(map[string]*zip.File, len(zr.File))
	var declaredTotal uint64
	for _, f := range zr.File {
		if err := validateZipEntryPath(f.Name); err != nil {
			return ParsedBatch{}, err
		}
		if f.UncompressedSize64 > MaxEPUBDecompressedBytes || declaredTotal+f.UncompressedSize64 > MaxEPUBDecompressedBytes {
			return ParsedBatch{}, fmt.Errorf("%w: EPUB decompressed size exceeds 25MB limit", ErrInvalidImportFile)
		}
		declaredTotal += f.UncompressedSize64
		byName[f.Name] = f
	}

	var totalRead int64
	readZipEntry := func(f *zip.File) ([]byte, error) {
		rc, openErr := f.Open()
		if openErr != nil {
			return nil, fmt.Errorf("%w: open zip entry %s: %v", ErrInvalidImportFile, f.Name, openErr)
		}
		defer rc.Close()

		remaining := int64(MaxEPUBDecompressedBytes) - totalRead
		if remaining < 0 {
			remaining = 0
		}
		raw, readErr := io.ReadAll(io.LimitReader(rc, remaining+1))
		if readErr != nil {
			return nil, fmt.Errorf("%w: read zip entry %s: %v", ErrInvalidImportFile, f.Name, readErr)
		}
		totalRead += int64(len(raw))
		if totalRead > MaxEPUBDecompressedBytes {
			return nil, fmt.Errorf("%w: EPUB decompressed size exceeds 25MB limit", ErrInvalidImportFile)
		}
		return raw, nil
	}

	if mimeFile, ok := byName["mimetype"]; ok {
		mimeBytes, readErr := readZipEntry(mimeFile)
		if readErr != nil {
			return ParsedBatch{}, readErr
		}
		if !strings.Contains(strings.TrimSpace(string(mimeBytes)), "application/epub+zip") {
			return ParsedBatch{}, fmt.Errorf("%w: invalid EPUB mimetype", ErrInvalidImportFile)
		}
	}

	opfPath := ""
	if containerFile, ok := byName["META-INF/container.xml"]; ok {
		containerBytes, readErr := readZipEntry(containerFile)
		if readErr != nil {
			return ParsedBatch{}, readErr
		}
		var container epubContainerXML
		if err := xml.Unmarshal(containerBytes, &container); err != nil {
			return ParsedBatch{}, fmt.Errorf("%w: invalid EPUB container.xml: %v", ErrInvalidImportFile, err)
		}
		if len(container.Rootfiles) > 0 {
			opfPath = strings.TrimSpace(container.Rootfiles[0].FullPath)
		}
	} else {
		for name := range byName {
			if strings.HasSuffix(strings.ToLower(name), ".opf") {
				opfPath = name
				break
			}
		}
	}
	if opfPath == "" {
		return ParsedBatch{}, fmt.Errorf("%w: missing EPUB OPF package document", ErrInvalidImportFile)
	}
	if err := validateZipEntryPath(opfPath); err != nil {
		return ParsedBatch{}, err
	}
	opfFile, ok := byName[opfPath]
	if !ok {
		return ParsedBatch{}, fmt.Errorf("%w: OPF file %q not found in EPUB", ErrInvalidImportFile, opfPath)
	}
	opfBytes, err := readZipEntry(opfFile)
	if err != nil {
		return ParsedBatch{}, err
	}
	var opf epubOPF
	if err := xml.Unmarshal(opfBytes, &opf); err != nil {
		return ParsedBatch{}, fmt.Errorf("%w: invalid EPUB OPF: %v", ErrInvalidImportFile, err)
	}

	manifestByID := make(map[string]string, len(opf.Manifest))
	manifestType := make(map[string]string, len(opf.Manifest))
	for _, m := range opf.Manifest {
		manifestByID[m.ID] = m.Href
		manifestType[m.ID] = strings.ToLower(strings.TrimSpace(m.MediaType))
	}

	opfDir := path.Dir(opfPath)
	if opfDir == "." {
		opfDir = ""
	}

	items := make([]domain.AdminImportPreviewItemInput, 0, len(opf.Spine))
	seq := 1
	for _, ref := range opf.Spine {
		href, exists := manifestByID[ref.IDRef]
		if !exists {
			continue
		}
		if mt := manifestType[ref.IDRef]; mt != "" && !strings.Contains(mt, "html") && !strings.Contains(mt, "xml") {
			continue
		}
		resolved := href
		if opfDir != "" {
			resolved = path.Join(opfDir, href)
		}
		resolved = path.Clean(resolved)
		if err := validateZipEntryPath(resolved); err != nil {
			return ParsedBatch{}, err
		}
		entry, found := byName[resolved]
		if !found {
			continue
		}
		rawHTML, readErr := readZipEntry(entry)
		if readErr != nil {
			return ParsedBatch{}, readErr
		}
		htmlStr, utfErr := validateUTF8NoNUL(rawHTML)
		if utfErr != nil {
			return ParsedBatch{}, utfErr
		}
		title, body := extractHTMLChapter(htmlStr)
		if body == "" {
			continue
		}
		if len(items)+1 > MaxImportChapters {
			return ParsedBatch{}, fmt.Errorf("%w: chapter count exceeds %d limit", ErrInvalidImportFile, MaxImportChapters)
		}
		num := float64(seq)
		if title == "" {
			title = fmt.Sprintf("Chương %d", seq)
		}
		items = append(items, buildImportItem(seq, num, chapterSlugFromNumber(num), title, body))
		seq++
	}

	if len(items) == 0 {
		return ParsedBatch{}, fmt.Errorf("%w: EPUB spine contains no readable chapters", ErrInvalidImportFile)
	}

	return ParsedBatch{
		StoryTitle:  strings.TrimSpace(opf.Metadata.Title),
		AuthorName:  strings.TrimSpace(opf.Metadata.Creator),
		Description: strings.TrimSpace(opf.Metadata.Description),
		Items:       items,
	}, nil
}

func validateZipEntryPath(name string) error {
	if name == "" || strings.ContainsRune(name, 0) || strings.HasPrefix(name, "/") || strings.Contains(name, "\\") || strings.Contains(name, "..") {
		return fmt.Errorf("%w: unsafe zip entry path %q", ErrInvalidImportFile, name)
	}
	return nil
}

func extractHTMLChapter(raw string) (string, string) {
	cleaned := reScriptTag.ReplaceAllString(raw, "")
	cleaned = reStyleTag.ReplaceAllString(cleaned, "")

	title := ""
	if m := reHeadingTag.FindStringSubmatch(cleaned); m != nil {
		title = strings.TrimSpace(html.UnescapeString(reAnyTag.ReplaceAllString(m[1], "")))
	}
	if title == "" {
		if m := reTitleTag.FindStringSubmatch(cleaned); m != nil {
			title = strings.TrimSpace(html.UnescapeString(reAnyTag.ReplaceAllString(m[1], "")))
		}
	}

	withBreaks := reBlockBreakTag.ReplaceAllString(cleaned, "\n")
	plain := reAnyTag.ReplaceAllString(withBreaks, "")
	plain = html.UnescapeString(plain)
	lines := strings.Split(plain, "\n")
	outLines := make([]string, 0, len(lines))
	for _, line := range lines {
		t := strings.Join(strings.Fields(line), " ")
		if t != "" {
			outLines = append(outLines, t)
		}
	}
	return title, strings.TrimSpace(strings.Join(outLines, "\n\n"))
}

func chapterSlugFromNumber(num float64) string {
	formatted := strconv.FormatFloat(num, 'f', -1, 64)
	return "chuong-" + strings.ReplaceAll(formatted, ".", "-")
}

func buildImportItem(seq int, num float64, slug, title, body string) domain.AdminImportPreviewItemInput {
	return domain.AdminImportPreviewItemInput{
		Sequence:       seq,
		ChapterNumber:  num,
		ChapterSlug:    slug,
		Title:          title,
		ContentBody:    body,
		WordCount:      len(strings.Fields(body)),
		ChecksumSHA256: domain.ComputeTextChecksum(title, body),
	}
}
