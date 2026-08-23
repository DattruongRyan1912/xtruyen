.PHONY: api-run api-test api-format-check web-install web-dev web-check infra-up infra-down

api-run:
	go -C apps/api run ./cmd/api

api-test:
	go -C apps/api test ./...

api-format-check:
	test -z "$$(gofmt -l apps/api)"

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
