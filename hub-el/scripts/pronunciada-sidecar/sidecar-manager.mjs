import { execFileSync, spawn } from "child_process";
import fs from "fs";
import path from "path";

const DEFAULT_SERVER_URL = "http://127.0.0.1:8001";
const DEFAULT_STARTUP_TIMEOUT_MS = 15000;
const HEALTH_POLL_INTERVAL_MS = 350;
const HEALTH_REQUEST_TIMEOUT_MS = 1500;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function parseBooleanFlag(rawValue) {
  if (typeof rawValue !== "string") return null;
  const normalized = rawValue.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return null;
}

function resolvePythonExecutable(projectDir) {
  const envPython = process.env.PRONUNCIADA_PYTHON_PATH?.trim();
  if (envPython) {
    if (envPython.includes("/") || envPython.includes("\\")) {
      return path.isAbsolute(envPython)
        ? envPython
        : path.resolve(projectDir, envPython);
    }
    return envPython;
  }

  const sidecarDir = path.join(projectDir, "scripts", "pronunciada-sidecar");
  const candidates = [
    path.join(sidecarDir, ".venv", "Scripts", "python.exe"),
    path.join(sidecarDir, "venv", "Scripts", "python.exe"),
    path.join(sidecarDir, ".venv", "bin", "python"),
    path.join(sidecarDir, "venv", "bin", "python"),
    path.join(projectDir, ".venv", "Scripts", "python.exe"),
    path.join(projectDir, "venv", "Scripts", "python.exe"),
    path.join(projectDir, ".venv", "bin", "python"),
    path.join(projectDir, "venv", "bin", "python"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return process.platform === "win32" ? "python" : "python3";
}

function resolveCacheDirectory(projectDir, pythonExe) {
  const envCache = process.env.PRONUNCIADA_CACHE?.trim();
  if (envCache) {
    return path.isAbsolute(envCache)
      ? envCache
      : path.resolve(projectDir, envCache);
  }

  if (path.isAbsolute(pythonExe)) {
    const venvRoot = path.dirname(path.dirname(pythonExe));
    const siblingCache = path.join(path.dirname(venvRoot), "cache");
    if (fs.existsSync(siblingCache)) {
      return siblingCache;
    }
  }

  return undefined;
}

function parseLoopbackUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "http:") {
      return { valid: false, reason: "PRONUNCIADA_SERVER_URL must use http:// for local sidecar." };
    }
    const hostname = url.hostname.toLowerCase();
    if (!LOOPBACK_HOSTS.has(hostname)) {
      return {
        valid: false,
        reason: `Refusing autostart for non-loopback host "${hostname}".`,
      };
    }
    const port = url.port || "8001";
    return {
      valid: true,
      baseUrl: `${url.protocol}//${url.hostname}:${port}`,
      hostname: url.hostname === "localhost" ? "127.0.0.1" : url.hostname,
      port,
    };
  } catch {
    return { valid: false, reason: "Invalid PRONUNCIADA_SERVER_URL format." };
  }
}

export function createPronunciadaSidecarManager({ projectDir, dev }) {
  let ownedChild = null;
  let shuttingDown = false;
  let stoppedLogged = false;

  const provider = (process.env.PRONUNCIATION_PROVIDER || "azure").trim().toLowerCase();
  const autostartFlag = parseBooleanFlag(process.env.PRONUNCIADA_AUTOSTART);
  const shouldAutostart =
    provider === "pronunciada" &&
    (autostartFlag !== null ? autostartFlag : dev === true);

  const rawServerUrl = (process.env.PRONUNCIADA_SERVER_URL || DEFAULT_SERVER_URL).trim();
  const parsedUrl = parseLoopbackUrl(rawServerUrl);
  const healthUrl = parsedUrl.valid ? `${parsedUrl.baseUrl}/health` : null;

  async function checkHealth() {
    if (!healthUrl) return null;
    try {
      const response = await fetch(healthUrl, {
        method: "GET",
        signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
      if (!response.ok) return null;
      const data = await response.json().catch(() => null);
      if (
        data &&
        data.status === "ok" &&
        data.engine === "pronunciada" &&
        data.scorer_loaded === true &&
        data.auth_configured === true
      ) {
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function stop() {
    if (!ownedChild) {
      return;
    }

    shuttingDown = true;
    const child = ownedChild;
    const pid = child.pid;
    ownedChild = null;

    try {
      if (child.exitCode === null && !child.killed) {
        if (process.platform === "win32" && pid) {
          try {
            execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
              stdio: "ignore",
              windowsHide: true,
            });
          } catch {
            try {
              child.kill();
            } catch {
              // Process already exited
            }
          }
        } else {
          child.kill("SIGTERM");
        }
      }
    } catch {
      // Ignore cleanup errors on already-exited child
    }

    if (!stoppedLogged) {
      stoppedLogged = true;
      console.log("[Pronunciada] Sidecar stopped.");
    }
  }

  async function start() {
    if (!shouldAutostart) {
      return { started: false, skipped: true, reason: "autostart disabled" };
    }

    if (!parsedUrl.valid) {
      console.error(`[Pronunciada] Startup failed: ${parsedUrl.reason}`);
      return { started: false, ready: false, reason: parsedUrl.reason };
    }

    // Do not spawn a second instance if a healthy sidecar is already listening
    const existingHealth = await checkHealth();
    if (existingHealth) {
      const versionLabel = existingHealth.version ? `v${existingHealth.version}` : "ready";
      console.log(`[Pronunciada] Ready - ${versionLabel}`);
      return {
        started: false,
        ready: true,
        reusedExisting: true,
        version: existingHealth.version || null,
      };
    }

    const token = process.env.PRONUNCIADA_INTERNAL_TOKEN?.trim() || "";
    if (!token) {
      const msg = "PRONUNCIADA_INTERNAL_TOKEN is not configured.";
      console.error(`[Pronunciada] Startup failed: ${msg}`);
      return { started: false, ready: false, reason: msg };
    }

    const serverPyPath = path.join(
      projectDir,
      "scripts",
      "pronunciada-sidecar",
      "server.py"
    );
    if (!fs.existsSync(serverPyPath)) {
      const msg = "Sidecar entrypoint scripts/pronunciada-sidecar/server.py not found.";
      console.error(`[Pronunciada] Startup failed: ${msg}`);
      return { started: false, ready: false, reason: msg };
    }

    const pythonExe = resolvePythonExecutable(projectDir);
    if (path.isAbsolute(pythonExe) && !fs.existsSync(pythonExe)) {
      const msg = `Python executable not found at ${pythonExe}.`;
      console.error(`[Pronunciada] Startup failed: ${msg}`);
      return { started: false, ready: false, reason: msg };
    }

    const cacheDir = resolveCacheDirectory(projectDir, pythonExe);
    const childEnv = {
      ...process.env,
      PRONUNCIADA_HOST: parsedUrl.hostname,
      PRONUNCIADA_PORT: parsedUrl.port,
      PRONUNCIADA_INTERNAL_TOKEN: token,
      ...(cacheDir ? { PRONUNCIADA_CACHE: cacheDir } : {}),
      PYTHONUNBUFFERED: "1",
    };

    shuttingDown = false;
    stoppedLogged = false;
    console.log("[Pronunciada] Starting sidecar...");

    let earlyExitInfo = null;
    let isReady = false;

    const child = spawn(pythonExe, [serverPyPath], {
      cwd: projectDir,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    ownedChild = child;

    let lastStderrLine = "";
    if (child.stderr) {
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => {
        const lines = String(chunk)
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length > 0) {
          lastStderrLine = lines[lines.length - 1];
        }
      });
    }

    child.on("error", (err) => {
      earlyExitInfo = err.message || "spawn error";
      if (isReady && !shuttingDown) {
        console.error(`[Pronunciada] Sidecar error: ${earlyExitInfo}`);
      }
      if (ownedChild === child) {
        ownedChild = null;
      }
    });

    child.on("exit", (code, signal) => {
      earlyExitInfo = `exit code=${code ?? "null"} signal=${signal ?? "none"}`;
      const wasReady = isReady;
      if (ownedChild === child) {
        ownedChild = null;
      }
      if (wasReady && !shuttingDown && !stoppedLogged) {
        stoppedLogged = true;
        console.error(
          `[Pronunciada] Sidecar stopped unexpectedly (${earlyExitInfo}).`
        );
      }
    });

    console.log("[Pronunciada] Waiting for health check...");

    const timeoutRaw = Number(
      process.env.PRONUNCIADA_STARTUP_TIMEOUT_MS || String(DEFAULT_STARTUP_TIMEOUT_MS)
    );
    const startupTimeoutMs =
      Number.isFinite(timeoutRaw) && timeoutRaw >= 2000
        ? timeoutRaw
        : DEFAULT_STARTUP_TIMEOUT_MS;
    const deadline = Date.now() + startupTimeoutMs;

    while (Date.now() < deadline) {
      if (earlyExitInfo || ownedChild === null) {
        const reason = lastStderrLine || earlyExitInfo || "process exited early";
        console.error(`[Pronunciada] Startup failed: ${reason}`);
        await stop();
        return { started: false, ready: false, reason };
      }

      const health = await checkHealth();
      if (health) {
        isReady = true;
        const versionLabel = health.version ? `v${health.version}` : "ready";
        console.log(`[Pronunciada] Ready - ${versionLabel}`);
        return {
          started: true,
          ready: true,
          owned: true,
          version: health.version || null,
          pid: child.pid,
        };
      }

      await new Promise((resolve) => setTimeout(resolve, HEALTH_POLL_INTERVAL_MS));
    }

    const timeoutReason = `Health check timed out after ${startupTimeoutMs}ms`;
    console.error(`[Pronunciada] Startup failed: ${timeoutReason}`);
    await stop();
    return { started: false, ready: false, reason: timeoutReason };
  }

  return {
    start,
    stop,
    checkHealth,
    isRunningOwned: () => Boolean(ownedChild && ownedChild.exitCode === null),
  };
}
