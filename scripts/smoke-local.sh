#!/usr/bin/env bash
set -euo pipefail

API_URL="${API_URL:-http://127.0.0.1:8080}"
WEB_URL="${WEB_URL:-http://127.0.0.1:3000}"

check_status() {
  local expected="$1" url="$2" actual
  shift 2
  actual="$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' --location "$@" "$url")"
  [[ "$actual" == "$expected" ]] || { echo "FAIL $url expected=$expected actual=$actual" >&2; exit 1; }
  echo "PASS $actual $url"
}

check_status 200 "$API_URL/healthz"
check_status 200 "$API_URL/readyz"
check_status 200 "$API_URL/v1/home"
check_status 200 "$API_URL/v1/stories?pageSize=50"
check_status 206 "$API_URL/v1/audio/duong-den-cau-chuyen-3/chuong-1/stream" \
  -H "Range: bytes=0-63"
check_status 200 "$WEB_URL/"
check_status 200 "$WEB_URL/truyen/duong-den-cau-chuyen-3/"
check_status 200 "$WEB_URL/truyen/duong-den-cau-chuyen-3/chuong-1/"
check_status 404 "$WEB_URL/truyen/not-found/"
echo "Local smoke passed"
