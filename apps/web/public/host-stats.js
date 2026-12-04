(() => {
  var style = document.createElement("style");
  style.id = "bb-host-stats-style";
  style.textContent =
    "#bb-host-stats{margin:0 12px 0;padding:0 2px 1px;color:color-mix(in srgb,currentColor 48%,transparent);font:500 9px/1.15 ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums}" +
    "#bb-host-stats .meters{max-width:120px}" +
    "#bb-host-stats .row{display:flex;justify-content:space-between;gap:6px}" +
    "#bb-host-stats .server{display:flex;align-items:center;white-space:pre}" +
    "#bb-host-stats .dot{flex:none;margin-right:4px;width:6px;height:6px;border-radius:99px;background:currentColor}" +
    "#bb-host-stats .dot.ok{background:#3dba6a}#bb-host-stats .dot.warn{background:#e0a100}#bb-host-stats .dot.hot{background:#e5484d}" +
    "#bb-host-stats .host{overflow:hidden;text-overflow:ellipsis}" +
    "#bb-host-stats .track{height:2px;margin:1px 0 4px;border-radius:99px;background:color-mix(in srgb,currentColor 12%,transparent);overflow:hidden}" +
    "#bb-host-stats .fill{height:100%;width:0;border-radius:99px;background:#3dba6a}" +
    "#bb-host-stats .v{color:color-mix(in srgb,currentColor 72%,transparent)}" +
    "#bb-host-stats .ok{color:#2f9e56}#bb-host-stats .fill.ok{background:#3dba6a}" +
    "#bb-host-stats .warn{color:#c48a00}#bb-host-stats .fill.warn{background:#e0a100}" +
    "#bb-host-stats .hot{color:#d64545}#bb-host-stats .fill.hot{background:#e5484d}";
  var el = document.createElement("div");
  el.id = "bb-host-stats";
  el.setAttribute("aria-label", "Server stats");
  el.innerHTML =
    '<div class="meters"><div class="row"><span>CPU</span><span class="v" data-k="cpu">\u2014</span></div><div class="track"><div class="fill" data-k="cpu-bar"></div></div><div class="row"><span>RAM</span><span class="v" data-k="ram">\u2014</span></div><div class="track"><div class="fill" data-k="ram-bar"></div></div></div><div class="server"><span class="dot" data-k="dot"></span><span class="host" data-k="host"></span><span data-k="sep"> - </span><span data-k="ping"></span></div>';
  el.querySelector('[data-k="host"]').textContent = location.host;
  function gb(n) {
    return (n / 1073741824).toFixed(1);
  }
  function tone(pct) {
    if (pct >= 85) return "hot";
    if (pct >= 60) return "warn";
    return "ok";
  }
  function paint(node, bar, pct) {
    var level = tone(pct);
    node.classList.remove("ok", "warn", "hot");
    bar.classList.remove("ok", "warn", "hot");
    node.classList.add(level);
    bar.classList.add(level);
    bar.style.width = Math.min(100, pct) + "%";
  }
  // A null time means the server did not answer.
  function connection(ms) {
    var level = ms === null || ms >= 400 ? "hot" : ms >= 150 ? "warn" : "ok";
    var dot = el.querySelector('[data-k="dot"]');
    var ping = el.querySelector('[data-k="ping"]');
    dot.classList.remove("ok", "warn", "hot");
    dot.classList.add(level);
    ping.classList.remove("ok", "warn", "hot");
    ping.classList.add(level);
    ping.textContent = ms === null ? "offline" : ms + "ms";
  }
  function enabled() {
    try {
      return localStorage.getItem("bondbot.feature.hostStats") === "on";
    } catch {
      return false;
    }
  }
  function place() {
    if (!enabled()) {
      el.remove();
      return;
    }
    var footer = document.querySelector('[data-testid="sidebar-footer"]');
    if (!footer || footer.className.indexOf("flex-col") !== -1) {
      el.remove();
      return;
    }
    if (el.nextElementSibling !== footer) footer.before(el);
  }
  function tick() {
    if (!enabled()) {
      el.remove();
      return;
    }
    // Nobody sees a hidden tab's meters, so it does not ask the server.
    if (document.visibilityState === "hidden") return;
    place();
    if (!el.isConnected) return;
    var sent = performance.now();
    // Older iOS has no AbortSignal.timeout; the request then simply has no time limit.
    var signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(5000) : undefined;
    fetch("/host-stats", { cache: "no-store", signal: signal })
      .then((r) => {
        connection(r.ok ? Math.round(performance.now() - sent) : null);
        return r.ok ? r.json() : null;
      })
      .then((s) => {
        if (!s) return;
        var cpu = el.querySelector('[data-k="cpu"]');
        var cpuBar = el.querySelector('[data-k="cpu-bar"]');
        var ram = el.querySelector('[data-k="ram"]');
        var ramBar = el.querySelector('[data-k="ram-bar"]');
        if (typeof s.cpu === "number") {
          const pct = Math.round(s.cpu * 100);
          cpu.textContent = pct + "%";
          paint(cpu, cpuBar, pct);
        }
        if (s.ramTotal) {
          const used = Math.round((s.ramUsed / s.ramTotal) * 100);
          ram.textContent = gb(s.ramUsed) + " / " + gb(s.ramTotal);
          paint(ram, ramBar, used);
          el.title = "Available " + gb(s.ramAvailable) + " GB";
        }
      })
      .catch(() => connection(null));
  }
  function boot() {
    var old = document.getElementById("bb-host-stats-style");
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
