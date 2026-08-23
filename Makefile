.PHONY: api-run api-test api-format-check api-openapi worker-test web-install web-dev web-check smoke-local perf-local infra-up infra-down

api-run:
	go -C apps/api run ./cmd/api

api-test:
	go -C apps/api test ./...

api-format-check:
	test -z "$$(gofmt -l apps/api)"

api-openapi:
	pnpm check:openapi

worker-test:
	go -C apps/worker test ./...

smoke-local:
	./scripts/smoke-local.sh

perf-local:
	./scripts/perf-local.sh

web-install:
	pnpm install

web-dev:
	pnpm dev:web

web-check:
	pnpm check:web

infra-up:
	docker compose up -d

infra-down:
	docker compose down
