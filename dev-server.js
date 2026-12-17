// خادم للتجربة على جهازك: DATABASE_URL=postgres://... node dev-server.js
const http = require("http");
const fs = require("fs");
const path = require("path");
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json" };
const PORT = process.env.PORT || 3000;

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://x");
  if (pathname.startsWith("/api/")) {
    const file = path.join(__dirname, "api", path.basename(pathname) + ".js");
    if (fs.existsSync(file)) return require(file)(req, res);
    res.statusCode = 404; return res.end("{}");
  }
  const file = path.join(__dirname, pathname === "/" ? "index.html" : path.normalize(pathname).replace(/^(\.\.[/\\])+/, ""));
  if (!file.startsWith(__dirname) || !fs.existsSync(file) || /api|lib|node_modules/.test(path.relative(__dirname, file))) {
    res.statusCode = 404; return res.end("Not found");
  }
  res.setHeader("Content-Type", (TYPES[path.extname(file)] || "text/plain") + "; charset=utf-8");
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
