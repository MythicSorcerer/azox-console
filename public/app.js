const logOutput = document.getElementById("logOutput");
const linesInput = document.getElementById("linesInput");
const regexInput = document.getElementById("regexInput");
const refreshBtn = document.getElementById("refreshBtn");
const logMeta = document.getElementById("logMeta");
const jumpBtn = document.getElementById("jumpBtn");
const statusPill = document.getElementById("statusPill");
const commandForm = document.getElementById("commandForm");
const commandInput = document.getElementById("commandInput");
const commandStatus = document.getElementById("commandStatus");
const rconOutput = document.getElementById("rconOutput");

const DEFAULT_LINES = 400;
const POLL_INTERVAL_MS = 2000;
const TOAST_TTL_MS = 10000;

let currentLines = DEFAULT_LINES;
let currentRegex = "";
let polling = null;

function setStatus(status) {
  statusPill.textContent = status.label;
  statusPill.className = "pill";
  commandStatus.textContent = status.commandLabel;
  commandStatus.className = "command-status";

  if (status.className) {
    statusPill.classList.add(status.className);
    commandStatus.classList.add(status.className);
  }

  commandInput.disabled = status.inputDisabled;
}

function statusFromResponse(payload) {
  switch (payload.status) {
    case "online":
      return {
        label: "Connected",
        commandLabel: "Connected",
        className: "status-online",
        inputDisabled: false,
      };
    case "auth_failed":
      return {
        label: "Auth failed",
        commandLabel: "Authentication failed",
        className: "status-auth",
        inputDisabled: true,
      };
    case "offline":
      return {
        label: "Offline",
        commandLabel: "Connection offline",
        className: "status-offline",
        inputDisabled: true,
      };
    default:
      return {
        label: "Error",
        commandLabel: "Console disabled",
        className: "status-offline",
        inputDisabled: true,
      };
  }
}

async function fetchStatus() {
  try {
    const res = await fetch("/api/status");
    const payload = await res.json();
    setStatus(statusFromResponse(payload));
  } catch (err) {
    setStatus({
      label: "Error",
      commandLabel: "Console disabled",
      className: "status-offline",
      inputDisabled: true,
    });
  }
}

async function fetchLogs() {
  const params = new URLSearchParams();
  params.set("lines", String(currentLines));
  if (currentRegex) params.set("regex", currentRegex);

  const res = await fetch(`/api/logs?${params.toString()}`);
  if (!res.ok) {
    logOutput.textContent = "Failed to load logs";
    return;
  }

  const payload = await res.json();
  logOutput.textContent = payload.lines.join("\n");
  logMeta.textContent = `${payload.lines.length} lines from ${payload.path}`;
}

function startPolling() {
  if (polling) clearInterval(polling);
  polling = setInterval(fetchLogs, POLL_INTERVAL_MS);
}

function addToast(message) {
  if (!message) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  rconOutput.appendChild(el);

  setTimeout(() => {
    el.remove();
  }, TOAST_TTL_MS);
}

refreshBtn.addEventListener("click", () => {
  currentLines = Number(linesInput.value) || DEFAULT_LINES;
  currentRegex = regexInput.value.trim();
  fetchLogs();
});

jumpBtn.addEventListener("click", () => {
  logOutput.scrollTop = logOutput.scrollHeight;
});

commandForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const command = commandInput.value.trim();
  if (!command) return;

  commandInput.value = "";

  const res = await fetch("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command }),
  });

  const payload = await res.json();
  if (!res.ok) {
    addToast(payload.error || "Command failed");
    fetchStatus();
    return;
  }

  if (Array.isArray(payload.output)) {
    payload.output.forEach((line) => addToast(line));
  }
});

linesInput.value = String(DEFAULT_LINES);
fetchStatus();
fetchLogs();
startPolling();
