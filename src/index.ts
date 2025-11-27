import os from "node:os";
import { env } from "./env";

const HOST_PROC_ROOT = process.env.HOST_PROC_ROOT ?? "/host_proc";
const CONTAINER_PROC_ROOT = "/proc";
const ALERT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

type Metrics = {
  hostLoad: number;
  hostMem: number;
  serviceLoad: number;
  serviceMem: number;
};

const serviceCores = os.availableParallelism?.() ?? os.cpus().length;
let hostProcFallbackLogged = false;

function logHostFallback(error: unknown) {
  if (hostProcFallbackLogged) return;
  hostProcFallbackLogged = true;
  console.warn(
    `[monitor] host /proc not accessible at ${HOST_PROC_ROOT}, falling back to container /proc. Mount /proc -> ${HOST_PROC_ROOT} to track host metrics.`,
    error,
  );
}
let lastAlertTime = 0;
let running = true;

async function readProcFile(path: string): Promise<string> {
  try {
    return await Bun.file(path).text();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${path}: ${reason}`);
  }
}

async function readLoadAverage(root: string): Promise<number> {
  const text = await readProcFile(`${root}/loadavg`);
  const trimmed = text.trim();
  
  if (!trimmed) {
    throw new Error(`Empty loadavg file in ${root}/loadavg`);
  }
  
  const first = trimmed.split(/\s+/)[0];
  
  if (!first) {
    throw new Error(`No load average value found in ${root}/loadavg`);
  }
  
  const load = Number.parseFloat(first);
  
  if (!Number.isFinite(load) || load < 0) {
    throw new Error(`Invalid load average "${first}" in ${root}/loadavg`);
  }
  
  return load;
}

async function readMemUsage(root: string): Promise<number> {
  const text = await readProcFile(`${root}/meminfo`);
  const values = new Map<string, number>();

  for (const line of text.split("\n")) {
    const [label, raw] = line.split(":");
    if (!label || !raw) continue;
    
    const value = Number.parseInt(raw.trim(), 10);
    if (Number.isFinite(value)) {
      values.set(label.trim(), value);
    }
  }

  const total = values.get("MemTotal");
  const available = values.get("MemAvailable") ?? values.get("MemFree");
  
  if (!total || !available || total === 0) {
    throw new Error(`Meminfo in ${root}/meminfo is missing MemTotal or MemAvailable`);
  }

  return 1 - available / total;
}

async function detectHostCores(): Promise<number> {
  try {
    const content = await readProcFile(`${HOST_PROC_ROOT}/cpuinfo`);
    const cores = content
      .split("\n")
      .filter((line) => line.startsWith("processor"))
      .length;

    if (cores > 0) {
      return cores;
    }
  } catch (error) {
    logHostFallback(error);
  }

  return serviceCores;
}

async function readHostLoadAverage(): Promise<number> {
  try {
    return await readLoadAverage(HOST_PROC_ROOT);
  } catch (error) {
    logHostFallback(error);
    return await readLoadAverage(CONTAINER_PROC_ROOT);
  }
}

async function readHostMemUsage(): Promise<number> {
  try {
    return await readMemUsage(HOST_PROC_ROOT);
  } catch (error) {
    logHostFallback(error);
    return await readMemUsage(CONTAINER_PROC_ROOT);
  }
}

async function collectMetrics(): Promise<Metrics> {
  const [hostLoad, hostMem, serviceLoad, serviceMem] = await Promise.all([
    readHostLoadAverage(),
    readHostMemUsage(),
    readLoadAverage(CONTAINER_PROC_ROOT),
    readMemUsage(CONTAINER_PROC_ROOT),
  ]);

  return { hostLoad, hostMem, serviceLoad, serviceMem };
}

async function sendTelegramMessage(text: string) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TG_CHAT, text }),
    },
  );

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Telegram API error (${response.status}): ${details}`);
  }
}

function formatMetrics(metrics: Metrics, hostCores: number): string {
  const fmtLoad = (load: number, cores: number) =>
    `${load.toFixed(2)} / ${(cores * env.LOAD_THRESHOLD).toFixed(2)}`;
  const fmtMem = (value: number) => `${(value * 100).toFixed(1)}%`;

  return [
    `host: load=${fmtLoad(metrics.hostLoad, hostCores)}, mem=${fmtMem(metrics.hostMem)}`,
    `srv : load=${fmtLoad(metrics.serviceLoad, serviceCores)}, mem=${fmtMem(metrics.serviceMem)}`,
  ].join("\n");
}

function exceedsThreshold(metrics: Metrics, hostCores: number): boolean {
  const hostLoadLimit = hostCores * env.LOAD_THRESHOLD;
  const serviceLoadLimit = serviceCores * env.LOAD_THRESHOLD;

  return (
    metrics.hostLoad >= hostLoadLimit ||
    metrics.hostMem >= env.MEM_THRESHOLD ||
    metrics.serviceLoad >= serviceLoadLimit ||
    metrics.serviceMem >= env.MEM_THRESHOLD
  );
}

async function main() {
  const hostCores = await detectHostCores();
  const metrics = await collectMetrics();

  await sendTelegramMessage(
    [
      `monitor started (interval=${env.INTERVAL_MS}ms, load threshold=${env.LOAD_THRESHOLD}, mem threshold=${env.MEM_THRESHOLD})`,
      formatMetrics(metrics, hostCores),
    ].join("\n"),
  );

  while (running) {
    try {
      const latest = await collectMetrics();

      if (exceedsThreshold(latest, hostCores)) {
        const now = Date.now();
        if (now - lastAlertTime >= ALERT_COOLDOWN_MS) {
          await sendTelegramMessage(`⚠️ resource alert\n${formatMetrics(latest, hostCores)}`);
          lastAlertTime = now;
        }
      }
    } catch (error) {
      console.error("[monitor] cycle failed:", error);
    }

    await Bun.sleep(env.INTERVAL_MS);
  }

  console.log("[monitor] shutdown complete");
}

process.on("SIGINT", () => {
  console.log("[monitor] shutting down...");
  running = false;
});

process.on("SIGTERM", () => {
  console.log("[monitor] shutting down...");
  running = false;
});

main().catch((error) => {
  console.error("[monitor] fatal:", error);
  process.exitCode = 1;
});
