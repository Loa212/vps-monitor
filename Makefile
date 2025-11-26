IMAGE ?= vps-monitor
ENV_FILE ?= .env

.PHONY: run build docker-build docker-run

run:
	bun run src/index.ts

build:
	bun build src/index.ts --outfile dist/index.js

docker-build:
	docker build -t $(IMAGE) .

docker-run:
	docker run --rm \
		--env-file $(ENV_FILE) \
		--mount type=bind,source=/proc,target=/host_proc,readonly \
		$(IMAGE)
