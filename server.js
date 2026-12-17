const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");

const HOST = "0.0.0.0";
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, "planner-data.json");
const BACKUPS_DIR = path.join(ROOT, "backups");
const SYNC_SCRIPT = path.join(ROOT, "sync-git.ps1");
const AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000; // 15 minutos

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

let syncInProgress = false;

function ensureBackupsDir() {
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}

function writeDailyBackup(formattedJson) {
  try {
    ensureBackupsDir();
    const today = new Date().toISOString().slice(0, 10);
    const backupFile = path.join(BACKUPS_DIR, `planner-${today}.json`);
    fs.writeFileSync(backupFile, formattedJson, "utf8");
  } catch (err) {
    console.error("Aviso: falha ao gravar backup diário:", err.message);
  }
}

function runGitSync(callback) {
  if (syncInProgress) {
    if (callback) callback(null, "skipped");
    return;
  }
  syncInProgress = true;
  execFile(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", SYNC_SCRIPT],
    { cwd: ROOT },
    (err) => {
      syncInProgress = false;
      if (!err) {
        try {
          const current = fs.readFileSync(DATA_FILE, "utf8");
          writeDailyBackup(current);
        } catch {
          // ignore
        }
      }
      if (callback) callback(err);
    }
  );
}

function getLocalIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal && !net.address.startsWith("169.254.")) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  // API para ler o JSON
  if (urlPath === "/api/planner" && req.method === "GET") {
    fs.readFile(DATA_FILE, "utf8", (err, content) => {
      if (err) {
        return sendJson(res, 404, { error: "planner-data.json not found" });
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(content);
    });
    return;
  }

  // API para salvar o JSON + backup diário local
  if (urlPath === "/api/planner" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) {
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        const parsed = JSON.parse(body);
        const formatted = JSON.stringify(parsed, null, 2) + "\n";
        fs.writeFile(DATA_FILE, formatted, "utf8", (err) => {
          if (err) {
            return sendJson(res, 500, { error: "Failed to save planner-data.json" });
          }
          writeDailyBackup(formatted);
          sendJson(res, 200, { ok: true });
        });
      } catch {
        sendJson(res, 400, { error: "Invalid JSON payload" });
      }
    });
    return;
  }

  // API para sincronizar com o Git (pull + commit + push)
  if (urlPath === "/api/sync" && req.method === "POST") {
    runGitSync((err) => {
      if (err) {
        return sendJson(res, 500, { error: "Falha ao sincronizar com o Git" });
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // Arquivos estáticos
  const safePath = path.normalize(urlPath === "/" ? "/index.html" : urlPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(ROOT, safePath);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Planner Semanal (Servidor de Casa) rodando em:`);
  console.log(`  Local: http://localhost:${PORT}`);
  for (const ip of getLocalIps()) {
    console.log(`  Rede:  http://${ip}:${PORT}`);
  }
  console.log(`Backups diários em: ${BACKUPS_DIR}`);

  // Sincroniza ao iniciar e a cada 15 minutos com o GitHub (espelho do PWA)
  runGitSync();
  setInterval(() => runGitSync(), AUTO_SYNC_INTERVAL_MS);
});
