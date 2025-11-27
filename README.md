# vps-monitor

Minimal Bun-based monitor that reads host metrics from a bind mounted `/proc` (`/host_proc` in the container) and sends Telegram alerts whenever load or memory usage crosses configured thresholds.

## Configuration

Runtime configuration is validated with Zod in `src/env.ts`. Provide the following variables (for example via `.env`):

```ini
TG_TOKEN=123456789:abcdef
TG_CHAT=123456789
# optional overrides
LOAD_THRESHOLD=0.9
MEM_THRESHOLD=0.9
INTERVAL_MS=60000
HOST_PROC_ROOT=/host_proc  # change if you mount the host /proc elsewhere
```

### Telegram setup

1. Open Telegram and start a chat with [@BotFather](https://t.me/botfather). Run `/start` if needed, then `/newbot`, and follow the prompts to get a `TG_TOKEN`.
2. Add the new bot to the group or user chat you plan to monitor. Send any message so the chat exists.
3. Visit `https://api.telegram.org/bot<token>/getUpdates` in a browser (replace `<token>` with your bot token) and grab the `chat.id` from the JSON payload, then set it as `TG_CHAT`.

## Development

```bash
bun install
make run          # bun run src/index.ts
make build        # emits dist/index.js
```

## Docker

```bash
make docker-build          # builds the Bun runtime image
make docker-run            # runs it with /proc bind mounted to /host_proc
```

`make docker-run` expects a `.env` file in the project root and will mount the host `/proc` as read-only at `/host_proc` so the container can inspect the host kernel metrics.

## Coolify deployment checklist

1. Create a new **Bun** service and keep the default Nixpacks buildpack.
2. Provide the required environment variables in the UI (see Configuration section).
3. Add an extra volume:
   - host path: `/proc`
   - container path: `/host_proc`
   - mode: read-only
4. Deploy; Coolify will run `bun run src/index.ts` as defined in the Dockerfile/Makefile.
