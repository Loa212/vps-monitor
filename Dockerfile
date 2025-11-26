FROM oven/bun:latest

WORKDIR /app

COPY bun.lock package.json tsconfig.json ./
COPY src ./src
COPY README.md ./

RUN bun install

CMD ["bun", "run", "src/index.ts"]
