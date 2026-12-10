# XTruyen Admin CMS & Dashboard — Admin Feature Plan & Architecture Contract

> **Trạng thái:** Đã duyệt hướng kiến trúc modular monolith + persistent job tables
> **Ngày lập:** 2026-09-10
> **Phạm vi:** Kế hoạch kiến trúc, API contract, database contract, frontend route contract và roadmap triển khai. Tài liệu này không tự triển khai code, không commit/push/deploy.
> **Mục tiêu dữ liệu:** Hỗ trợ vận hành catalog cỡ 50.000+ chương bằng content được cấp phép hoặc fixture synthetic. Không sao chép corpus, branding, private data hoặc internal API chưa được chứng minh của XTruyen nguồn.

## 0. Executive summary

Admin CMS là mặt vận hành nội bộ của XTruyen: biên tập viên quản lý truyện/chương, moderator xử lý bình luận và báo lỗi, pipeline worker tiếp nhận dữ liệu được phép sử dụng rồi dịch/TTS theo batch, còn administrator theo dõi sức khỏe hệ thống, người dùng, audit và SEO. Admin không phải là một public route; mọi dữ liệu và mutation trong `/v1/admin/*` đều phải qua session, CSRF, RBAC, rate limit và audit.

Kiến trúc được chọn:

1. Go tiếp tục là authoritative API và domain boundary trong một modular monolith. `handler.go` chỉ còn dispatch/transport; policy, validation, repository và workflow được tách thành module nhỏ.
2. PostgreSQL là source of truth cho catalog, identity, moderation, analytics rollup, audit và trạng thái job. Redis chỉ dùng cho cache, rate-limit, lock/coordination ngắn hạn; mất Redis không được làm mất trạng thái nội dung.
3. Crawler/import, AI translation, TTS, sitemap và cache purge chạy qua persistent `job_queue` với idempotency key, retry/backoff, lease timeout và graceful recovery. Worker gọi provider qua interface; provider thật, credential và license là boundary bên ngoài.
4. Next.js App Router có một admin shell responsive; các bảng lớn giữ filter/pagination trong URL, tải dữ liệu theo trang và dùng bulk command có xác nhận. Admin UI không được dựa vào fixture fallback trong production.

### Kết luận từ khảo sát hiện trạng

| Khu vực | Hiện trạng đã xác nhận | Khoảng trống cần giải quyết |
| --- | --- | --- |
| Go HTTP | `handleAdmin` đang dispatch từ `handler.go`; có `POST` tạo story/chapter/audio, `PATCH` story visibility và `PATCH` comment status. | Chưa có read/list admin, CRUD đầy đủ, bulk, schedule, upload, user/RBAC chi tiết, pipeline hoặc operations API. |
| Authorization | `users.role` hiện cho `reader/editor/moderator/admin`; admin handler dùng cùng một điều kiện cho ba role vận hành. | Cần policy theo hành động, thêm `super_admin`, bảo vệ role escalation và kiểm tra ownership/target. |
| PostgreSQL | Migrations `0001`–`0003` có authors, stories, genres/tags, chapters, audio tracks, users/sessions, comments, feedback, audit cơ bản. | Thiếu created/deleted/editor fields, ban/session metadata, flags, schedule, upload assets, analytics rollup và persistent job/pipeline tables. |
| Audit | `audit_logs` có actor/action/resource/metadata nhưng các admin mutation hiện không truyền actor/IP/diff; `recordAudit` có thể bỏ qua lỗi. | Audit phải là write cùng transaction với mutation, lưu actor/IP/request/diff đã redacted và có query/pagination. |
| Cache | Redis cache catalog có TTL 30 giây và invalidate story/all; rate limiter có Redis fallback. | Cần purge contract riêng, key versioning và không cache private/admin responses. |
| Frontend | `apps/web/src/app/admin/page.tsx` chỉ là landing shell; `api.ts` chưa có admin client; route helper chỉ có `/admin/`. | Cần admin layout/guard, pages, DataTable/forms/bulk UX, error states và responsive matrix. |
| Worker/pipeline | `apps/worker` chỉ đăng ký `sitemap-refresh`; module worker hiện không có database/provider dependency. | Cần queue consumer, crawl/import, translation, TTS, quota, retry và status reporting. |
| Research | Public research xác nhận public catalog/reader/audio/feedback surface; auth/private state và media runtime còn partial hoặc blocked. | Admin workflow dưới đây là `INFERRED`/product decision, không được mô tả là source parity. |

Nguồn code chính đã đối chiếu:

- `apps/api/internal/domain/models.go`
- `apps/api/internal/httpapi/handler.go`
- `apps/api/internal/repository/contracts.go`
- `apps/api/internal/repository/postgres.go`
- `apps/api/internal/repository/postgres_accounts.go`
- `apps/api/migrations/0001_init.up.sql`, `0002_product_features.up.sql`, `0003_account_ops.up.sql`
- `apps/api/internal/repository/cache.go`
- `apps/api/cmd/api/main.go`
- `apps/web/src/app/admin/page.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/types.ts`
- `apps/worker/cmd/worker/main.go`, `apps/worker/internal/runner/runner.go`

## 1. Evidence, assumptions and decision log

### 1.1 Evidence labels

Tài liệu dùng các nhãn chính thức của repo:

- `OBSERVED`: thấy trực tiếp qua Computer Use/screenshot/accessibility evidence.
- `FALLBACK_OBSERVED`: xác minh bằng HTTP/public server-rendered evidence an toàn.
- `INFERRED`: đề xuất architecture/product, không phải claim về hệ thống nguồn.
- `UNKNOWN`: chưa đủ bằng chứng.
- `BLOCKED`: cố ý chưa truy cập vì auth, CAPTCHA, security hoặc giới hạn công cụ.
- `PRODUCT_DECISION`: lựa chọn cần áp dụng cho clone này khi research không xác định hành vi.

Admin CMS không có trong public research. Vì vậy các tính năng, schema và API trong phần còn lại được đánh dấu là `INFERRED` hoặc `PRODUCT_DECISION` trừ nơi ghi rõ hiện trạng code.

### 1.2 Decision log

| Decision | Evidence | Vì sao | Alternative rejected | Reversibility |
| --- | --- | --- | --- | --- |
| PostgreSQL là source of truth; Redis chỉ cache/coordination | `README.md`, `apps/api/internal/repository/cache.go`, ADR-001 | Không mất content/job khi Redis restart; query và transaction tập trung | Dùng Redis làm queue chính: khó audit/replay, mất job khi flush | Có thể thêm Redis Streams sau khi đo tải, không đổi domain contract |
| Dùng persistent `job_queue` cho crawl/translate/TTS/SEO | Worker hiện chỉ có `sitemap-refresh`; yêu cầu có retry/batch | Restart worker vẫn resume; API trả status nhất quán | Chạy đồng bộ trong HTTP handler: timeout, duplicate và UX kém | Job type/payload version hóa; provider adapter độc lập |
| Canonical admin target là opaque `storyId`/`chapterId`; public vẫn dùng slug | Public routes dùng slug; Postgres trả `story-*`/numeric IDs | Slug có thể đổi mà liên kết mutation không trỏ nhầm target | Dùng title/slug cho mọi mutation: dễ IDOR và collision | Có thể thêm slug alias mà không đổi ID |
| DB role canonical là `super_admin`, `admin`, `editor`, `moderator`, `reader`; UI gọi `admin` là Administrator | Migrations hiện có `admin` và role mới của yêu cầu | Giữ backward compatibility với user `admin` hiện tại | Đổi `admin` thành `administrator` ngay: migration/break login không cần thiết | Có thể đổi display label hoặc tạo role alias |
| `DELETE` admin là soft delete; purge vật lý là maintenance-only | Yêu cầu xóa mềm/khôi phục; content cần audit | Khôi phục được, không làm hỏng references/analytics | `DELETE` vật lý cascade: không hoàn tác và mất audit target | Có thể purge bản ghi đã xóa sau retention policy |
| Credential chỉ là `secretRef`, không trả/ghi plaintext key | User đã duyệt; repo không có secret manager | Không leak key qua DB dump, API, audit, browser hoặc log | Lưu API key trong `provider_configs`: rủi ro cao, khó rotation | Secret manager/env adapter có thể thay implementation |
| Policy tĩnh trong Go trước, không có dynamic permission editor trong MVP | Chưa có nhu cầu custom permission; role matrix đã xác định | Ít surface privilege escalation, test được bằng table-driven tests | Cho admin sửa policy runtime: cần approval/versioning/audit phức tạp | Có thể thêm `permissions` tables ở một sub-project riêng |
| Admin pages noindex, không dùng public fixture fallback | `apps/web/src/app/admin/page.tsx` đã set robots noindex; research tách private state | Không để dữ liệu nội bộ vào sitemap/cache/public build | Dùng chung public page data: dễ lộ draft/private target | BFF/SSR có thể thêm sau khi session forwarding rõ ràng |

## 2. Tổng quan và mục tiêu hệ thống Admin

### 2.1 Vai trò trong XTruyen

Admin CMS là control plane nội bộ cho bốn nhóm công việc:

1. **Editorial control:** quản lý metadata của truyện, tác giả, thể loại, tag; nhập/sửa hàng chục nghìn chương; publish draft theo lịch; kiểm soát cover và version nội dung.
2. **Automation control:** theo dõi crawler/import, batch translation Gemini/OpenAI và TTS; retry đúng chương lỗi; xem quota/token và phát hiện job bị treo.
3. **Community safety:** duyệt comment pending, auto-flag bad words, xử lý spam và feedback/báo lỗi nội dung, âm thanh, link.
4. **Operations/insight:** xem views theo ngày/tuần, top stories, DB/Redis/worker/AI health; truy vết mutation qua audit; purge cache và trigger sitemap.

Đây là `INFERRED` từ yêu cầu vận hành. Public research chỉ chứng minh các public surface như catalog, reader, audio, comments/feedback affordance; không chứng minh admin workflow, ownership hay ranking nội bộ.

### 2.2 Mục tiêu định lượng đề xuất

Các ngưỡng dưới đây là acceptance target cho clone, không phải benchmark của XTruyen nguồn:

| Mục tiêu | Target |
| --- | --- |
| Admin list | Trang đầu trả về trong p95 dưới 500 ms ở local/staging với 50.000+ chapters khi có index; không load toàn bộ catalog vào memory. |
| Bulk operation | Một command sync tối đa 100 target; 101–500 target trả operation result có progress; trên 500 phải enqueue job hoặc từ chối với lỗi có hướng dẫn. |
| UI first interaction | Admin shell hiển thị skeleton trong 200 ms từ navigation và không chặn toàn bộ app vì một widget health lỗi. |
| Retry | Job có exponential backoff, jitter, max attempts; lease quá hạn được reclaim an toàn. Không tạo duplicate translation/audio do cùng idempotency key. |
| Audit | 100% mutation thành công có audit row cùng transaction; audit failure làm mutation fail hoặc được xử lý theo outbox có alert, không được âm thầm bỏ qua. |
| Responsive | Kiểm tra 320, 375, 768, 1024 và 1440 CSS px; thao tác chính có target tối thiểu 44 px trên touch. |
| Accessibility | Keyboard navigation, focus-visible, dialog focus trap, table labels, error association, status live region và contrast cho light/dark. |

### 2.3 UX/UI principles

1. **Gọn và dày thông tin có chủ đích:** table ưu tiên title, status, visibility, counts, updatedAt và quick action; chi tiết đưa vào drawer/page.
2. **Bulk-first:** checkbox theo row, select-all theo trang, hiển thị số target, action bar cố định, confirm nêu rõ hậu quả, kết quả thành công/thất bại theo từng ID.
3. **URL là state của list:** `q`, `status`, `visibility`, `genreId`, `authorId`, `page`, `pageSize`, `sort`, `tab` và date range nằm trong query string để reload/back-forward/share nội bộ được.
4. **Tải độc lập:** dashboard widgets, table, preview player và health cards có skeleton/error riêng; một provider down không làm trắng cả admin.
5. **Responsive theo thao tác, không chỉ co layout:** desktop dùng sidebar + table; mobile chuyển card/column ưu tiên, filter thành drawer, bulk action thành bottom sheet; không yêu cầu horizontal scroll cho action chính.
6. **Không mất dữ liệu khi lỗi:** form giữ draft input, hiển thị `requestId`, hỗ trợ retry; optimistic update chỉ dùng cho trạng thái có rollback rõ ràng.
7. **Destructive action có ma sát phù hợp:** archive/delete, ban, purge all, retry-all và flush cache toàn catalog cần confirmation; các thao tác idempotent như save draft có thể submit nhanh.
8. **Phân biệt trạng thái:** draft/public/hidden/scheduled, pending/running/succeeded/failed/canceled, new/in_progress/fixed/closed, active/banned/pending không được biểu diễn bằng màu duy nhất.
9. **Không đưa private data vào cache:** admin response `Cache-Control: no-store`; không dùng public Redis catalog key cho draft/private payload.
10. **Giữ ngôn ngữ vận hành nhất quán:** UI tiếng Việt, code/API field tiếng Anh; message lỗi có code ổn định và `requestId`.

### 2.4 Global state contract

Mọi admin page phải có các state:

| State | Behavior |
| --- | --- |
| `loading` | Skeleton giữ đúng kích thước bảng/card, không nhảy layout. |
| `success` | Data + last refreshed/freshness nếu là dashboard/pipeline. |
| `empty` | Nêu filter hiện tại và nút clear; không giả lập số liệu. |
| `error` | Hiển thị message an toàn, `requestId`, retry; không expose SQL/provider response. |
| `unauthorized` | 401 chuyển tới `/account/?next=/admin/...`; không render partial private data. |
| `forbidden` | 403 giữ shell, ẩn action không có quyền và hiển thị lý do ngắn. |
| `stale` | Job/health có timestamp và badge stale; không gọi stale là healthy. |
| `conflict` | 409 cho version/slug/duplicate; reload bản mới hoặc mở diff trước khi ghi đè. |

## 3. Modules breakdown

### Module 1 — Dashboard và thống kê tổng quan

**Vai trò:** `super_admin`, `admin`; `editor` chỉ xem editorial counters/job mình có quyền; `moderator` xem moderation counters nếu được cấp trong policy.

Chức năng:

- KPI cards: tổng truyện theo visibility, tổng chapters public/draft/scheduled, tổng user active/banned, comments mới trong ngày, feedback mới, failed jobs.
- Chart views theo ngày/tuần với `from`, `to`, `granularity=day|week`; default 14 ngày, tối đa 366 ngày mỗi request.
- Top stories theo views trong khoảng thời gian, có link sang story admin detail; không trả email/reader identity.
- Health cards:
  - PostgreSQL: ping, pool total/idle/in-use/max, latency bucket.
  - Redis: ping, cache hit/miss nếu có metric, degraded khi fallback.
  - Worker: last heartbeat, queued/running/failed counts, stale leases.
  - AI usage: token requests/input/output/error/quota remaining theo provider/model; secret chỉ hiện `secretRef` masked.
- Dữ liệu dashboard phải lấy từ aggregate/query riêng; không gọi public `AllStories` rồi sort trong Go. Query view dashboard dùng `story_view_daily` và index date/story.

Acceptance:

- Tải dashboard với một widget dependency fail vẫn hiển thị các widget còn lại và badge `degraded`.
- View chart có empty state nếu chưa có data; không trả 0 giả khi query lỗi.
- Date range và timezone hiển thị rõ; lưu trữ UTC, filter theo timezone cấu hình của hệ thống.
- Dashboard response không cache public và không chứa raw IP, email, prompt, API key hay story content.

### Module 2 — Quản lý danh mục: truyện, tác giả, thể loại, tag

**Danh sách truyện:**

- Filter/query: `q` trên title/alternativeTitle/slug; `status=ongoing|completed|paused|dropped`; `visibility=draft|public|hidden|scheduled|deleted` trong đó `scheduled/deleted` là derived filter; `authorId`; `genreId`; `tagId`; `featured`; `hot`; `recommended`; `hasAudio`; `page`; `pageSize`; `sort`.
- Default sort `updated_desc,id_desc`; sort allow-list gồm `updated`, `title`, `views`, `chapters`, `published`.
- Row fields: cover thumbnail, title/slug, author, status, visibility, flags, chapter count, views, updatedAt, quick links.
- Không load content chapters trong list; chapter count/latest chapter dùng aggregate/query.

**Form thêm/sửa truyện:**

- Cover image qua signed upload session, không nhận arbitrary remote URL.
- `title`, `slug`, `alternativeTitle`, `authorId` hoặc create author inline, `genreIds[]`, `tagIds[]`, `description`, `status`, `visibility`, `featured`, `hot`, `recommended`, `coverAlt`.
- Server trim/normalize Unicode, validate slug allow-list, unique slug và generate slug suggestion nhưng không âm thầm đổi slug đã có public URL.
- Editor lưu draft; quyền publish/hidden/archive theo policy. `createdAt`, `updatedAt`, actor và version do server quản lý.

**Taxonomy:**

- CRUD genres, authors, tags; slug unique, rename phải lưu audit.
- Gán taxonomy dùng replace-set transaction (`DELETE` + `INSERT` trong cùng transaction) hoặc diff-set; không để quan hệ nửa cập nhật.
- Không xóa taxonomy đang được dùng nếu chưa có policy detach/merge; API trả `409 TAXONOMY_IN_USE`.

**Lifecycle:**

- `archive` ghi `deleted_at`, `deleted_by`, `delete_reason`; public catalog loại khỏi response.
- `restore` chỉ khôi phục nếu slug không conflict và các foreign key/required metadata hợp lệ.
- `visibility=hidden` không phải delete; giữ dữ liệu và không xuất public.
- Cache story/catalog invalidation sau commit; invalidate failure phải có alert/metric, không làm giả response success.

### Module 3 — Chapter Operations

**Danh sách và tìm kiếm:**

- Route theo story dùng `storyId`; hỗ trợ `page`, `pageSize` tối đa 100, `q` theo title/slug, `numberMin`, `numberMax`, `visibility`, `hasAudio`, `translationStatus`, `sort=number|updated|published`.
- Dùng keyset cho story có hàng chục nghìn chapter: `cursor` opaque gồm `(number,id)`; page-number chỉ dùng khi tổng count cần cho UI.
- Row có number, title, slug, word count, visibility/derived schedule, translation status, audio status, updatedAt và selection checkbox.

**Editor:**

- `contentFormat=markdown|rich_text`; Markdown là canonical source dễ diff/export. Rich text phải serialize thành schema/HTML đã sanitize, không render raw user HTML.
- Word count tính server từ normalized text; client hiển thị preview nhưng không được tin `wordCount` gửi lên.
- Slug auto-generation:
  - default numeric chapter giữ route compatibility `chuong-{number}`;
  - custom slug được lower-case, bỏ ký tự unsafe, giới hạn 120 ký tự và kiểm tra unique trong story;
  - đổi slug public bắt buộc confirm và audit old/new slug.
- `rawContent` chỉ xuất hiện trong bilingual/pipeline permission; editor public content chỉ trả `content`.

**Bulk actions:**

- `publish`, `unpublish` (về draft), `hide`, `restore`, `archive`, `renumber`, `schedule`, `retry_translation`, `retry_audio`.
- Payload có `ids[]`, `action`, `expectedVersion` hoặc per-item version; server kiểm tra tất cả chapter thuộc đúng story/context.
- Tối đa 100 target sync; 101–500 tạo `job_queue`; không nhận payload không giới hạn.
- Renumber chạy trong transaction với lock và hai bước temporary numbers để không vi phạm `UNIQUE(story_id, number)`.

**Scheduled publishing:**

- `scheduled_publish_at` trong tương lai + visibility draft tạo derived state `scheduled`.
- Worker claim job `chapter.publish_scheduled` theo UTC; khi đến hạn lock chapter, kiểm tra chưa bị archived/hidden, set visibility public, set publishedAt/publishedBy, ghi audit và invalidate cache.
- Manual publish trước lịch phải cancel/clear schedule trong cùng command; unpublish xóa `publishedAt` chỉ khi policy cho phép và ghi diff.
- Job bị trễ hiển thị `late`, không tự gọi là published nếu transaction chưa commit.

### Module 4 — Ingestion, Crawler và AI Translation

Đây là automation boundary, không được dùng để bypass CAPTCHA, auth, rate limit, anti-bot hoặc điều khoản nguồn. Chỉ crawl nguồn đã allow-list và có quyền/licensing; import file phải là file người vận hành được phép sử dụng.

**Batch status:**

`pending -> translating -> completed|failed|canceled`; item có `pending -> running -> completed|failed|retry_wait|canceled`. Failed batch không tự retry vô hạn.

**Crawl/import:**

- Trigger crawl theo `sourceId`, filter/range và idempotency key.
- Import `txt|epub|json` qua upload asset đã kiểm tra MIME/magic bytes, kích thước, checksum và parse limit.
- Preview mapping title/author/chapter trước khi commit; duplicate theo `(source_id, external_key)` hoặc checksum phải trả warning/conflict, không tự overwrite public content.
- Crawl run lưu counts: discovered, imported, skipped, failed; source URL chỉ được fetch qua host/HTTPS allow-list và timeout/rate limit.

**Translation:**

- Provider adapter canonical: `Translate(ctx, request) (result, error)`; provider/model/version/input/output token và checksum phải được lưu.
- Mặc định provider `gemini`, model config có thể là `gemini-2.5-flash`; OpenAI là adapter thay thế. Không hardcode key/model vào frontend.
- Quota tính server-side theo usage ledger; near-limit chuyển job sang `retry_wait`/`quota_blocked`, không tiếp tục request vô hạn.
- Retry chỉ item `failed`/`retry_wait`, exponential backoff + jitter + max attempts; retry không nhân bản `chapter_translations` current version.

**Bilingual editor:**

- Side-by-side raw/source và Vietnamese translation; desktop hai cột, mobile tab/stacked.
- Mỗi save tạo version hoặc cập nhật draft version có optimistic lock; approve chọn version current và ghi actor/diff.
- Không auto-publish chỉ vì translation completed; cần trạng thái `needs_review|approved` theo policy.
- Diff không ghi prompt/API response bí mật vào audit; chỉ lưu changed fields/checksum/summary.

### Module 5 — Audio TTS / Audiobook Generator

**Queue:**

- Tạo job theo chapter hoặc bulk selection; hiển thị provider, voice, format `wav|mp3`, duration, attempt, queuedAt, startedAt, finishedAt, error code.
- State `queued|running|ready|failed|canceled`; stale running lease được worker reclaim.
- `re-generate audio` tạo attempt mới với idempotency theo `(chapter, provider, voice, format, content_checksum)`; không xóa ready track trước khi replacement thành công.

**Provider/voice:**

- Provider allow-list: `fpt_ai`, `edge_tts`, `google_cloud_tts`, `synthetic`.
- Voice catalog là config metadata (`provider`, `voiceId`, `language`, `gender/style` nếu provider trả); API key chỉ `secretRef`.
- Synthetic provider bắt buộc cho local/CI; không dùng credential thật trong test.

**Media:**

- Audio output upload vào `media_assets`, kiểm tra MIME, magic bytes, byte size, duration và checksum; `audio_tracks` chỉ trỏ storage key/asset đã verified.
- In-browser player dùng signed expiring URL/range support; preview phải có loading/buffering/error/ended.
- Manual recording upload là `sourceType=manual`, có cùng validation/audit; không cho client set `media_key` tùy ý.

### Module 6 — User và RBAC

#### Canonical roles

| DB/API role | UI label | Trách nhiệm |
| --- | --- | --- |
| `super_admin` | Super Admin | Toàn quyền; quản lý administrator/super_admin, secret references, policy-sensitive operations. |
| `admin` | Administrator | Vận hành editorial, moderation, users cấp thấp hơn, pipeline trigger, cache/SEO; không tự cấp quyền super_admin. |
| `moderator` | Moderator | Comment, spam, feedback/report; đọc context cần thiết; không sửa catalog/pipeline config. |
| `editor` | Editor / Biên tập viên | Story/chapter draft, taxonomy assignment, translation review, TTS request; publish/visibility theo action policy. |
| `reader` | Reader | Public product; không có `/v1/admin/*`. |

`admin` là giá trị tương thích với migration hiện tại; UI hiển thị “Administrator”. `super_admin` được thêm bằng migration và phải có bootstrap/recovery procedure ngoài public registration. Không cho endpoint register tự tạo role cao.

#### RBAC matrix

| Capability | SA | Admin | Editor | Moderator | Reader |
| --- | ---: | ---: | ---: | ---: | ---: |
| Xem admin shell/profile | ✓ | ✓ | ✓ | ✓ | — |
| Dashboard aggregate | ✓ | ✓ | editorial subset | moderation subset | — |
| Story/chapter read | ✓ | ✓ | ✓ | read-only context | — |
| Story/chapter create/edit draft | ✓ | ✓ | ✓ | — | — |
| Publish/hide/archive/restore | ✓ | ✓ | request/schedule only nếu policy | — | — |
| Genre/tag/author CRUD | ✓ | ✓ | assign, không delete | — | — |
| Comment review/bulk status | ✓ | ✓ | — | ✓ | — |
| Feedback assign/status | ✓ | ✓ | — | ✓ | — |
| User list/read | ✓ | ✓ | — | — | — |
| Đổi role | mọi role | reader/editor/moderator | — | — | — |
| Ban/unban | ✓ | reader/editor/moderator | — | — | — |
| Provider secretRef/quota config | ✓ | ✓ theo allow-list | — | — | — |
| Trigger/retry pipeline/audio | ✓ | ✓ | ✓ | — | — |
| Audit read/export | ✓ | ✓ | — | — | — |
| Cache purge/SEO trigger | ✓ | ✓ | — | — | — |

Mỗi capability cần policy test theo `(role, action, target state)`, không chỉ test “role có trong một danh sách”.

**User operations:**

- List fields: id, email, role, status `active|banned|pending`, createdAt, lastActiveAt, ban reason, session count.
- Ban yêu cầu reason; set `banned_at/by`, revoke all sessions; unban ghi actor/audit và không tự restore role.
- Reset password tạo flow reset token/email provider; production không trả raw token. Development test chỉ dùng fake mail sink.
- Revoke one/all sessions; current session revoke phải yêu cầu confirm và trả user về login.
- Email và IP là PII; chỉ role phù hợp được xem, list mặc định không trả password hash/token.

### Module 7 — Community moderation và feedback

**Comments:**

- Tabs `pending`, `approved`, `rejected`, `spam`, `deleted`; filter story/chapter/author/date/bad-word flag.
- Auto-flag chạy trước khi public; lưu `spam_score`, `flag_reason`, không tự xóa nội dung.
- Moderator có thể approve/reject/spam/delete; delete là soft moderation state để audit còn target.
- Public endpoint chỉ trả `approved` và kiểm tra story/chapter public.
- Bulk approve/reject/spam tối đa 100 sync; failed rows trả riêng.

**Feedback/reports:**

- Report target: story, chapter hoặc audio track; types `content_error`, `typo`, `audio_error`, `dead_link`, `other`.
- Status UI: `new` (mapping legacy `open`), `in_progress`, `fixed` (mapping legacy `resolved`), `closed`, `spam`.
- Fields: reporter optional/user, email nếu có, target, body, priority, assignee, internal note, resolution note, timestamps.
- Moderator/editor chỉ thấy fields cần thiết; email/body không đưa vào log thường hoặc analytics.
- Khi status `fixed/closed`, yêu cầu resolution note hoặc link tới audit target; duplicate report có thể link bằng `duplicate_of`.

### Module 8 — Operations, Audit, Cache và SEO

**Audit logs:**

- Ghi actor, action, resource type/id, IP, user-agent đã trim, requestId, timestamp, changes before/after đã redacted, metadata.
- Actions dùng namespace ổn định: `story.created`, `story.updated`, `story.visibility_changed`, `chapter.bulk_published`, `translation.approved`, `user.banned`, `cache.catalog_purged`, `seo.sitemap_requested`.
- Audit row phải commit cùng mutation. Không log password, raw token, API key, full content hoặc prompt; diff content lớn lưu checksum/field summary.
- Query filter actor/action/resource/date/requestId, keyset pagination; export phải giới hạn và audit chính việc export.

**Cache:**

- `POST /v1/admin/cache/story/{slug}/purge` xóa story key + catalog key nếu story metadata ảnh hưởng list.
- `POST /v1/admin/cache/catalog/purge` xóa versioned catalog keys; cần confirm phrase ở UI.
- Redis errors trả `degraded`/operation status rõ ràng; không flush toàn Redis database và không dùng `FLUSHALL`.

**SEO:**

- Trigger `sitemap.generate` job, không generate hàng chục nghìn URL đồng bộ trong request.
- Status page hiển thị last run, generated count, failed count, checksum/timestamp.
- `robots.txt` là product-owned output; check endpoint xác minh các route private `/admin/`, `/account/`, `/api/` không index.
- Giữ public-compatible route shapes từ `docs/xtruyen-research/18-seo-routing.md`; admin/private pages noindex.

## 4. Technical design và contracts

### 4.1 Backend module layout

Đề xuất tách code theo responsibility, không để `handleAdmin` tiếp tục phình:

~~~text
apps/api/internal/
  domain/
    models.go                 # public models hiện có
    admin_models.go           # request/response, enums, pagination, job states
    policy.go                 # Role, Permission, Can(role, action, target)
  service/
    catalog.go                # public catalog; không dùng cho draft/admin list
    account.go                # public auth/account
    admin_catalog.go          # story/chapter/taxonomy workflows
    admin_users.go            # user/role/ban/session workflows
    moderation.go             # comment/feedback workflows
    pipeline.go               # enqueue/retry/translation/TTS orchestration
    analytics.go              # summary/read rollups/health aggregation
    uploads.go                # upload intents and asset validation
  repository/
    contracts.go              # split interfaces with context + typed results
    postgres.go                # public read store
    postgres_accounts.go       # account persistence; extend sessions/last-active
    postgres_admin_catalog.go  # admin list/edit/bulk transactions
    postgres_admin_users.go   # users/sessions/RBAC
    postgres_moderation.go     # comments/feedback/flags
    postgres_pipeline.go      # jobs/crawl/translation/audio
    postgres_analytics.go     # counters/rollups/health probes
    postgres_uploads.go        # media asset metadata
    cache.go                  # public catalog invalidation only
  httpapi/
    handler.go                # top-level routing/security headers
    admin.go                  # /v1/admin dispatcher and error mapping
    admin_auth.go              # requireAdmin/requireRole/CSRF/actor context
    admin_validation.go        # query/body limits, slug, bulk, upload validation
~~~

Các interface mới phải nhận `context.Context`, trả typed error/result và không nhận `http.Request`. `httpapi` map transport; `service` enforce business rule; `repository` enforce ownership/transaction query. Các mutation cần `Idempotency-Key` và/hoặc `If-Match` được service parse/validate, không tin header một cách mù quáng.

### 4.2 HTTP conventions

- Base path: `/v1/admin`.
- Cookie auth hiện tại `xtruyen_session`; unsafe methods tiếp tục double-submit CSRF `xtruyen_csrf` + `X-CSRF-Token`.
- Successful response giữ envelope hiện tại: `{ "data": ... }`.
- Paginated response:

~~~json
{
  "data": {
    "items": [],
    "pagination": {
      "page": 1,
      "pageSize": 50,
      "total": 0,
      "totalPages": 0,
      "nextCursor": null
    }
  }
}
~~~

- Error response giữ shape hiện tại và bổ sung details có schema ổn định:

~~~json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Insufficient permissions",
    "details": null,
    "requestId": "request-id"
  }
}
~~~

- Status codes:
  - `200` read/update/sync command thành công;
  - `201` tạo resource;
  - `202` job/bulk async đã accepted;
  - `400` validation/query/body;
  - `401` thiếu/expired session;
  - `403` role không đủ;
  - `404` target không tồn tại hoặc không thuộc relationship;
  - `409` version/slug/state conflict;
  - `413` upload/body vượt limit;
  - `422` file/provider payload không hợp lệ;
  - `429` rate limit;
  - `503` dependency unavailable/degraded command chưa được accept.
- Admin GET response: `Cache-Control: no-store`, `Vary: Cookie`; không đưa vào public catalog Redis.
- List page size allow-list; server clamp/reject, không để `LIMIT` từ query string đi thẳng vào SQL.

### 4.3 REST API route matrix

Role shorthand: `SA=super_admin`, `A=admin`, `E=editor`, `M=moderator`. Tất cả route dưới đây đều yêu cầu authenticated session; reader không có quyền mặc định.

#### Identity, dashboard và service health

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/me` | SA/A/E/M | — | `AdminActor {id,email,role,permissions}`; 401/403 nếu không có quyền. |
| GET | `/v1/admin/dashboard/summary` | SA/A | `timezone`, optional `from/to` | KPI counts + failed/pending jobs; 200; query read-only. |
| GET | `/v1/admin/dashboard/views` | SA/A | `from,to,granularity=day|week,storyId?` | `ViewSeries[] {bucket,views,uniqueReaders?}`; max 366 ngày; 400 nếu range sai. |
| GET | `/v1/admin/dashboard/top-stories` | SA/A/E | `from,to,limit<=100` | `TopStory[]`; không trả reader identity. |
| GET | `/v1/admin/services` | SA/A | — | DB/Redis/worker/AI health từng dependency với `status`, `latencyMs`, `checkedAt`, `details` đã redact. |

#### Stories, cover và taxonomy assignment

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/stories` | SA/A/E/M | `q,status,visibility,authorId,genreId,tagId,flags,hasAudio,deleted,page/pageSize/cursor,sort` | `AdminStoryPage`; draft/hidden/deleted chỉ admin surface; không dùng public `ListStories`. |
| POST | `/v1/admin/stories` | SA/A/E | `CreateStoryRequest` | 201 `AdminStory`; default visibility draft; idempotency hỗ trợ. Đây là path hiện có, giữ backward compatible nhưng validation mới. |
| GET | `/v1/admin/stories/{storyId}` | SA/A/E/M | — | 200 `AdminStoryDetail` gồm taxonomy/counts; 404 safe. |
| PATCH | `/v1/admin/stories/{storyId}` | SA/A/E | `UpdateStoryRequest`, `If-Match` | 200 updated story; optimistic conflict 409; editor không tự bypass publish policy. |
| DELETE | `/v1/admin/stories/{storyId}` | SA/A | `{reason,expectedVersion}` | 200 archived story; soft delete, audit; physical purge không qua route này. |
| POST | `/v1/admin/stories/{storyId}/restore` | SA/A | `{expectedVersion}` | 200 restored story; 409 slug/metadata conflict. |
| PATCH | `/v1/admin/stories/{storyId}/visibility` | SA/A | `{visibility:draft|public|hidden}` | 200 `{updated:true,visibility}`; path slug hiện tại được giữ làm legacy alias. |
| PATCH | `/v1/admin/stories/{storyId}/flags` | SA/A | `{featured,hot,recommended}` | 200 flag set; mỗi field audit diff. |
| POST | `/v1/admin/stories/{storyId}/cover/upload-intent` | SA/A/E | `{fileName,mimeType,byteSize,sha256}` | 201 `{uploadId,putUrl,expiresAt}`; signed URL, allow-list MIME/size. |
| POST | `/v1/admin/stories/{storyId}/cover/complete` | SA/A/E | `{uploadId,coverAlt}` | 200 cover asset; server verify object/checksum/dimensions rồi gắn cover. |
| PUT | `/v1/admin/stories/{storyId}/taxonomy` | SA/A/E | `{genreIds[],tagIds[],expectedVersion}` | 200 full relationship set; transaction, reject deleted/unknown taxonomy. |

`GET/POST/PATCH/DELETE /v1/admin/genres`, `/v1/admin/authors` và `/v1/admin/tags` dùng contract chung:

| Method | Path | Role | Body/query | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/{genres|authors|tags}` | SA/A/E/M | `q,includeDeleted,page,pageSize,sort` | Paginated taxonomy; moderator read-only nếu cần context. |
| POST | `/v1/admin/{genres|authors|tags}` | SA/A | `{name,slug,description?}` | 201 taxonomy; unique slug/name normalized. |
| PATCH | `/v1/admin/{genres|authors|tags}/{id}` | SA/A | `{name,slug,description?,expectedVersion}` | 200 taxonomy; rename audit và conflict-safe. |
| DELETE | `/v1/admin/{genres|authors|tags}/{id}` | SA | `{reason}` | 409 nếu đang được dùng; nếu cho phép archive thì soft delete + audit. |

#### Chapters và bulk operations

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/stories/{storyId}/chapters` | SA/A/E/M | `q,numberMin,numberMax,visibility,translationStatus,hasAudio,page/pageSize/cursor,sort` | Chapter page keyset-friendly; không load full body. |
| POST | `/v1/admin/stories/{storyId}/chapters` | SA/A/E | `CreateChapterRequest` | 201 chapter draft; word count/slug server-derived; path hiện có `{slug}` giữ legacy alias. |
| GET | `/v1/admin/stories/{storyId}/chapters/{chapterId}` | SA/A/E/M | `include=content|raw|diff` theo role | 200 detail; raw chỉ pipeline/editor permission; ownership bắt buộc. |
| PATCH | `/v1/admin/stories/{storyId}/chapters/{chapterId}` | SA/A/E | `UpdateChapterRequest`, `If-Match` | 200 versioned chapter; sanitize/word count; 409 stale version. |
| DELETE | `/v1/admin/stories/{storyId}/chapters/{chapterId}` | SA/A | `{reason,expectedVersion}` | 200 archived chapter; soft delete. |
| POST | `/v1/admin/stories/{storyId}/chapters/{chapterId}/restore` | SA/A | `{expectedVersion}` | 200 restored; check number/slug conflict. |
| POST | `/v1/admin/stories/{storyId}/chapters/{chapterId}/publish` | SA/A | `{expectedVersion}` | 200 public; clear schedule; invalidate story. |
| POST | `/v1/admin/stories/{storyId}/chapters/{chapterId}/schedule` | SA/A/E | `{publishAt,expectedVersion}` | 202/200 derived scheduled; publishAt UTC future; worker job id returned. |
| POST | `/v1/admin/chapters/bulk` | SA/A/E/M | `{ids[],action,storyId?,renumber?,publishAt?,expectedVersions}` | 200 for <=100; 202 `operationId` for >100; per-item result, no cross-story bypass. |

#### Comments, feedback và reports

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/comments` | SA/A/M | `status,storyId,chapterId,q,flagged,from,to,page/pageSize/cursor` | Paginated moderation rows gồm author display/email theo policy, body, score, target. |
| PATCH | `/v1/admin/comments/{commentId}` | SA/A/M | `{status:approved|rejected|spam|deleted,reason,expectedVersion}` | 200 status; current public cache invalidation nếu cần; audit. |
| POST | `/v1/admin/comments/bulk` | SA/A/M | `{ids[],status,reason,expectedVersions}` | 200/202 per bulk contract; max 100 sync. |
| GET | `/v1/admin/feedback` | SA/A/M | `status,reportType,targetType,assigneeId,priority,from,to,page/pageSize` | Paginated feedback; body/email access theo policy. |
| GET | `/v1/admin/feedback/{feedbackId}` | SA/A/M/E | — | 200 full feedback + target context; 404 safe. |
| PATCH | `/v1/admin/feedback/{feedbackId}` | SA/A/M/E | `{status,assigneeId,priority,note,expectedVersion}` | 200 updated; fixed/closed cần resolution note theo policy. |

#### Users, role và sessions

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/users` | SA/A | `q,role,status,from,to,page/pageSize/cursor,sort` | User rows không password/token; có lastActive/session count nếu được phép. |
| GET | `/v1/admin/users/{userId}` | SA/A | — | 200 user detail + safe session summary + audit summary. |
| GET | `/v1/admin/users/{userId}/sessions` | SA/A | `page/pageSize` | Session metadata (created,lastUsed,expires,ip masked,revokedAt), không token. |
| PATCH | `/v1/admin/users/{userId}/role` | SA | `{role,reason,expectedVersion}` | 200 role; A chỉ được đổi reader/editor/moderator qua policy riêng; SA target bắt buộc SA. |
| POST | `/v1/admin/users/{userId}/ban` | SA/A | `{reason,expectedVersion}` | 200 banned; revoke all sessions transactionally; reason required. |
| POST | `/v1/admin/users/{userId}/unban` | SA/A | `{reason,expectedVersion}` | 200 active; không tự đổi role. |
| POST | `/v1/admin/users/{userId}/reset-password` | SA/A | `{sendEmail:true}` | 202 reset requested; production không trả token; fake mail sink trong test. |
| POST | `/v1/admin/users/{userId}/sessions/revoke` | SA/A | `{sessionId? ,all:true|false,reason}` | 200 revoked count; audit; session token không xuất hiện response. |

#### Crawler, import và translation

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/pipeline/summary` | SA/A/E | — | Counts theo job type/status, stale leases, last successful run. |
| GET | `/v1/admin/pipeline/jobs` | SA/A/E | `type,status,storyId,chapterId,from,to,page/pageSize/cursor` | Generic job list; cursor theo `(createdAt,id)`. |
| POST | `/v1/admin/pipeline/crawl-runs` | SA/A/E | `{sourceId,range?,options?,idempotencyKey}` | 202 `CrawlRun` + `operationId`; source allow-list/license gate. |
| GET | `/v1/admin/pipeline/crawl-runs` | SA/A/E | filters + pagination | Run list/counts/errors redacted. |
| GET | `/v1/admin/pipeline/crawl-runs/{runId}` | SA/A/E | — | Run detail + item summary/log-safe error. |
| POST | `/v1/admin/pipeline/crawl-runs/{runId}/retry` | SA/A/E | `{failedOnly:true,idempotencyKey}` | 202 retry operation; max attempt/policy check. |
| POST | `/v1/admin/pipeline/crawl-runs/{runId}/cancel` | SA/A | `{reason}` | 200/202 canceled; running provider request receives context cancel. |
| POST | `/v1/admin/pipeline/imports` | SA/A/E | `{uploadId,format,sourceId?,mapping,previewOnly}` | 202 import job hoặc preview result; no arbitrary remote fetch. |
| GET | `/v1/admin/pipeline/translation-batches` | SA/A/E | `status,provider,storyId,from,to,page/pageSize` | Batch list with item/token counts. |
| POST | `/v1/admin/pipeline/translation-batches` | SA/A/E | `{chapterIds[],provider,model,sourceLanguage,targetLanguage,options,idempotencyKey}` | 202 batch; quota and max batch size enforced. |
| GET | `/v1/admin/pipeline/translation-batches/{batchId}` | SA/A/E | — | Batch detail + progress + failures. |
| POST | `/v1/admin/pipeline/translation-jobs/{jobId}/retry` | SA/A/E | `{reason,idempotencyKey}` | 202 retry; only failed/retry_wait. |
| GET | `/v1/admin/pipeline/chapters/{chapterId}/translation` | SA/A/E | `version?` | Side-by-side source/translation metadata; raw access logged. |
| PUT | `/v1/admin/pipeline/chapters/{chapterId}/translation` | SA/A/E | `{version,translatedContent,contentFormat,expectedVersion}` | 200 draft translation; sanitize and optimistic lock. |
| POST | `/v1/admin/pipeline/chapters/{chapterId}/translation/approve` | SA/A/E | `{translationId,expectedVersion}` | 200 approved/current; publish remains separate if policy requires. |
| GET | `/v1/admin/pipeline/providers` | SA/A/E | — | Provider/model/voice enabled state, masked secretRef, quota summary; no key. |
| PUT | `/v1/admin/pipeline/providers/{provider}` | SA/A | `{model,secretRef,quotaDailyTokens,enabled,settings}` | 200 config metadata; validate secretRef format; audit without value. |
| GET | `/v1/admin/pipeline/usage` | SA/A | `provider,model,from,to,granularity` | Usage ledger/remaining quota; no prompts or raw key. |

#### Audio TTS và media

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/audio/jobs` | SA/A/E | `status,provider,voice,storyId,chapterId,from,to,page/pageSize/cursor` | TTS queue rows; no storage secret. |
| POST | `/v1/admin/audio/jobs` | SA/A/E | `{chapterIds[],provider,voice,format,options,idempotencyKey}` | 202 jobs; synthetic provider cho local/CI. |
| GET | `/v1/admin/audio/jobs/{jobId}` | SA/A/E | — | Job detail/progress/error code. |
| POST | `/v1/admin/audio/jobs/{jobId}/retry` | SA/A/E | `{reason,idempotencyKey}` | 202 new attempt; preserve prior failure audit. |
| POST | `/v1/admin/audio/jobs/{jobId}/cancel` | SA/A | `{reason}` | 200/202 canceled; no delete ready asset. |
| POST | `/v1/admin/audio/chapters/{chapterId}/upload-intent` | SA/A/E | `{fileName,mimeType,byteSize,sha256}` | 201 signed upload intent for manual audio. |
| POST | `/v1/admin/audio/chapters/{chapterId}/upload-complete` | SA/A/E | `{uploadId,title,format,voice?}` | 200 verified manual `AudioTrack`; old track remains until replacement complete. |
| GET | `/v1/admin/audio/tracks/{trackId}/preview-url` | SA/A/E | — | 200 signed expiring URL; no raw storage key. |

#### Audit, cache, SEO và operations

| Method | Path | Role | Query/body | Response và rule |
| --- | --- | --- | --- | --- |
| GET | `/v1/admin/audit-logs` | SA/A | `actorId,action,resourceType,resourceId,requestId,from,to,cursor,limit<=100` | Keyset page; `changes` redacted; export có rate limit/audit. |
| POST | `/v1/admin/cache/story/{slug}/purge` | SA/A | `{reason,confirm}` | 200 `{purgedKeys,status}` hoặc 503 degraded; không `FLUSHALL`. |
| POST | `/v1/admin/cache/catalog/purge` | SA/A | `{reason,confirmPhrase}` | 202 nếu nhiều version/key; audit + operation status. |
| POST | `/v1/admin/seo/sitemap/generate` | SA/A | `{scope,reason,idempotencyKey}` | 202 `operationId`; worker tạo sitemap từ public rows only. |
| GET | `/v1/admin/seo/sitemap/status` | SA/A | — | Last run/count/checksum/status; stale rõ ràng. |
| GET | `/v1/admin/seo/robots/check` | SA/A | — | Parsed product-owned directives + private route assertions. |
| GET | `/v1/admin/operations/{operationId}` | SA/A/E/M theo owner | — | Generic async progress, item counts/errors, no provider secret. |

#### Compatibility aliases bắt buộc

Các route đang có phải tiếp tục hoạt động trong giai đoạn chuyển tiếp và delegate về service/policy mới:

- `POST /v1/admin/stories`
- `POST /v1/admin/stories/{storySlug}/chapters`
- `POST /v1/admin/stories/{storySlug}/audio`
- `PATCH /v1/admin/stories/{storySlug}/visibility`
- `PATCH /v1/admin/comments/{id}`

Legacy alias chỉ nhận slug ở boundary rồi resolve thành opaque ID trong transaction. Không copy thêm business logic vào alias. Khi frontend đã chuyển sang canonical contract, alias có thể deprecated bằng response header/documentation; xóa route là breaking change phải có decision riêng.

### 4.4 Payload contracts chính

~~~json
{
  "title": "Tên truyện",
  "slug": "ten-truyen",
  "alternativeTitle": "Tên khác",
  "authorId": "123",
  "genreIds": ["1", "2"],
  "tagIds": ["4"],
  "description": "Tóm tắt đã được cấp phép.",
  "status": "ongoing",
  "visibility": "draft",
  "featured": false,
  "hot": false,
  "recommended": true,
  "coverAlt": "Ảnh bìa Tên truyện"
}
~~~

Server không tin `id`, `updatedAt`, `wordCount`, `views`, `rating`, `createdBy` trong request. Story create mặc định draft nếu policy không cho publish trực tiếp.

~~~json
{
  "number": 12,
  "title": "Chương mười hai",
  "slug": "",
  "content": "# Tiêu đề\n\nNội dung được cấp phép hoặc synthetic.",
  "contentFormat": "markdown",
  "scheduledPublishAt": null
}
~~~

`slug=""` nghĩa là server generate `chuong-12`; `wordCount` trả trong response sau khi server normalize. Body limit và max chapter length phải là config có giới hạn, không để unbounded.

~~~json
{
  "ids": ["101", "102", "103"],
  "action": "schedule",
  "publishAt": "2026-09-11T12:00:00Z",
  "expectedVersions": {
    "101": 2,
    "102": 4,
    "103": 1
  }
}
~~~

Bulk response:

~~~json
{
  "data": {
    "status": "completed",
    "operationId": null,
    "requested": 3,
    "succeeded": 2,
    "failed": 1,
    "results": [
      {"id": "101", "status": "updated"},
      {"id": "102", "status": "updated"},
      {"id": "103", "status": "failed", "errorCode": "VERSION_CONFLICT"}
    ]
  }
}
~~~

### 4.5 Job state machine và worker contract

~~~text
queued
  -> running (claim with lease)
  -> succeeded
  -> failed (attempt < max -> retry_wait -> queued)
  -> canceled

running + lease expired
  -> retry_wait (reclaim only if heartbeat/lock owner is stale)
```

Generic `job_queue` worker contract:

1. `Claim(ctx, workerID, now)` dùng `FOR UPDATE SKIP LOCKED`, increment attempt, set `locked_at/locked_by`.
2. `Heartbeat(ctx, jobID, workerID)` gia hạn lease ở interval nhỏ hơn lease timeout.
3. Handler phải idempotent theo `idempotency_key` và target checksum.
4. Success/failure update cùng metadata; failure lưu stable `error_code`, message redacted và next retry time.
5. SIGTERM không claim job mới, cancel context, release/retry job đang chạy nếu chưa commit.
6. Startup recovery requeues stale jobs với giới hạn; không xóa job history.

Worker files dự kiến:

~~~text
apps/worker/
  cmd/worker/main.go
  internal/queue/client.go
  internal/queue/claim.go
  internal/jobs/crawl.go
  internal/jobs/import.go
  internal/jobs/translation.go
  internal/jobs/tts.go
  internal/jobs/sitemap.go
  internal/providers/translator.go
  internal/providers/tts.go
  internal/providers/fake.go
  internal/health/heartbeat.go
~~~

Worker không được nhận raw credential qua job payload. Payload chỉ có provider name/model/secretRef và target references.

## 5. Database migration design

### 5.1 Nguyên tắc

- Migrations hiện tại `0001`–`0003` là baseline; không sửa lịch sử migration đã apply. Thêm `0004`, `0005`, `0006` có `.up.sql` và `.down.sql`.
- `ApplyMigrations` đang chạy mỗi file trong transaction và `RollbackLastMigration` đọc file down tương ứng; mọi migration mới phải chạy được trên database đã có seed.
- PostgreSQL giữ UTC `TIMESTAMPTZ`; UI convert timezone hiển thị.
- Các index dùng cho list/admin phải được kiểm tra bằng `EXPLAIN (ANALYZE, BUFFERS)` trên fixture lớn; không tạo index trùng public indexes.
- Raw/source content là dữ liệu production có licensing boundary; repo/test chỉ dùng synthetic fixtures.

### 5.2 `0004_admin_foundation.up.sql`

Migration này mở rộng content/account/moderation/audit và tạo asset/view rollup:

~~~sql
BEGIN;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS banned_by BIGINT,
    ADD COLUMN IF NOT EXISTS ban_reason TEXT;

UPDATE users SET status = 'banned' WHERE status = 'blocked';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check
    CHECK (status IN ('active', 'banned', 'pending'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('reader', 'editor', 'moderator', 'admin', 'super_admin'));

ALTER TABLE users
    ADD CONSTRAINT users_banned_by_fk
    FOREIGN KEY (banned_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ip_address INET,
    ADD COLUMN IF NOT EXISTS user_agent TEXT;

ALTER TABLE authors
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by BIGINT,
    ADD COLUMN IF NOT EXISTS delete_reason TEXT;

ALTER TABLE genres
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

ALTER TABLE tags
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

ALTER TABLE stories
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by BIGINT,
    ADD COLUMN IF NOT EXISTS delete_reason TEXT,
    ADD COLUMN IF NOT EXISTS cover_alt TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS hot BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS recommended BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE stories
    ADD CONSTRAINT stories_deleted_by_fk
    FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE chapters
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS created_by BIGINT,
    ADD COLUMN IF NOT EXISTS updated_by BIGINT,
    ADD COLUMN IF NOT EXISTS published_by BIGINT,
    ADD COLUMN IF NOT EXISTS scheduled_publish_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_by BIGINT,
    ADD COLUMN IF NOT EXISTS delete_reason TEXT,
    ADD COLUMN IF NOT EXISTS content_format TEXT NOT NULL DEFAULT 'markdown',
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE chapters
    ADD CONSTRAINT chapters_content_format_check
    CHECK (content_format IN ('markdown', 'rich_text', 'plain_text')),
    ADD CONSTRAINT chapters_created_by_fk
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    ADD CONSTRAINT chapters_updated_by_fk
    FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
    ADD CONSTRAINT chapters_published_by_fk
    FOREIGN KEY (published_by) REFERENCES users(id) ON DELETE SET NULL,
    ADD CONSTRAINT chapters_deleted_by_fk
    FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE comments
    ADD COLUMN IF NOT EXISTS reviewed_by BIGINT,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS moderation_reason TEXT,
    ADD COLUMN IF NOT EXISTS spam_score NUMERIC(5,4),
    ADD COLUMN IF NOT EXISTS flagged_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_status_check;
ALTER TABLE comments ADD CONSTRAINT comments_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'spam', 'deleted'));
ALTER TABLE comments
    ADD CONSTRAINT comments_reviewed_by_fk
    FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE feedback
    ADD COLUMN IF NOT EXISTS target_type TEXT NOT NULL DEFAULT 'general',
    ADD COLUMN IF NOT EXISTS story_id BIGINT,
    ADD COLUMN IF NOT EXISTS chapter_id BIGINT,
    ADD COLUMN IF NOT EXISTS audio_track_id BIGINT,
    ADD COLUMN IF NOT EXISTS report_type TEXT NOT NULL DEFAULT 'other',
    ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal',
    ADD COLUMN IF NOT EXISTS assigned_to BIGINT,
    ADD COLUMN IF NOT EXISTS resolved_by BIGINT,
    ADD COLUMN IF NOT EXISTS resolution_note TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

UPDATE feedback SET status = 'new' WHERE status = 'open';
UPDATE feedback SET status = 'fixed' WHERE status = 'resolved';
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_status_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_status_check
    CHECK (status IN ('new', 'in_progress', 'fixed', 'closed', 'spam'));
ALTER TABLE feedback ADD CONSTRAINT feedback_target_type_check
    CHECK (
        (target_type = 'general' AND story_id IS NULL AND chapter_id IS NULL AND audio_track_id IS NULL)
        OR (target_type = 'story' AND story_id IS NOT NULL AND chapter_id IS NULL AND audio_track_id IS NULL)
        OR (target_type = 'chapter' AND chapter_id IS NOT NULL AND audio_track_id IS NULL)
        OR (target_type = 'audio_track' AND audio_track_id IS NOT NULL)
    );
ALTER TABLE feedback ADD CONSTRAINT feedback_report_type_check
    CHECK (report_type IN ('content_error', 'typo', 'audio_error', 'dead_link', 'other'));
ALTER TABLE feedback ADD CONSTRAINT feedback_priority_check
    CHECK (priority IN ('low', 'normal', 'high', 'urgent'));
ALTER TABLE feedback
    ADD CONSTRAINT feedback_story_fk FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE SET NULL,
    ADD CONSTRAINT feedback_chapter_fk FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE SET NULL,
    ADD CONSTRAINT feedback_audio_track_fk FOREIGN KEY (audio_track_id) REFERENCES audio_tracks(id) ON DELETE SET NULL,
    ADD CONSTRAINT feedback_assigned_to_fk FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
    ADD CONSTRAINT feedback_resolved_by_fk FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS ip_address INET,
    ADD COLUMN IF NOT EXISTS user_agent TEXT,
    ADD COLUMN IF NOT EXISTS request_id TEXT,
    ADD COLUMN IF NOT EXISTS changes JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE media_assets (
    id BIGSERIAL PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('cover', 'audio', 'import')),
    storage_key TEXT NOT NULL UNIQUE,
    original_name TEXT,
    mime_type TEXT NOT NULL,
    byte_size BIGINT NOT NULL CHECK (byte_size > 0),
    checksum_sha256 TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_ms BIGINT CHECK (duration_ms IS NULL OR duration_ms >= 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'verified', 'rejected', 'deleted')),
    uploaded_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE story_view_daily (
    id BIGSERIAL PRIMARY KEY,
    view_date DATE NOT NULL,
    story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    chapter_id BIGINT REFERENCES chapters(id) ON DELETE CASCADE,
    view_count BIGINT NOT NULL DEFAULT 0 CHECK (view_count >= 0),
    unique_reader_count BIGINT NOT NULL DEFAULT 0 CHECK (unique_reader_count >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX story_view_daily_story_unique
    ON story_view_daily (view_date, story_id) WHERE chapter_id IS NULL;
CREATE UNIQUE INDEX story_view_daily_chapter_unique
    ON story_view_daily (view_date, story_id, chapter_id) WHERE chapter_id IS NOT NULL;

COMMIT;
~~~

Ghi chú: trong triển khai thật, các constraint `ADD` cần được đặt tên ổn định và migration phải kiểm tra database baseline trước khi chạy; không dùng `DROP CONSTRAINT` ngoài constraint mình sở hữu.

### 5.3 `0004_admin_foundation.down.sql`

Rollback phải chuyển giá trị mới về baseline trước khi restore constraint:

~~~sql
BEGIN;

DROP TABLE IF EXISTS story_view_daily;
DROP TABLE IF EXISTS media_assets;

ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_target_type_check;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_report_type_check;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_priority_check;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_story_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_chapter_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_audio_track_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_assigned_to_fk;
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_resolved_by_fk;
UPDATE feedback SET status = 'open' WHERE status IN ('new', 'in_progress');
UPDATE feedback SET status = 'resolved' WHERE status = 'fixed';
ALTER TABLE feedback DROP CONSTRAINT IF EXISTS feedback_status_check;
ALTER TABLE feedback ADD CONSTRAINT feedback_status_check
    CHECK (status IN ('open', 'in_progress', 'resolved', 'spam'));
ALTER TABLE feedback
    DROP COLUMN IF EXISTS target_type,
    DROP COLUMN IF EXISTS story_id,
    DROP COLUMN IF EXISTS chapter_id,
    DROP COLUMN IF EXISTS audio_track_id,
    DROP COLUMN IF EXISTS report_type,
    DROP COLUMN IF EXISTS priority,
    DROP COLUMN IF EXISTS assigned_to,
    DROP COLUMN IF EXISTS resolved_by,
    DROP COLUMN IF EXISTS resolution_note,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS resolved_at,
    DROP COLUMN IF EXISTS closed_at,
    DROP COLUMN IF EXISTS version;

ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_reviewed_by_fk;
ALTER TABLE comments DROP CONSTRAINT IF EXISTS comments_status_check;
UPDATE comments SET status = 'rejected' WHERE status = 'spam';
ALTER TABLE comments ADD CONSTRAINT comments_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'deleted'));
ALTER TABLE comments
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS moderation_reason,
    DROP COLUMN IF EXISTS spam_score,
    DROP COLUMN IF EXISTS flagged_at,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS version;

ALTER TABLE chapters
    DROP CONSTRAINT IF EXISTS chapters_content_format_check,
    DROP CONSTRAINT IF EXISTS chapters_created_by_fk,
    DROP CONSTRAINT IF EXISTS chapters_updated_by_fk,
    DROP CONSTRAINT IF EXISTS chapters_published_by_fk,
    DROP CONSTRAINT IF EXISTS chapters_deleted_by_fk;
ALTER TABLE chapters
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS created_by,
    DROP COLUMN IF EXISTS updated_by,
    DROP COLUMN IF EXISTS published_by,
    DROP COLUMN IF EXISTS scheduled_publish_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS deleted_by,
    DROP COLUMN IF EXISTS delete_reason,
    DROP COLUMN IF EXISTS content_format,
    DROP COLUMN IF EXISTS version;

ALTER TABLE stories DROP CONSTRAINT IF EXISTS stories_deleted_by_fk;
ALTER TABLE stories
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS deleted_by,
    DROP COLUMN IF EXISTS delete_reason,
    DROP COLUMN IF EXISTS cover_alt,
    DROP COLUMN IF EXISTS featured,
    DROP COLUMN IF EXISTS hot,
    DROP COLUMN IF EXISTS recommended;

ALTER TABLE authors
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS deleted_by,
    DROP COLUMN IF EXISTS delete_reason;
ALTER TABLE genres
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS description;
ALTER TABLE tags
    DROP COLUMN IF EXISTS created_at,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS description;

ALTER TABLE audit_logs
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent,
    DROP COLUMN IF EXISTS request_id,
    DROP COLUMN IF EXISTS changes;

ALTER TABLE sessions
    DROP COLUMN IF EXISTS last_used_at,
    DROP COLUMN IF EXISTS revoked_at,
    DROP COLUMN IF EXISTS ip_address,
    DROP COLUMN IF EXISTS user_agent;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_banned_by_fk;
UPDATE users SET status = 'blocked' WHERE status = 'banned';
UPDATE users SET role = 'admin' WHERE role = 'super_admin';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check
    CHECK (status IN ('active', 'blocked', 'pending'));
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('reader', 'editor', 'moderator', 'admin'));
ALTER TABLE users
    DROP COLUMN IF EXISTS last_active_at,
    DROP COLUMN IF EXISTS banned_at,
    DROP COLUMN IF EXISTS banned_by,
    DROP COLUMN IF EXISTS ban_reason;

COMMIT;
~~~

Nếu production đã sử dụng `fixed/closed/spam` hoặc `super_admin`, rollback migration này phải bị chặn bởi preflight thay vì silently downgrade dữ liệu; rollback destructive data state cần operator approval.

### 5.4 `0005_pipeline_jobs.up.sql`

~~~sql
BEGIN;

CREATE TABLE job_queue (
    id BIGSERIAL PRIMARY KEY,
    job_type TEXT NOT NULL CHECK (job_type IN (
        'crawl', 'import', 'translation', 'tts', 'chapter.publish_scheduled',
        'sitemap.generate', 'cache.purge'
    )),
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'retry_wait', 'succeeded', 'failed', 'canceled')),
    idempotency_key TEXT UNIQUE,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    priority SMALLINT NOT NULL DEFAULT 0,
    attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 20),
    available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    locked_at TIMESTAMPTZ,
    locked_by TEXT,
    heartbeat_at TIMESTAMPTZ,
    last_error_code TEXT,
    last_error_message TEXT,
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    canceled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE crawl_sources (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    source_kind TEXT NOT NULL CHECK (source_kind IN ('remote', 'file')),
    base_url TEXT,
    allowlisted_host TEXT,
    license_reference TEXT,
    enabled BOOLEAN NOT NULL DEFAULT false,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        (source_kind = 'file' AND base_url IS NULL AND allowlisted_host IS NULL)
        OR (source_kind = 'remote' AND base_url IS NOT NULL AND allowlisted_host IS NOT NULL)
    )
);

CREATE TABLE crawl_runs (
    id BIGSERIAL PRIMARY KEY,
    source_id BIGINT NOT NULL REFERENCES crawl_sources(id),
    job_id BIGINT REFERENCES job_queue(id) ON DELETE SET NULL,
    input_asset_id BIGINT REFERENCES media_assets(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'completed', 'failed', 'canceled')),
    options JSONB NOT NULL DEFAULT '{}'::jsonb,
    discovered_count INTEGER NOT NULL DEFAULT 0 CHECK (discovered_count >= 0),
    imported_count INTEGER NOT NULL DEFAULT 0 CHECK (imported_count >= 0),
    skipped_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
    failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    error_code TEXT,
    error_message TEXT,
    requested_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE crawl_items (
    id BIGSERIAL PRIMARY KEY,
    run_id BIGINT NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
    external_key TEXT NOT NULL,
    source_url TEXT,
    raw_title TEXT,
    raw_author TEXT,
    raw_content TEXT,
    raw_checksum_sha256 TEXT,
    story_id BIGINT REFERENCES stories(id) ON DELETE SET NULL,
    chapter_id BIGINT REFERENCES chapters(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'discovered'
        CHECK (status IN ('discovered', 'mapped', 'imported', 'skipped', 'failed')),
    error_code TEXT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (run_id, external_key)
);

CREATE TABLE translation_batches (
    id BIGSERIAL PRIMARY KEY,
    job_id BIGINT REFERENCES job_queue(id) ON DELETE SET NULL,
    provider TEXT NOT NULL CHECK (provider IN ('gemini', 'openai', 'fake')),
    model TEXT NOT NULL,
    source_language TEXT NOT NULL,
    target_language TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'translating', 'completed', 'failed', 'canceled')),
    total_items INTEGER NOT NULL DEFAULT 0 CHECK (total_items >= 0),
    completed_items INTEGER NOT NULL DEFAULT 0 CHECK (completed_items >= 0),
    failed_items INTEGER NOT NULL DEFAULT 0 CHECK (failed_items >= 0),
    input_tokens BIGINT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens BIGINT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    requested_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    error_code TEXT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE translation_jobs (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES translation_batches(id) ON DELETE CASCADE,
    job_id BIGINT REFERENCES job_queue(id) ON DELETE SET NULL,
    chapter_id BIGINT REFERENCES chapters(id) ON DELETE SET NULL,
    source_checksum_sha256 TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'completed', 'needs_review', 'failed', 'retry_wait', 'canceled')),
    attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    error_code TEXT,
    error_message TEXT,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (batch_id, chapter_id)
);

CREATE TABLE chapter_translations (
    id BIGSERIAL PRIMARY KEY,
    chapter_id BIGINT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    translation_job_id BIGINT REFERENCES translation_jobs(id) ON DELETE SET NULL,
    source_language TEXT NOT NULL,
    target_language TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    source_content TEXT NOT NULL,
    translated_content TEXT NOT NULL DEFAULT '',
    content_format TEXT NOT NULL DEFAULT 'markdown'
        CHECK (content_format IN ('markdown', 'rich_text', 'plain_text')),
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'translated', 'needs_review', 'approved', 'rejected')),
    is_current BOOLEAN NOT NULL DEFAULT false,
    provider TEXT,
    model TEXT,
    prompt_version TEXT,
    source_checksum_sha256 TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (chapter_id, target_language, version)
);

CREATE UNIQUE INDEX chapter_translations_current_unique
    ON chapter_translations (chapter_id, target_language) WHERE is_current = true;

CREATE TABLE translation_provider_configs (
    id BIGSERIAL PRIMARY KEY,
    provider TEXT NOT NULL CHECK (provider IN ('gemini', 'openai')),
    model TEXT NOT NULL,
    secret_ref TEXT NOT NULL,
    daily_token_quota BIGINT CHECK (daily_token_quota IS NULL OR daily_token_quota >= 0),
    enabled BOOLEAN NOT NULL DEFAULT false,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider, model)
);

CREATE TABLE translation_usage_daily (
    usage_date DATE NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    failure_count INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
    input_tokens BIGINT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens BIGINT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    PRIMARY KEY (usage_date, provider, model)
);

CREATE TABLE audio_jobs (
    id BIGSERIAL PRIMARY KEY,
    job_id BIGINT REFERENCES job_queue(id) ON DELETE SET NULL,
    chapter_id BIGINT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('fpt_ai', 'edge_tts', 'google_cloud_tts', 'synthetic')),
    voice TEXT NOT NULL,
    format TEXT NOT NULL CHECK (format IN ('wav', 'mp3')),
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'ready', 'failed', 'canceled')),
    attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    content_checksum_sha256 TEXT NOT NULL,
    asset_id BIGINT REFERENCES media_assets(id) ON DELETE SET NULL,
    error_code TEXT,
    error_message TEXT,
    requested_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE audio_tracks
    ADD COLUMN IF NOT EXISTS asset_id BIGINT,
    ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'synthetic',
    ADD COLUMN IF NOT EXISTS provider TEXT,
    ADD COLUMN IF NOT EXISTS voice TEXT,
    ADD COLUMN IF NOT EXISTS format TEXT NOT NULL DEFAULT 'wav',
    ADD COLUMN IF NOT EXISTS job_id BIGINT;

ALTER TABLE audio_tracks
    ADD CONSTRAINT audio_tracks_source_type_check
    CHECK (source_type IN ('tts', 'manual', 'synthetic')),
    ADD CONSTRAINT audio_tracks_format_check
    CHECK (format IN ('wav', 'mp3')),
    ADD CONSTRAINT audio_tracks_asset_fk
    FOREIGN KEY (asset_id) REFERENCES media_assets(id) ON DELETE SET NULL,
    ADD CONSTRAINT audio_tracks_job_fk
    FOREIGN KEY (job_id) REFERENCES audio_jobs(id) ON DELETE SET NULL;

COMMIT;
~~~

`crawl_items.raw_content` chỉ được bật ở deployment có license/retention phù hợp; một implementation có thể chuyển raw body sang object storage rồi chỉ lưu `raw_asset_id`, nhưng API/bilingual contract vẫn giữ checksum và access policy.

### 5.5 `0005_pipeline_jobs.down.sql`

~~~sql
BEGIN;

ALTER TABLE audio_tracks
    DROP CONSTRAINT IF EXISTS audio_tracks_source_type_check,
    DROP CONSTRAINT IF EXISTS audio_tracks_format_check,
    DROP CONSTRAINT IF EXISTS audio_tracks_asset_fk,
    DROP CONSTRAINT IF EXISTS audio_tracks_job_fk;
ALTER TABLE audio_tracks
    DROP COLUMN IF EXISTS asset_id,
    DROP COLUMN IF EXISTS source_type,
    DROP COLUMN IF EXISTS provider,
    DROP COLUMN IF EXISTS voice,
    DROP COLUMN IF EXISTS format,
    DROP COLUMN IF EXISTS job_id;

DROP TABLE IF EXISTS audio_jobs;
DROP TABLE IF EXISTS translation_usage_daily;
DROP TABLE IF EXISTS translation_provider_configs;
DROP TABLE IF EXISTS chapter_translations;
DROP TABLE IF EXISTS translation_jobs;
DROP TABLE IF EXISTS translation_batches;
DROP TABLE IF EXISTS crawl_items;
DROP TABLE IF EXISTS crawl_runs;
DROP TABLE IF EXISTS crawl_sources;
DROP TABLE IF EXISTS job_queue;

COMMIT;
~~~

### 5.6 `0006_admin_indexes.up.sql`

Các index dưới đây phục vụ 50.000+ chapter và keyset/list query; số liệu thực tế phải được benchmark trước khi thêm INCLUDE/partial index dư thừa:

~~~sql
BEGIN;

CREATE INDEX stories_admin_list_idx
    ON stories (deleted_at, visibility, updated_at DESC, id DESC)
    INCLUDE (status, featured, hot, recommended, view_count);
CREATE INDEX stories_admin_author_idx
    ON stories (author_id, deleted_at, updated_at DESC);
CREATE INDEX stories_admin_title_trgm_idx
    ON stories USING gin (title gin_trgm_ops);

CREATE INDEX chapters_admin_story_idx
    ON chapters (story_id, deleted_at, number, id);
CREATE INDEX chapters_admin_visibility_idx
    ON chapters (visibility, scheduled_publish_at, updated_at DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX chapters_admin_title_trgm_idx
    ON chapters USING gin (title gin_trgm_ops);

CREATE INDEX users_admin_list_idx
    ON users (status, role, created_at DESC, id DESC);
CREATE INDEX users_last_active_idx
    ON users (last_active_at DESC NULLS LAST, id DESC);
CREATE INDEX sessions_user_active_idx
    ON sessions (user_id, revoked_at, expires_at DESC);

CREATE INDEX comments_admin_queue_idx
    ON comments (status, flagged_at DESC NULLS LAST, created_at DESC, id DESC);
CREATE INDEX feedback_admin_queue_idx
    ON feedback (status, priority, updated_at DESC, id DESC);

CREATE INDEX audit_logs_created_cursor_idx
    ON audit_logs (created_at DESC, id DESC);
CREATE INDEX audit_logs_actor_action_idx
    ON audit_logs (actor_user_id, action, created_at DESC);

CREATE INDEX job_queue_claim_idx
    ON job_queue (priority DESC, available_at, created_at, id)
    WHERE status IN ('queued', 'retry_wait');
CREATE INDEX job_queue_stale_idx
    ON job_queue (locked_at, heartbeat_at)
    WHERE status = 'running';
CREATE INDEX crawl_runs_status_idx
    ON crawl_runs (status, created_at DESC, id DESC);
CREATE INDEX translation_jobs_status_idx
    ON translation_jobs (status, updated_at DESC, id DESC);
CREATE INDEX audio_jobs_status_idx
    ON audio_jobs (status, updated_at DESC, id DESC);
CREATE INDEX translation_usage_provider_date_idx
    ON translation_usage_daily (provider, model, usage_date DESC);

CREATE INDEX story_view_daily_story_date_idx
    ON story_view_daily (story_id, view_date DESC);
CREATE INDEX story_view_daily_date_views_idx
    ON story_view_daily (view_date DESC, view_count DESC, story_id);

COMMIT;
~~~

### 5.7 `0006_admin_indexes.down.sql`

~~~sql
BEGIN;

DROP INDEX IF EXISTS story_view_daily_date_views_idx;
DROP INDEX IF EXISTS story_view_daily_story_date_idx;
DROP INDEX IF EXISTS translation_usage_provider_date_idx;
DROP INDEX IF EXISTS audio_jobs_status_idx;
DROP INDEX IF EXISTS translation_jobs_status_idx;
DROP INDEX IF EXISTS crawl_runs_status_idx;
DROP INDEX IF EXISTS job_queue_stale_idx;
DROP INDEX IF EXISTS job_queue_claim_idx;
DROP INDEX IF EXISTS audit_logs_actor_action_idx;
DROP INDEX IF EXISTS audit_logs_created_cursor_idx;
DROP INDEX IF EXISTS feedback_admin_queue_idx;
DROP INDEX IF EXISTS comments_admin_queue_idx;
DROP INDEX IF EXISTS sessions_user_active_idx;
DROP INDEX IF EXISTS users_last_active_idx;
DROP INDEX IF EXISTS users_admin_list_idx;
DROP INDEX IF EXISTS chapters_admin_title_trgm_idx;
DROP INDEX IF EXISTS chapters_admin_visibility_idx;
DROP INDEX IF EXISTS chapters_admin_story_idx;
DROP INDEX IF EXISTS stories_admin_title_trgm_idx;
DROP INDEX IF EXISTS stories_admin_author_idx;
DROP INDEX IF EXISTS stories_admin_list_idx;

COMMIT;
~~~

### 5.8 Migration and data backfill tasks

1. Backfill `stories.created_at` from earliest known `published_at`/`updated_at` only if product accepts approximation; otherwise set migration time and mark historical dates unknown.
2. Backfill `users.last_active_at` from session `last_used_at` after session column exists; old rows remain null and UI displays “Chưa có dữ liệu”.
3. Map legacy `users.status=blocked` to `banned` only after verifying no code assumes literal `blocked`; update `AccountStore.FindUserBySession` and tests.
4. Map feedback `open -> new`, `resolved -> fixed`; preserve `category` for old records.
5. Add `audio_tracks.source_type=synthetic` for existing fixture tracks; do not pretend they are provider-generated.
6. Run empty-db migrate, seed twice, migration rollback one-by-one, and a fixture with at least 50.000 chapters before release gate.

## 6. Frontend Admin architecture

### 6.1 Route tree

`apps/web/src/app/admin/layout.tsx` là private shell; mọi child route phải nằm dưới `AdminGuard`/server session check và metadata `robots: noindex, nofollow`.

~~~text
apps/web/src/app/admin/
  layout.tsx                         # AdminShell + auth/permission bootstrap
  loading.tsx                        # shell skeleton
  error.tsx                          # route-level recoverable error
  page.tsx                           # redirect/overview dashboard
  dashboard/
    page.tsx
  stories/
    page.tsx                         # filterable story DataTable
    new/page.tsx
    [id]/
      page.tsx                       # story overview
      edit/page.tsx
      chapters/
        page.tsx                     # chapter list + bulk actions
        new/page.tsx
        [chapterId]/
          page.tsx                   # chapter detail/preview
          edit/page.tsx              # Markdown/Rich editor
          bilingual/page.tsx         # optional pipeline link
  authors/
    page.tsx
  genres/
    page.tsx
  tags/
    page.tsx
  comments/
    page.tsx                         # moderation tabs
  feedback/
    page.tsx                         # reports queue
    [id]/page.tsx
  users/
    page.tsx
    [id]/page.tsx
    [id]/sessions/page.tsx
  pipeline/
    page.tsx                         # aggregate hub
    crawl/page.tsx
    imports/page.tsx
    translations/page.tsx
    translations/[id]/page.tsx
    translations/chapters/[chapterId]/page.tsx
    audio/page.tsx
    audio/[jobId]/page.tsx
    providers/page.tsx
    usage/page.tsx
  analytics/
    page.tsx
  logs/
    page.tsx                         # audit logs
  operations/
    cache/page.tsx
    seo/page.tsx
  settings/
    permissions/page.tsx              # SA/A read matrix; no runtime policy editor in MVP
~~~

Canonical UI `id` là `storyId`/`chapterId` từ API response. Public pages tiếp tục dùng `slug`, và nút “Xem public” mới tạo public URL từ slug đã được server trả.

### 6.2 Shared component contract

Đặt trong `apps/web/src/components/admin/`:

| Component | Contract |
| --- | --- |
| `AdminShell` | Sidebar/header/content slot; responsive drawer; không fetch private data ngoài guard. |
| `AdminSidebar` | Menu theo permission; active route; keyboard/focus; mobile close sau navigation. |
| `AdminHeader` | Breadcrumb, actor email/role, refresh, theme, sign out; không hiển thị session token. |
| `AdminGuard` | Load `getAdminMe`, handle 401/403, preserve `next` path. |
| `RoleGate` | Render/disable action theo permission từ server; đây chỉ là UX, server vẫn enforce. |
| `DataTable<T>` | Column config, selection, sort, pagination/cursor, loading/empty/error, mobile card renderer. |
| `FilterBar` | URLSearchParams adapter, clear/apply, debounce q, accessible labels. |
| `BulkActionBar` | Target count, action menu, reason/confirm, progress and partial result. |
| `StatusBadge` | Text + color/icon; supports all domain states and `aria-label`. |
| `ConfirmModal` | Focus trap, destructive copy, optional confirm phrase/reason, Escape/cancel. |
| `Drawer` / `SidePanel` | Filter/detail on mobile/desktop; focus restore and scroll lock. |
| `RichEditor` | Markdown source/preview or sanitized rich mode; autosave draft status; word count; no raw HTML sink. |
| `BilingualEditor` | Raw/translation side-by-side/tabbed; diff/version/conflict/approve. |
| `AudioPreviewPlayer` | signed URL, idle/loading/playing/paused/ended/error; cleanup object URL. |
| `JobStatusBadge` / `JobProgress` | status, attempt, freshness, retry/cancel action by permission. |
| `AuditDiff` | before/after changed fields đã redact; long content chỉ checksum/summary. |
| `Toast` / `InlineError` / `RequestId` | non-blocking feedback + safe request id. |
| `Pagination` | page or cursor mode; preserves all filters/sort. |

Không đưa mọi component vào `globals.css`; ưu tiên `admin.css`/CSS module hoặc class prefix `admin-`. Giữ design direction public hiện tại: blue header/link, dense white/grey surfaces, accessible focus; các token research chỉ là approximate.

### 6.3 Data-fetching boundary

- Thêm `apps/web/src/lib/admin-api.ts` và `apps/web/src/lib/admin-types.ts`; không mở rộng `api.ts` thành file monolith.
- Helper dùng `credentials: include`, `cache: no-store`, parse error envelope và truyền `X-CSRF-Token` cho unsafe methods.
- Read page có thể là Server Component khi forward cookie an toàn; interactive table/form là Client Component. Nếu Next server không forward session đáng tin cậy, dùng client bootstrap sau shell thay vì giả mạo SSR auth.
- Không bật `allowFixtureFallback()` cho admin; nếu local cần demo phải dùng Postgres seed hoặc explicit fake API profile không bao giờ build production.
- Mutation flow:

~~~text
submit -> validate client -> fetch CSRF -> POST/PATCH/DELETE Go API
       -> show pending -> success invalidate local query/state
       -> 409 show conflict/diff
       -> 401 redirect login with next
       -> 403 keep page + hide action
       -> 429 show Retry-After
       -> 5xx show requestId + retry
~~~

### 6.4 Responsive/admin accessibility acceptance

- 1440/1024: sidebar 240–280 px, table đầy đủ, detail panel bên phải nếu có.
- 768: sidebar có thể collapse, table ưu tiên cột, filter wrap.
- 375/320: sidebar thành drawer, table thành stacked cards hoặc horizontal region có accessible labels; action bar không che bottom safe area.
- Không dùng hover là cách duy nhất để biết action; icon phải có accessible name.
- Dialog/Drawer trả focus về trigger; tab không thoát khỏi overlay.
- Screen reader đọc row selection/status/action target; live region thông báo bulk progress.
- Test cả light/dark và `prefers-reduced-motion`.

## 7. Phased implementation roadmap

Mỗi phase phải có working slice, migration up/down, API/OpenAPI update, tests và handoff. Phase sau không che lấp lỗi phase trước. Chỉ claim “complete” sau exit criteria command-backed và browser evidence nếu UI thay đổi.

### Phase 1 — Core Editorial

**Phạm vi bắt buộc:** CRUD truyện/chương, genres/authors/tags, cover asset flow, soft delete/restore, visibility, chapter editor/word count/slug, bulk chapter operations, scheduled publishing, comment moderation.

**Backend tasks:**

1. Tách admin dispatcher/policy/validation khỏi `handler.go`; giữ compatibility aliases.
2. Thêm `admin_models.go`, typed permission matrix và `AdminCatalogStore`/`ModerationStore`.
3. Tạo migrations `0004_admin_foundation` và indexes cần cho story/chapter/comment; nếu pipeline chưa làm thì media asset cover vẫn dùng table nền.
4. Implement story/taxonomy/chapter list/update/soft-delete/restore/visibility/bulk transaction; không dùng `AllStories` cho admin.
5. Implement cover upload intent/complete qua storage interface; local fake/synthetic adapter cho test.
6. Implement scheduler enqueue + worker `chapter.publish_scheduled`.
7. Implement comments list/status/bulk, pending default và bad-word flag deterministic fixture.

**Frontend tasks:**

- `admin/layout.tsx`, shell/guard/sidebar/header/loading/error.
- `stories/*`, taxonomy pages, chapter list/editor/bulk/schedule.
- `comments/page.tsx`, `DataTable`, `ConfirmModal`, `RichEditor`, `BulkActionBar`.
- `admin-api.ts`, types, URL filter adapter; no fixture fallback.

**Verification:**

~~~text
go -C apps/api test ./...
go -C apps/api test -race ./...
go -C apps/api vet ./...
pnpm check:openapi
pnpm lint:web
pnpm typecheck:web
pnpm build:web
git diff --check
~~~

**Exit criteria:**

- Editor tạo/sửa draft story/chapter, server tính word count, public chỉ thấy public content.
- Story filter theo status/visibility/author/genre/search hoạt động với pagination.
- Bulk 100 chapter trả per-item result; ownership/version conflict được chứng minh.
- Schedule publish chạy qua persistent job và recovery test.
- Comment pending không xuất public; moderator approve/reject/spam có audit.
- Mobile 320/375 và desktop 1024/1440 được browser checked; không chỉ dựa vào mock API.

**Non-goal:** user management đầy đủ, real provider crawl/AI/TTS, analytics chart và audit explorer UI.

### Phase 2 — User, RBAC và Moderation

**Phạm vi bắt buộc:** fine-grained RBAC, user list/detail, role/status, ban/unban reason, reset password flow, revoke session, feedback/report queue.

**Backend tasks:**

1. Migration user/session/feedback fields (nếu chưa đưa toàn bộ vào Phase 1), backfill `blocked -> banned`, `open -> new`, `resolved -> fixed`.
2. `admin_users.go` và policy chống privilege escalation; update session lookup không chấp nhận banned/revoked.
3. `moderation.go` feedback/report target mapping, assignment, resolution note, duplicate/link semantics.
4. Rate limit user mutation/reset/feedback; audit role/ban/revoke.

**Frontend tasks:**

- `users/page.tsx`, `users/[id]/*`, role/status/session controls.
- `feedback/page.tsx`, detail/drawer, status/assignment/priority filters.
- RBAC matrix view dưới settings; ẩn action theo permission nhưng test server denial.

**Verification:**

~~~text
go -C apps/api test ./... -run 'Admin|User|Session|Moderation|Feedback'
go -C apps/api test -race ./...
pnpm lint:web
pnpm typecheck:web
pnpm build:web
~~~

**Exit criteria:**

- Reader không gọi được admin route; editor không đổi role; admin không cấp super_admin.
- Ban revokes all sessions; banned session nhận 401 sau refresh.
- Reset production không trả token; fake mail sink test được.
- Comment/feedback queue có đầy đủ new/in_progress/fixed/closed/spam và audit.

**Non-goal:** dynamic permission editor, OAuth/email provider production, recommendation analytics.

### Phase 3 — Automation Pipeline

**Phạm vi bắt buộc:** crawl/import hub, translation batch/jobs, quota/token ledger, bilingual editor, TTS queue, provider/voice selection, manual audio upload, regenerate/retry.

**Backend/worker tasks:**

1. Migrations `0005_pipeline_jobs`; repository claim/heartbeat/retry/idempotency.
2. Worker module thêm DB connection/queue consumer, graceful shutdown, fake provider adapters.
3. Crawl source allow-list/license reference, import preview/parse limit/checksum/duplicate.
4. Translation batches/jobs/versions, provider adapter, usage daily aggregation/quota circuit breaker.
5. TTS jobs/media assets/signed URLs/range preview; preserve ready track on failed replacement.
6. API status endpoints and safe provider config `secretRef`.

**Frontend tasks:**

- `pipeline/page.tsx`, crawl/import/translation/bilingual/providers/usage.
- `pipeline/audio/*`, queue filter, player preview, retry/regenerate/upload flow.
- Long-running operations polling/backoff or SSE only if auth/connection boundary đã test; polling fallback phải bounded.

**Verification:**

~~~text
go -C apps/worker test ./...
go -C apps/worker test -race ./...
go -C apps/api test ./...
go -C apps/api test -race ./...
pnpm lint:web
pnpm typecheck:web
pnpm build:web
~~~

**Exit criteria:**

- Kill/restart worker giữa job không mất hoặc duplicate target; stale lease recovery có test.
- Fake translation/TTS provider chứng minh completed/failed/retry/quota/cancel.
- Bilingual editor có version conflict và approve gate; không tự publish.
- Provider page không trả plaintext secret, prompt hoặc full provider error.
- Manual audio upload và signed preview xác minh MIME/checksum/duration.

**Non-goal:** crawl public site không được phép; production credentials, licensed corpus/audio và provider billing sign-off.

### Phase 4 — Operations, Analytics và SEO

**Phạm vi bắt buộc:** dashboard KPI/chart/top stories, service health, audit log explorer, cache purge, sitemap/robots tools.

**Backend tasks:**

1. Migration `0006_admin_indexes`; analytics atomic daily upsert và query timezone-safe.
2. Enrich audit write path để actor/IP/request/diff là transactionally complete; add redaction tests.
3. Health aggregator cho DB pool/Redis/worker/AI usage; dependency timeout/degraded semantics.
4. Cache purge version-aware; chỉ xóa allow-listed keys.
5. Sitemap generate job/public-only validation; robots check.

**Frontend tasks:**

- `dashboard/page.tsx`, `analytics/page.tsx`, charts accessible dạng table fallback.
- `logs/page.tsx`, AuditDiff/filter/cursor/export confirm.
- `operations/cache/page.tsx`, `operations/seo/page.tsx`, status/progress/retry.

**Verification:**

~~~text
go -C apps/api test ./...
go -C apps/api test -race ./...
go -C apps/worker test ./...
pnpm lint:web
pnpm typecheck:web
pnpm build:web
make smoke-local
make perf-local
~~~

**Exit criteria:**

- Dashboard counts khớp SQL fixture; chart empty/error/degraded được phân biệt.
- Một mutation success luôn có audit row actor/action/target/requestId/diff; test không tìm thấy secret/PII nhạy cảm.
- Cache purge story/catalog không flush Redis toàn database; public response thấy invalidation sau commit.
- Sitemap chỉ chứa public non-deleted routes; robots kiểm tra admin/account disallow.
- Audit/log list keyset không timeout khi dữ liệu lớn; export có giới hạn/audit.

**Non-goal:** production deployment/DNS, legal sign-off, real traffic attribution ngoài daily aggregate.

### Roadmap dependency gates

~~~text
Phase 1 schema/policy
       -> Phase 2 user/session/RBAC
       -> Phase 3 persistent worker/provider adapters
       -> Phase 4 analytics/audit/ops UI
~~~

Không merge Phase 3 nếu Phase 1 ownership/soft-delete và Phase 2 session revoke chưa có test. Không mở provider thật nếu secret manager, quota, license và monitoring chưa được cấp.

## 8. Testing, security và release gates

### 8.1 Backend/API test matrix

| Surface | Required tests |
| --- | --- |
| Policy | Table-driven role/action/target-state matrix; reader/unauthenticated, editor escalation, admin vs SA. |
| Validation | Unknown JSON fields, invalid slug/number/status, body limit, page limit, oversized bulk, invalid date/timezone, invalid upload MIME/checksum. |
| Ownership/IDOR | Chapter thuộc story; feedback target đúng type; audio job chapter; slug alias không trỏ target khác. |
| Auth/CSRF | Missing/invalid CSRF unsafe method, expired/banned/revoked session, 401 vs 403, no token in response. |
| Story/chapter | CRUD, soft delete/restore, visibility, duplicate slug/number, optimistic version conflict, cache invalidation hook. |
| Bulk | partial failure, transaction/lock, renumber temporary values, sync/async threshold, idempotent retry. |
| Schedule | future publish, manual publish, unpublish, stale job lease, restart recovery, UTC/timezone. |
| Moderation | pending public exclusion, spam flag/status, feedback status transition/reason, bulk partial result. |
| Pipeline | fake providers, token accounting, quota stop, retry/backoff/max attempts, no duplicate current translation/audio. |
| Audit | actor/IP/request/diff, transaction rollback means no success audit, redaction of secret/password/body. |
| SQL/migration | empty DB up, existing seed up, seed twice, down in order, `PRAGMA` equivalent PostgreSQL checks (`CHECK`, FKs, indexes), EXPLAIN. |

### 8.2 Frontend/browser test matrix

- Admin login success/expired session/forbidden role.
- Story list filter -> reload/back-forward preserves query.
- Create/edit draft -> unsaved warning -> save -> audit visible.
- Chapter bulk action -> confirm -> progress -> partial result -> retry failed.
- Schedule -> derived badge -> simulated worker publish -> public link update.
- Comment tab and feedback status transitions.
- User ban -> session invalidation -> redirect.
- Translation bilingual desktop side-by-side/mobile tabs; version conflict.
- TTS queue preview states and manual upload failure/success.
- Dashboard widget degraded state; audit filter/cursor; cache purge confirm phrase.
- Keyboard-only tab order, dialog focus trap, aria names/live region, light/dark, reduced motion.
- Viewports 320, 375, 768, 1024, 1440; screenshots cho critical routes.

Test UI thật phải mount app chạy với Postgres/Redis/worker fixture và quan sát request/DOM/media state; test tên “E2E” hoặc mock API không đủ để claim authenticated admin behavior.

### 8.3 Security checklist

- [ ] Central `requireAdmin` + per-action policy server-side; frontend RoleGate chỉ là convenience.
- [ ] Cookie session HttpOnly/Secure/SameSite theo environment; unsafe method CSRF.
- [ ] Banned/revoked session không authenticate; ban transaction revoke all.
- [ ] Slug/id/story/chapter relationship validated in repository transaction.
- [ ] Query filters allow-list; parameterized SQL; no user-supplied raw `ORDER BY`/`LIMIT`.
- [ ] Upload MIME/magic bytes/size/dimensions/duration/checksum validated; storage key server-generated.
- [ ] Signed expiring media/upload URLs; no arbitrary external URL proxy.
- [ ] Crawler source host/license allow-list; no CAPTCHA/anti-bot/rate-limit bypass.
- [ ] API keys only secret refs; no value in DB/log/audit/browser/job payload.
- [ ] Audit diff redacts password/token/secret/raw prompt and large private body.
- [ ] Admin response no-store; private data absent from public cache/sitemap.
- [ ] Admin mutation rate limits and idempotency keys; Retry-After on 429.
- [ ] Dependency health details redacted; request IDs safe and bounded.

## 9. File ownership và implementation map

| Area | Create/modify | Responsibility | Owner phase |
| --- | --- | --- | --- |
| Domain contract | `apps/api/internal/domain/admin_models.go`, `policy.go`, `models.go` | enum/request/response/policy; preserve public model compatibility | 1–2 |
| Repository contracts | `apps/api/internal/repository/contracts.go` | split admin catalog/user/moderation/pipeline/analytics interfaces | 1–4 |
| PostgreSQL | `postgres_admin_catalog.go`, `postgres_admin_users.go`, `postgres_moderation.go`, `postgres_pipeline.go`, `postgres_analytics.go`, `postgres_uploads.go` | parameterized SQL, transactions, keyset, claim/heartbeat | 1–4 |
| HTTP | `apps/api/internal/httpapi/handler.go`, new `admin*.go` | dispatch, auth context, validation, response mapping | 1–4 |
| Migrations | `apps/api/migrations/0004*`, `0005*`, `0006*`, README | reversible schema/backfill/index notes | 1–4 |
| API contract | `docs/api/openapi.json`, `scripts/validate-openapi.mjs`, `docs/api/README.md` | document all canonical/legacy routes and roles/statuses | 1–4 |
| Worker | `apps/worker/go.mod`, `cmd/worker/main.go`, `internal/queue`, `internal/jobs`, `internal/providers` | durable job execution/retry/heartbeat/provider adapter | 1/3/4 |
| Web API | `apps/web/src/lib/admin-api.ts`, `admin-types.ts`, `api.ts` only if shared helper extraction needed | no-store authenticated requests, CSRF/error/idempotency | 1–4 |
| Web routes | `apps/web/src/app/admin/**` | private pages/forms/tables/state | 1–4 |
| Web components | `apps/web/src/components/admin/**`, admin CSS | shared accessible admin primitives | 1–4 |
| Seed/test fixtures | `apps/api/internal/repository/seed.go`, test helpers, worker fake providers | synthetic only; no source corpus/credentials | 1–4 |
| Documentation/handoff | `docs/tasks/ADMIN_FEATURE_PLAN.md`, `.agents/templates/handoff.md` | decision/gap/evidence handoff | every phase |

Do not assign the same file to parallel workers without an explicit owner. Cross-cutting changes to `handler.go`, `contracts.go`, `openapi.json` and migrations need one integration owner.

## 10. Explicit non-goals và unresolved decisions

### Non-goals

- Không copy story corpus, audio, branding asset hoặc private data của XTruyen nguồn.
- Không bypass authentication, CAPTCHA, access control, rate limit hoặc anti-bot.
- Không lưu API key plaintext, password, session token hoặc raw provider prompt.
- Không đưa admin/private routes vào public sitemap/cache.
- Không tự động deploy/commit/push/merge production từ kế hoạch này.
- Không xây dynamic permission editor, billing, recommendation ML hoặc multi-tenant admin trong MVP.
- Không coi synthetic WAV/fake translation là bằng chứng provider production.

### Cần product/infrastructure sign-off trước khi implement tương ứng

| Decision | Blocked until |
| --- | --- |
| Remote crawler source | Có source allow-list, licensing/permission, timeout/rate-limit contract và legal owner. |
| Gemini/OpenAI credentials | Có secret manager/reference contract, quota/billing owner, redaction và circuit breaker. |
| FPT/Edge/Google TTS | Có provider account/terms, voice catalog, signed media storage và cost/quota policy. |
| Cover/audio storage | Có object storage, malware/content validation, retention/CDN/signed URL contract. |
| Email reset | Có authorized mail provider hoặc fake mail sink staging; không log raw reset token. |
| Reader analytics unique count | Chọn anonymous/device privacy contract; hiện daily aggregate `unique_reader_count` là product decision. |
| Physical purge | Có retention period, legal/backup policy và operator approval; default chỉ soft delete. |

## 11. Handoff checklist

Mỗi phase handoff phải dựa trên `.agents/templates/handoff.md` và bao gồm:

- Summary thay đổi/verification, không dùng “implemented” nếu chỉ mới có mock.
- Changed files/areas và owner.
- Research/spec references, evidence labels và conflict đã ghi.
- Acceptance criteria checked/unchecked.
- Exact commands, exit code, counts và browser screenshots nếu UI.
- Parity status: `MATCH` chỉ cho behavior đã chứng minh; admin feature mới thường là `ACCEPTED_DIFFERENCE` hoặc `INFERRED`.
- Remaining risks: auth/private/media/provider/legal/deployment.
- Recommended next task và gate rõ ràng.

**Definition of ready for implementation:** plan này được duyệt (đã xác nhận hướng 1 và secret-reference), code owner tạo task-spec riêng cho từng phase, rồi mới bắt đầu TDD/migration/API/UI work. Không xem tài liệu này là bằng chứng feature đã được triển khai.