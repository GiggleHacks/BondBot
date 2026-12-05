// Sends an ntfy banner when a BondBot bot posts a reply that has text or asks a question.
// Message text is encrypted at rest in the database, so the banner shows the bot's name only.
const { Client } = require("pg");
const fs = require("fs");
const DB = fs.readFileSync("/run/secrets/dburl", "utf8").trim();
const NTFY = process.env.NTFY?.trim();
if (!NTFY) {
  console.error(
    "Set the NTFY environment variable to your ntfy topic URL (e.g. https://ntfy.example.com/bondbot).",
  );
  process.exit(1);
}
const STATE = "/data/state.json";
let last = null;
try {
  last = JSON.parse(fs.readFileSync(STATE, "utf8")).last;
} catch {}
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function notify(title, message, priority, tags) {
  const res = await fetch(NTFY, {
    method: "POST",
    headers: { Title: title, Priority: String(priority), Tags: tags, Click: "bondbot://open" },
    body: message,
  });
  if (!res.ok) throw new Error("ntfy " + res.status);
}

async function main() {
  const c = new Client({ connectionString: DB });
  await c.connect();
  if (!last) {
    const r = await c.query(`select coalesce(max("createdAt"), now())::text as t from messages`);
    last = r.rows[0].t;
    fs.writeFileSync(STATE, JSON.stringify({ last }));
  }
  log("watching from", last);
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const r = await c.query(
        `select m."botId", m."createdAt"::text as ts, m.blocks, b.name, b."notifyOnFinish"
           from messages m join bots b on b.id = m."botId"
          where m.role = 'bot' and m."createdAt" > $1::timestamp
          order by m."createdAt" asc limit 100`,
        [last],
      );
      if (!r.rows.length) return;
      const perBot = new Map();
      // The cursor moves only after the banners went out, so a failed send is tried again.
      let next = last;
      for (const row of r.rows) {
        next = row.ts;
        if (!row.notifyOnFinish) continue;
        const blocks = Array.isArray(row.blocks) ? row.blocks : [];
        const ask = blocks.some((b) => b.kind === "ask" && b.status !== "answered");
        const text = blocks.some((b) => b.kind === "text");
        if (!ask && !text) continue;
        const e = perBot.get(row.botId) || { name: row.name, n: 0, ask: false };
        e.n += 1;
        e.ask = e.ask || ask;
        perBot.set(row.botId, e);
      }
      for (const e of perBot.values()) {
        const msg = e.ask ? "Needs your answer" : e.n > 1 ? `${e.n} new messages` : "New reply";
        await notify(e.name, msg, 4, e.ask ? "question" : "robot");
        log("notified", e.name, msg);
      }
      last = next;
      fs.writeFileSync(STATE, JSON.stringify({ last }));
    } catch (err) {
      log("tick failed:", err.message);
      if (/Connection|terminated|ECONN/i.test(err.message)) process.exit(1);
    } finally {
      busy = false;
    }
  }
  setInterval(tick, 3000);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
