(() => {
  // Chunky pixel meters: CPU and RAM as segmented block bars, the server's ping as stepped signal
  // bars. Square corners and whole-pixel sizes keep every block crisp.
  const SEGMENTS = 12;
  const style = document.createElement("style");
  style.id = "bb-host-stats-style";
  style.textContent =
    "#bb-host-stats{margin:0 12px 2px;padding:6px 8px 7px;border-radius:4px;background:color-mix(in srgb,currentColor 5%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 9%,transparent);color:color-mix(in srgb,currentColor 55%,transparent);font:700 10px/1 'JetBrains Mono Variable','JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.06em;text-transform:uppercase;font-variant-numeric:tabular-nums;user-select:none}" +
    "#bb-host-stats .row{display:grid;grid-template-columns:28px 1fr auto;align-items:center;gap:6px;height:14px}" +
    "#bb-host-stats .row+.row{margin-top:3px}" +
    "#bb-host-stats .blocks{display:flex;gap:2px;min-width:0}" +
    "#bb-host-stats .blk{flex:1 1 0;max-width:7px;height:9px;background:color-mix(in srgb,currentColor 14%,transparent)}" +
    "#bb-host-stats .blk.on{background:var(--bb-tone)}" +
    "#bb-host-stats .blk.on.peak{box-shadow:0 0 4px var(--bb-tone)}" +
    "#bb-host-stats .v{min-width:44px;text-align:right;color:color-mix(in srgb,currentColor 80%,transparent)}" +
    "#bb-host-stats .server{display:grid;grid-template-columns:28px 1fr auto;align-items:end;gap:6px;margin-top:6px;padding-top:6px;border-top:1px dashed color-mix(in srgb,currentColor 14%,transparent)}" +
    "#bb-host-stats .sig{display:flex;align-items:flex-end;gap:2px;height:12px}" +
    "#bb-host-stats .bar{width:4px;background:color-mix(in srgb,currentColor 14%,transparent)}" +
    "#bb-host-stats .bar.on{background:var(--bb-tone)}" +
    "#bb-host-stats .host{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-transform:none;letter-spacing:0;font-weight:600}" +
    "#bb-host-stats .ok{--bb-tone:#3dba6a}#bb-host-stats .warn{--bb-tone:#e0a100}#bb-host-stats .hot{--bb-tone:#e5484d}" +
    "#bb-host-stats .v.ok,#bb-host-stats .ping.ok{color:#3dba6a}#bb-host-stats .v.warn,#bb-host-stats .ping.warn{color:#e0a100}#bb-host-stats .v.hot,#bb-host-stats .ping.hot{color:#e5484d}";
  let blocks = "";
  for (let i = 0; i < SEGMENTS; i++) blocks += '<span class="blk"></span>';
  const el = document.createElement("div");
  el.id = "bb-host-stats";
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", "Server stats");
  el.innerHTML =
    '<div class="row" data-k="cpu-row"><span>CPU</span><span class="blocks" data-k="cpu-bar">' +
    blocks +
    '</span><span class="v" data-k="cpu">—</span></div>' +
    '<div class="row" data-k="ram-row"><span>RAM</span><span class="blocks" data-k="ram-bar">' +
    blocks +
    '</span><span class="v" data-k="ram">—</span></div>' +
    '<div class="server" data-k="server"><span class="sig" data-k="sig" aria-hidden="true">' +
    '<span class="bar" style="height:3px"></span><span class="bar" style="height:6px"></span>' +
    '<span class="bar" style="height:9px"></span><span class="bar" style="height:12px"></span>' +
    '</span><span class="host" data-k="host"></span><span class="v ping" data-k="ping"></span></div>';
  el.querySelector('[data-k="host"]').textContent = location.host;
  function gb(n) {
    return (n / 1073741824).toFixed(1);
  }
  function tone(pct) {
    if (pct >= 85) return "hot";
    if (pct >= 60) return "warn";
    return "ok";
  }
  function setTone(node, level) {
    node.classList.remove("ok", "warn", "hot");
    node.classList.add(level);
  }
  function paint(value, bar, pct) {
    const level = tone(pct);
    setTone(value, level);
    setTone(bar, level);
    const lit = pct <= 0 ? 0 : Math.max(1, Math.round((Math.min(100, pct) / 100) * SEGMENTS));
    const cells = bar.children;
    for (let i = 0; i < cells.length; i++) {
      cells[i].classList.toggle("on", i < lit);
      cells[i].classList.toggle("peak", i === lit - 1);
    }
  }
  // A null time means the server did not answer.
  function connection(ms) {
    const level = ms === null || ms >= 400 ? "hot" : ms >= 150 ? "warn" : "ok";
    const strength = ms === null ? 0 : ms < 60 ? 4 : ms < 150 ? 3 : ms < 400 ? 2 : 1;
    const sig = el.querySelector('[data-k="sig"]');
    const ping = el.querySelector('[data-k="ping"]');
    setTone(sig, level);
    setTone(ping, level);
    const bars = sig.children;
    for (let i = 0; i < bars.length; i++) bars[i].classList.toggle("on", i < strength);
    ping.textContent = ms === null ? "offline" : ms + "ms";
  }
  function enabled() {
    try {
      return localStorage.getItem("bondbot.feature.hostStats") !== "off";
    } catch {
      return true;
    }
  }
  function place() {
    if (!enabled()) {
      el.remove();
      return;
    }
    const footer = document.querySelector('[data-testid="sidebar-footer"]');
    if (!footer || footer.className.indexOf("flex-col") !== -1 || footer.closest("[inert]")) {
      el.remove();
      return;
    }
    if (el.nextElementSibling !== footer) footer.before(el);
  }
  let inFlight = false;
  function tick() {
    if (!enabled()) {
      el.remove();
      return;
    }
    // Nobody sees a hidden tab's meters, so it does not ask the server.
    if (document.visibilityState === "hidden") return;
    place();
    if (!el.isConnected || inFlight) return;
    inFlight = true;
    const sent = performance.now();
    // Older iOS has no AbortSignal.timeout; the request then simply has no time limit.
    const signal =
      typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(5000) : undefined;
    fetch("/rpc/host-stats", { cache: "no-store", signal: signal })
      .then((r) => {
        connection(r.ok ? Math.round(performance.now() - sent) : null);
        return r.ok ? r.json() : null;
      })
      .then((s) => {
        if (!s) return;
        if (typeof s.cpu === "number") {
          const pct = Math.round(s.cpu * 100);
          const cpu = el.querySelector('[data-k="cpu"]');
          cpu.textContent = `${pct}%`;
          paint(cpu, el.querySelector('[data-k="cpu-bar"]'), pct);
        }
        if (s.ramTotal) {
          const used = Math.round((s.ramUsed / s.ramTotal) * 100);
          const ram = el.querySelector('[data-k="ram"]');
          ram.textContent = `${gb(s.ramUsed)}/${gb(s.ramTotal)}G`;
          paint(ram, el.querySelector('[data-k="ram-bar"]'), used);
          el.title = `RAM available: ${gb(s.ramAvailable)} GB`;
        }
      })
      .catch(() => connection(null))
      .finally(() => {
        inFlight = false;
      });
  }
  function boot() {
    const old = document.getElementById("bb-host-stats-style");
    if (old) old.remove();
    document.head.appendChild(style);
    tick();
    setInterval(tick, 3000);
    // A tab coming back updates at once instead of waiting for the next tick.
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("bondbot:host-stats-change", tick);
    window.addEventListener("storage", (e) => {
      if (!e || e.key === "bondbot.feature.hostStats") tick();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
