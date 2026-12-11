# Checklist Triển Khai Production Wave 2 (Worker Scheduler, Covers & Audio Upload)

Tài liệu này tổng hợp các bước cấu hình và vận hành bắt buộc khi triển khai **Wave 2** lên môi trường production (`deploy/compose.yaml`).

---

## 1. Biến môi trường (`deploy/.env`)

Đảm bảo file `deploy/.env` trên VPS có đầy đủ các biến Wave 1 và bổ sung các biến Wave 2 sau:

```dotenv
# Bảo mật giao tiếp nội bộ giữa worker -> api (bắt buộc cho scheduled chapter publishing)
# Sinh token ngẫu nhiên đủ mạnh, ví dụ: openssl rand -hex 32
WORKER_INTERNAL_TOKEN=replace-with-strong-random-token

# Chu kỳ chạy scheduler của worker (giây, mặc định 30)
WORKER_INTERVAL_SECONDS=30

# Thư mục lưu ảnh bìa truyện trong container API (được mount volume xtruyen-covers)
COVERS_DIR=/app/data/covers

# Chỉ bật true ở môi trường dev/test khi không có edge-tts; production giữ false
TTS_FALLBACK_WAV=false
```

> **Lưu ý bảo mật:** Tuyệt đối không commit `deploy/.env`, không in `WORKER_INTERNAL_TOKEN` vào log hoặc đưa vào CI output. Nếu thiếu `WORKER_INTERNAL_TOKEN`, service `worker` ở chế độ daemon sẽ ghi log cảnh báo và bỏ qua job `publish-due` thay vì crash, còn chế độ `WORKER_RUN_ONCE=true` sẽ trả lỗi thoát non-zero.

---

## 2. Cấu hình Reverse Proxy cho Upload Audio (tối đa 50MB)

Wave 2 hỗ trợ upload file audio dung lượng lớn (tối đa **50MB/file**) từ Admin lên API. Cần cấu hình reverse proxy cho phép kích thước body và timeout đủ lớn:

### Nginx (nếu chạy Nginx phía trước stack Docker)

Thêm vào block `server` / `location` trỏ tới API (`127.0.0.1:18111`):

```nginx
client_max_body_size 60m;
proxy_read_timeout 180s;
proxy_send_timeout 180s;
```

- `client_max_body_size 60m;` — chừa phần overhead multipart header bên cạnh giới hạn 50MB của file audio.
- `proxy_read_timeout 180s;` — tránh HTTP `504 Gateway Timeout` khi upload file 50MB qua mạng chậm hoặc khi API xử lý lưu đĩa.

*(Nếu dùng `deploy/caddy-site.caddyfile`, `read_timeout 180s` và `write_timeout 180s` đã được cấu hình sẵn cho tuyến `/v1*`.)*

---

## 3. Docker Volumes & Sao lưu (Backup)

`deploy/compose.yaml` sử dụng 4 named volumes:
- `xtruyen-postgres`: dữ liệu PostgreSQL
- `xtruyen-redis`: cache/session Redis
- `xtruyen-audio`: tệp audio chương truyện (`/app/data/audio`)
- `xtruyen-covers`: tệp ảnh bìa truyện (`/app/data/covers`)

### Quy trình backup volume `xtruyen-audio` và `xtruyen-covers`

Ngoài `pg_dump` cho PostgreSQL, cần backup định kỳ hai volume media trước khi nâng cấp hoặc chuyển VPS:

```bash
BACKUP_DIR="/home/ryan/xtruyen-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

docker run --rm \
  -v xtruyen_xtruyen-audio:/data:ro \
  -v "$BACKUP_DIR":/backup \
  alpine:3.22 tar czf /backup/xtruyen-audio.tar.gz -C /data .

docker run --rm \
  -v xtruyen_xtruyen-covers:/data:ro \
  -v "$BACKUP_DIR":/backup \
  alpine:3.22 tar czf /backup/xtruyen-covers.tar.gz -C /data .
```

> Kiểm tra tên volume thực tế bằng `docker volume ls | grep xtruyen` trước khi chạy lệnh restore/backup.

---

## 4. Quy trình Local TTS -> Upload Production

Khi tạo audio bằng TTS trên máy cá nhân (local) để tránh tải CPU/network cho VPS:

1. **Sinh audio ở local**: chạy công cụ TTS local (ví dụ `edge-tts` hoặc pipeline TTS nội bộ) xuất ra định dạng chuẩn (`.mp3` / `.wav`, dung lượng **<= 50MB/chương**).
2. **Kiểm tra trước khi upload**: nghe thử đoạn đầu/cuối và xác nhận kích thước file không vượt giới hạn 50MB.
3. **Upload qua Admin**: đăng nhập `https://admin.novellathai.com`, mở truyện/chương tương ứng và upload file audio đã tạo.
4. **Xác nhận phân phối**: kiểm tra player trên web public phát được audio mới và theo dõi log API không có lỗi `413 Request Entity Too Large` hay `504`.

---

## 5. Build, Triển khai & Kiểm tra sau Deploy

```bash
# 1. Kiểm tra cú pháp compose trước khi deploy
docker compose -f deploy/compose.yaml --env-file deploy/.env config --quiet

# 2. Build và khởi động toàn bộ stack (bao gồm api và worker)
docker compose -f deploy/compose.yaml --env-file deploy/.env build --pull api web admin worker
docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --remove-orphans

# 3. Kiểm tra trạng thái container và log worker
docker compose -f deploy/compose.yaml ps
docker compose -f deploy/compose.yaml logs --tail=50 worker
```

Xác nhận trong log `worker` có dòng khởi động `"xtruyen worker started"` với `"token_configured":true`, `"jobs":["publish-due","sitemap-refresh"]` và không có lỗi `401` khi gọi `POST /v1/internal/scheduler/publish-due`.
