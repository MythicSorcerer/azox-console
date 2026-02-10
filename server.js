import express from "express";
import fs from "fs/promises";
import path from "path";
import { spawn } from "child_process";

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

const LOG_PATH = process.env.MC_LOG_PATH || "/opt/minecraft/sv/logs/latest.log";
const PROPS_PATH = process.env.MC_PROPS_PATH || "/opt/minecraft/sv/server.properties";
const DEFAULT_LINES = process.env.MC_LOG_LINES_DEFAULT
  ? Number(process.env.MC_LOG_LINES_DEFAULT)
  : 400;
const MAX_LINES = process.env.MC_LOG_LINES_MAX
  ? Number(process.env.MC_LOG_LINES_MAX)
  : 2000;
const RCON_TIMEOUT_MS = process.env.MC_RCON_TIMEOUT_MS
  ? Number(process.env.MC_RCON_TIMEOUT_MS)
  : 5000;

app.use(express.json({ limit: "50kb" }));
app.use(express.static(path.join(process.cwd(), "public")));

async function readRconPassword() {
  const raw = await fs.readFile(PROPS_PATH, "utf8");
  const line = raw.split(/\r?\n/).find((l) => l.startsWith("rcon.password="));
  if (!line) return null;
  return line.split("=").slice(1).join("=").trim();
}

function runMcrcon(command, password) {
  return new Promise((resolve) => {
    const args = ["-p", password];
    if (command && command.length > 0) args.push(command);

    const child = spawn("mcrcon", args, { stdio: ["ignore", "pipe", "pipe"] });

    let stdout = "";
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, RCON_TIMEOUT_MS);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
  });
}

function parseRconStatus(output) {
  const combined = (output.stdout + "\n" + output.stderr).toLowerCase();
  if (combined.includes("authentication failed")) {
    return { status: "auth_failed", message: "Authentication failed" };
  }
  if (combined.includes("connection refused") || combined.includes("error 111")) {
    return { status: "offline", message: "Connection refused" };
  }
  if (output.code !== 0) {
    return { status: "error", message: "RCON error" };
  }
  return { status: "online", message: "Connected" };
}

async function tailFileLines(filePath, count) {
  const buf = await fs.readFile(filePath, "utf8");
  const lines = buf.split(/\r?\n/);
  return lines.slice(Math.max(0, lines.length - count));
}

app.get("/api/logs", async (req, res) => {
  try {
    const count = Math.min(
      MAX_LINES,
      Math.max(1, Number(req.query.lines) || DEFAULT_LINES)
    );
    const regex = req.query.regex ? String(req.query.regex) : "";

    let lines = await tailFileLines(LOG_PATH, count);

    if (regex) {
      let re;
      try {
        re = new RegExp(regex, "i");
      } catch (err) {
        return res.status(400).json({ error: "Invalid regex" });
      }
      lines = lines.filter((l) => re.test(l));
    }

    res.json({ lines, count, regex, path: LOG_PATH });
  } catch (err) {
    res.status(500).json({ error: "Failed to read log" });
  }
});

app.get("/api/status", async (_req, res) => {
  try {
    const password = await readRconPassword();
    if (!password) return res.status(500).json({ status: "error", message: "No rcon.password" });

    const result = await runMcrcon("list", password);
    const status = parseRconStatus(result);
    res.json({ ...status, raw: result });
  } catch (err) {
    res.status(500).json({ status: "error", message: "Status check failed" });
  }
});

app.post("/api/command", async (req, res) => {
  try {
    const command = String(req.body?.command || "").trim();
    if (!command) return res.status(400).json({ error: "Command required" });

    const password = await readRconPassword();
    if (!password) return res.status(500).json({ error: "No rcon.password" });

    const result = await runMcrcon(command, password);
    const status = parseRconStatus(result);

    if (status.status !== "online") {
      return res.status(503).json({ error: status.message, status });
    }

    const output = result.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    res.json({ output, status: "ok" });
  } catch (err) {
    res.status(500).json({ error: "Command failed" });
  }
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`MC RCON console running on http://localhost:${PORT}`);
});
