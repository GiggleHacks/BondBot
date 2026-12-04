import { bestEffort } from "@rakazo/logging";
import { BrowserWindow } from "electron";

export interface WindowsUpdateProgressPayload {
  percent: number | null;
  receivedBytes: number;
  totalBytes: number;
  status: string;
}

export interface WindowsUpdateProgressWindow {
  update: (payload: WindowsUpdateProgressPayload) => void;
  close: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function progressHtml(currentVersion: string, nextVersion: string): string {
  const title = `Updating BondBot`;
  const subtitle = `v${escapeHtml(currentVersion)} -> v${escapeHtml(nextVersion)}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${title}</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: #0d0d10; color: #f5f5f5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    user-select: none; overflow: hidden;
  }
  .wrap {
    display: flex; flex-direction: column; justify-content: space-between;
    height: 100%; padding: 18px 20px; border: 1px solid rgba(77, 155, 255, 0.32);
    border-radius: 10px;
  }
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .title { font-size: 14px; font-weight: 600; color: #f5f5f5; }
  .ver { font-size: 12px; color: #4d9bff; font-variant-numeric: tabular-nums; }
  .status-row {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    margin-top: 12px; font-size: 12.5px; color: rgba(245, 245, 245, 0.72);
    font-variant-numeric: tabular-nums;
  }
  .track {
    margin-top: 8px; width: 100%; height: 8px; border-radius: 999px;
    background: #232329; overflow: hidden;
  }
  .fill {
    height: 100%; width: 0%; border-radius: 999px;
    background: linear-gradient(90deg, #3b82f6, #4d9bff);
    transition: width 140ms ease-out;
  }
  .fill.indeterminate {
    width: 38%;
    animation: slide 1.1s ease-in-out infinite;
  }
  @keyframes slide {
    0% { transform: translateX(-110%); }
    100% { transform: translateX(280%); }
  }
  .foot { display: flex; justify-content: flex-end; margin-top: 14px; }
  button {
    appearance: none; border: 1px solid rgba(245, 245, 245, 0.16);
    background: #1b1b20; color: #f5f5f5; border-radius: 7px;
    padding: 5px 14px; font-size: 12px; font-weight: 500; cursor: pointer;
  }
  button:hover { background: #27272e; }
</style>
</head>
<body>
<div class="wrap">
  <div>
    <div class="head">
      <div class="title">${title}</div>
      <div class="ver">${subtitle}</div>
    </div>
    <div class="status-row">
      <span id="status">Connecting to server…</span>
      <span id="detail">0%</span>
    </div>
    <div class="track"><div id="fill" class="fill indeterminate"></div></div>
  </div>
  <div class="foot">
    <button id="cancel" type="button">Cancel</button>
  </div>
</div>
<script>
  function fmtMb(bytes) {
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  window.__setUpdateProgress = function(p) {
    var statusEl = document.getElementById("status");
    var detailEl = document.getElementById("detail");
    var fillEl = document.getElementById("fill");
    if (statusEl && p.status) statusEl.textContent = p.status;
    if (!fillEl || !detailEl) return;
    if (typeof p.percent === "number" && p.percent >= 0) {
      fillEl.classList.remove("indeterminate");
      fillEl.style.width = Math.min(100, Math.max(0, p.percent)) + "%";
      detailEl.textContent = p.totalBytes > 0
        ? fmtMb(p.receivedBytes) + " / " + fmtMb(p.totalBytes) + " (" + p.percent + "%)"
        : p.percent + "%";
    } else {
      fillEl.classList.add("indeterminate");
      detailEl.textContent = p.receivedBytes > 0 ? fmtMb(p.receivedBytes) : "…";
    }
  };
  document.getElementById("cancel").addEventListener("click", function() {
    window.close();
  });
</script>
</body>
</html>`;
}

/**
 * Opens a compact modal progress window on Windows while the installer downloads,
 * so clicking "Update Now" immediately gives clear visual feedback and a Cancel button.
 */
export function openWindowsUpdateProgressWindow(options: {
  parent: BrowserWindow | null;
  currentVersion: string;
  nextVersion: string;
  onCancel: () => void;
}): WindowsUpdateProgressWindow {
  let closedByCaller = false;
  let ready = false;
  let pending: WindowsUpdateProgressPayload | null = null;

  const win = new BrowserWindow({
    width: 420,
    height: 174,
    parent: options.parent && !options.parent.isDestroyed() ? options.parent : undefined,
    modal: Boolean(options.parent && !options.parent.isDestroyed()),
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    backgroundColor: "#0d0d10",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  const pushToPage = (payload: WindowsUpdateProgressPayload) => {
    if (win.isDestroyed()) return;
    void bestEffort(
      "update Windows progress window",
      win.webContents.executeJavaScript(`window.__setUpdateProgress(${JSON.stringify(payload)})`),
    );
  };

  win.once("ready-to-show", () => {
    if (!win.isDestroyed()) win.show();
  });

  win.webContents.once("did-finish-load", () => {
    ready = true;
    if (pending) {
      pushToPage(pending);
      pending = null;
    }
  });

  win.once("closed", () => {
    if (!closedByCaller) options.onCancel();
  });

  const url = `data:text/html;charset=utf-8,${encodeURIComponent(
    progressHtml(options.currentVersion, options.nextVersion),
  )}`;
  void bestEffort("load Windows update progress window", win.loadURL(url));

  return {
    update(payload) {
      if (win.isDestroyed()) return;
      if (!ready) {
        pending = payload;
        return;
      }
      pushToPage(payload);
    },
    close() {
      closedByCaller = true;
      if (!win.isDestroyed()) win.close();
    },
  };
}
