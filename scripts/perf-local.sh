#!/usr/bin/env bash
set -euo pipefail

API_URL="${API_URL:-http://127.0.0.1:8080}"
WEB_URL="${WEB_URL:-http://127.0.0.1:3000}"

measure() {
  local name="$1" url="$2"
  curl --silent --show-error --location --output /dev/null --write-out "${name} status=%{http_code} total_seconds=%{time_total}\n" "$url"
}

measure api_health "$API_URL/healthz"
measure api_home "$API_URL/v1/home"
measure api_catalog "$API_URL/v1/stories?pageSize=50"
measure web_home "$WEB_URL/"
measure web_story "$WEB_URL/truyen/duong-den-cau-chuyen-3/"
