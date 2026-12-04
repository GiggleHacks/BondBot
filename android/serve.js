const http = require("http"),
  fs = require("fs");
http
  .createServer((q, r) => {
    const p = q.url.split("?")[0];
    if (p === "/version.json") {
      r.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return r.end(fs.readFileSync("/w/version.json"));
    }
    if (p === "/BondBot.apk") {
      const F = "/w/BondBot-latest.apk";
      r.writeHead(200, {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="BondBot.apk"',
        "Content-Length": fs.statSync(F).size,
        "Cache-Control": "no-store",
      });
      return fs.createReadStream(F).pipe(r);
    }
    r.statusCode = 404;
    r.end("not found");
  })
  .listen(8000);
