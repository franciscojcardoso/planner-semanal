const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, "planner-data.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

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

  // API para salvar o JSON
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
          sendJson(res, 200, { ok: true });
        });
      } catch {
        sendJson(res, 400, { error: "Invalid JSON payload" });
      }
    });
    return;
  }

  // API para sincronizar com o Git (commit + push)
  if (urlPath === "/api/sync" && req.method === "POST") {
    const syncScript = path.join(ROOT, "sync-git.ps1");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", syncScript],
      { cwd: ROOT },
      (err) => {
        if (err) {
          return sendJson(res, 500, { error: "Falha ao sincronizar com o Git" });
        }
        sendJson(res, 200, { ok: true });
      }
    );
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

server.listen(PORT, () => {
  console.log(`Planner Semanal rodando em http://localhost:${PORT}`);
  console.log(`Dados salvos automaticamente em: ${DATA_FILE}`);
});
