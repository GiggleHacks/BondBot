const http = require("node:http");
const fs = require("node:fs");

const VERSION_FILE = process.env.BONDBOT_VERSION_JSON || "/w/version.json";
const APK_FILE = process.env.BONDBOT_APK_FILE || "/w/BondBot-latest.apk";
const PORT = Number(process.env.PORT || 8000);

http
  .createServer((q, r) => {
    const p = (q.url || "/").split("?")[0];
    if (p === "/version.json") {
      try {
        const body = fs.readFileSync(VERSION_FILE);
        r.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        return r.end(body);
      } catch {
        r.statusCode = 404;
        return r.end("version metadata not found");
      }
    }
    if (p === "/BondBot.apk") {
      try {
        const stat = fs.statSync(APK_FILE);
        r.writeHead(200, {
          "Content-Type": "application/vnd.android.package-archive",
          "Content-Disposition": 'attachment; filename="BondBot.apk"',
          "Content-Length": stat.size,
          "Cache-Control": "no-store",
        });
        return fs.createReadStream(APK_FILE).pipe(r);
      } catch {
        r.statusCode = 404;
        return r.end("apk not found");
      }
    }
    r.statusCode = 404;
    r.end("not found");
  })
  .listen(PORT);
