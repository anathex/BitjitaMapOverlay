const path = require("path");
const fs = require("fs");
const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  shell
} = require("electron");

const START_URL = "https://map.bitjita.com/";
const PROXY_ARG_PREFIX = "--proxy-server=";
const SETTINGS_FILE_NAME = "settings.json";

/** @type {BrowserWindow | null} */
let mainWindow = null;
let currentProxy = getProxyServer();
let isWindowLocked = false;
let saveTimer = null;
let appSettings = {
  rememberSettings: true,
  windowBounds: null,
  lastUrl: START_URL,
  proxyServer: ""
};

function getProxyServer() {
  const cliProxy = process.argv.find((arg) => arg.startsWith(PROXY_ARG_PREFIX));
  if (cliProxy) return cliProxy.slice(PROXY_ARG_PREFIX.length).trim();

  return (process.env.SOCKS5_PROXY || process.env.PROXY_SERVER || "").trim();
}

async function applyProxy(proxyValue) {
  const normalizedProxy = (proxyValue || "").trim();
  const session = mainWindow?.webContents.session;
  if (!session) return;

  if (!normalizedProxy) {
    await session.setProxy({ mode: "direct" });
  } else {
    await session.setProxy({
      mode: "fixed_servers",
      proxyRules: normalizedProxy,
      proxyBypassRules: "<local>"
    });
  }

  currentProxy = normalizedProxy;
  if (appSettings.rememberSettings) {
    appSettings.proxyServer = normalizedProxy;
    scheduleSaveSettings();
  }
  await session.closeAllConnections();
}

function setWindowLockState(locked) {
  if (!mainWindow) return;
  isWindowLocked = Boolean(locked);
  mainWindow.setResizable(!isWindowLocked);
  mainWindow.setMovable(!isWindowLocked);
}

function getSettingsPath() {
  return path.join(app.getPath("userData"), SETTINGS_FILE_NAME);
}

function isHttpUrl(urlValue) {
  try {
    const parsed = new URL(urlValue);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function loadSettings() {
  try {
    const filePath = getSettingsPath();
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);

    appSettings.rememberSettings = parsed.rememberSettings !== false;
    if (parsed.windowBounds && typeof parsed.windowBounds === "object") {
      appSettings.windowBounds = parsed.windowBounds;
    }
    if (typeof parsed.lastUrl === "string" && isHttpUrl(parsed.lastUrl)) {
      appSettings.lastUrl = parsed.lastUrl;
    }
    if (typeof parsed.proxyServer === "string") {
      appSettings.proxyServer = parsed.proxyServer.trim();
    }
  } catch {
    // Ignore malformed settings file and continue with defaults.
  }
}

function saveSettingsNow() {
  try {
    const filePath = getSettingsPath();
    fs.writeFileSync(filePath, JSON.stringify(appSettings, null, 2), "utf8");
  } catch {
    // Non-fatal: app can work without persistence.
  }
}

function scheduleSaveSettings() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveSettingsNow();
  }, 250);
}

function trackWindowBounds() {
  if (!mainWindow || !appSettings.rememberSettings) return;
  appSettings.windowBounds = mainWindow.getBounds();
  scheduleSaveSettings();
}

function trackCurrentUrl(urlValue) {
  if (!appSettings.rememberSettings || !isHttpUrl(urlValue)) return;
  appSettings.lastUrl = urlValue;
  scheduleSaveSettings();
}

function getOverlayInjectionScript() {
  return `
(() => {
  if (window.__bitjitaProxyUiInjected) return;
  window.__bitjitaProxyUiInjected = true;

  const dragBar = document.createElement("div");
  dragBar.id = "bitjita-drag-bar";
  dragBar.style.position = "fixed";
  dragBar.style.top = "0";
  dragBar.style.left = "0";
  dragBar.style.width = "100%";
  dragBar.style.height = "26px";
  dragBar.style.zIndex = "2147483646";
  dragBar.style.background = "rgba(0, 0, 0, 0.001)";
  dragBar.style.webkitAppRegion = "drag";
  dragBar.style.userSelect = "none";

  const root = document.createElement("div");
  root.id = "bitjita-overlay-root";
  root.style.position = "fixed";
  root.style.top = "10px";
  root.style.right = "10px";
  root.style.zIndex = "2147483647";
  root.style.fontFamily = "Segoe UI, Arial, sans-serif";
  root.style.webkitAppRegion = "no-drag";

  const panel = document.createElement("div");
  panel.style.display = "none";
  panel.style.background = "rgba(20, 20, 20, 0.92)";
  panel.style.border = "1px solid rgba(255, 255, 255, 0.25)";
  panel.style.borderRadius = "8px";
  panel.style.padding = "8px";
  panel.style.backdropFilter = "blur(2px)";
  panel.style.width = "min(420px, calc(100vw - 20px))";
  panel.style.maxWidth = "calc(100vw - 20px)";
  panel.style.boxSizing = "border-box";

  const title = document.createElement("div");
  title.textContent = "Settings";
  title.style.color = "#fff";
  title.style.fontSize = "12px";
  title.style.marginBottom = "6px";
  title.style.opacity = "0.9";

  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "socks5://127.0.0.1:1080";
  input.style.width = "100%";
  input.style.height = "30px";
  input.style.boxSizing = "border-box";
  input.style.borderRadius = "6px";
  input.style.border = "1px solid #666";
  input.style.padding = "0 8px";
  input.style.marginBottom = "8px";
  input.style.background = "#1f1f1f";
  input.style.color = "#fff";

  const row = document.createElement("div");
  row.style.display = "flex";
  row.style.gap = "8px";
  row.style.flexWrap = "wrap";

  function makeButton(label) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    btn.style.height = "30px";
    btn.style.padding = "0 10px";
    btn.style.borderRadius = "6px";
    btn.style.border = "1px solid #666";
    btn.style.background = "#2a2a2a";
    btn.style.color = "#fff";
    btn.style.cursor = "pointer";
    return btn;
  }

  const applyBtn = makeButton("Apply");
  const clearBtn = makeButton("Clear");
  const hideBtn = makeButton("Hide");
  const toggleBtn = makeButton("⛭");
  const minimizeBtn = makeButton("⤓");
  const lockBtn = makeButton("Lock: OFF");
  const rememberBtn = makeButton("Remember: ON");
  const controlsRow = document.createElement("div");
  controlsRow.style.display = "flex";
  controlsRow.style.justifyContent = "flex-end";
  controlsRow.style.gap = "8px";
  controlsRow.style.marginBottom = "8px";

  const status = document.createElement("div");
  status.style.marginTop = "6px";
  status.style.color = "#d3d3d3";
  status.style.fontSize = "11px";
  status.textContent = "";

  function setStatus(text, isError = false) {
    status.textContent = text;
    status.style.color = isError ? "#ff9a9a" : "#d3d3d3";
  }

  function setPanelVisible(visible) {
    panel.style.display = visible ? "block" : "none";
  }

  function syncLockButtonUi(locked) {
    lockBtn.textContent = locked ? "Lock: ON" : "Lock: OFF";
    lockBtn.style.background = locked ? "#3a2a2a" : "#2a2a2a";
    dragBar.style.display = locked ? "none" : "block";
  }

  function syncRememberButtonUi(enabled) {
    rememberBtn.textContent = enabled ? "Remember: ON" : "Remember: OFF";
    rememberBtn.style.background = enabled ? "#2a3a2a" : "#2a2a2a";
  }

  toggleBtn.addEventListener("click", () => {
    setPanelVisible(panel.style.display === "none");
    if (panel.style.display !== "none") input.focus();
  });

  hideBtn.addEventListener("click", () => setPanelVisible(false));
  minimizeBtn.addEventListener("click", async () => {
    try {
      await window.bitjitaWindowActions.minimize();
    } catch (error) {
      setStatus("Cannot minimize window", true);
    }
  });
  lockBtn.addEventListener("click", async () => {
    try {
      const result = await window.bitjitaWindowLock.toggle();
      syncLockButtonUi(result.locked);
      setStatus(result.locked ? "Window locked" : "Window unlocked");
    } catch (error) {
      setStatus("Cannot toggle lock", true);
    }
  });
  rememberBtn.addEventListener("click", async () => {
    try {
      const result = await window.bitjitaRemember.toggle();
      syncRememberButtonUi(Boolean(result.enabled));
      setStatus(result.enabled ? "Remember enabled" : "Remember disabled");
    } catch (error) {
      setStatus("Cannot toggle remember", true);
    }
  });

  clearBtn.addEventListener("click", async () => {
    input.value = "";
    await applyCurrentValue();
  });

  async function applyCurrentValue() {
    const value = input.value.trim();
    setStatus("Applying...");
    try {
      await window.bitjitaProxy.set(value);
      setStatus(value ? "Proxy updated. Reloading..." : "Proxy disabled. Reloading...");
    } catch (error) {
      setStatus("Proxy apply failed", true);
    }
  }

  applyBtn.addEventListener("click", applyCurrentValue);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") applyCurrentValue();
    if (event.key === "Escape") setPanelVisible(false);
  });

  row.appendChild(applyBtn);
  row.appendChild(clearBtn);
  row.appendChild(lockBtn);
  row.appendChild(rememberBtn);
  row.appendChild(hideBtn);

  panel.appendChild(title);
  panel.appendChild(input);
  panel.appendChild(row);
  panel.appendChild(status);

  controlsRow.appendChild(toggleBtn);
  controlsRow.appendChild(minimizeBtn);
  root.appendChild(controlsRow);
  root.appendChild(panel);
  document.documentElement.appendChild(dragBar);
  document.documentElement.appendChild(root);

  window.bitjitaProxy
    .get()
    .then((proxy) => {
      input.value = proxy || "";
    })
    .catch(() => {
      setStatus("Cannot read current proxy", true);
    });

  window.bitjitaWindowLock
    .get()
    .then((result) => {
      syncLockButtonUi(Boolean(result && result.locked));
    })
    .catch(() => {
      setStatus("Cannot read lock state", true);
    });

  window.bitjitaRemember
    .get()
    .then((result) => {
      syncRememberButtonUi(Boolean(result && result.enabled));
    })
    .catch(() => {
      setStatus("Cannot read remember state", true);
    });
})();
  `;
}

function createWindow() {
  const windowOptions = {
    width: 900,
    height: 700,
    minWidth: 240,
    minHeight: 180,
    frame: false,
    titleBarStyle: "hidden",
    autoHideMenuBar: true,
    resizable: true,
    fullscreenable: false,
    alwaysOnTop: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js")
    }
  };

  if (appSettings.rememberSettings && appSettings.windowBounds) {
    windowOptions.x = appSettings.windowBounds.x;
    windowOptions.y = appSettings.windowBounds.y;
    windowOptions.width = appSettings.windowBounds.width || windowOptions.width;
    windowOptions.height = appSettings.windowBounds.height || windowOptions.height;
  }

  mainWindow = new BrowserWindow(windowOptions);

  // Tries to stay above fullscreen apps on Windows.
  // "screen-saver" is one of the highest levels Electron exposes.
  mainWindow.setAlwaysOnTop(true, "screen-saver");
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Prevent popups; open external links in default browser.
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("did-finish-load", () => {
    mainWindow?.webContents.executeJavaScript(getOverlayInjectionScript()).catch(() => {
      // Ignore injection errors for non-standard pages.
    });
  });

  const startUrl =
    appSettings.rememberSettings && isHttpUrl(appSettings.lastUrl)
      ? appSettings.lastUrl
      : START_URL;
  mainWindow.loadURL(startUrl);

  mainWindow.on("move", trackWindowBounds);
  mainWindow.on("resize", trackWindowBounds);
  mainWindow.webContents.on("did-navigate", (_event, url) => trackCurrentUrl(url));
  mainWindow.webContents.on("did-navigate-in-page", (_event, url) =>
    trackCurrentUrl(url)
  );

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  loadSettings();
  if (!currentProxy && appSettings.proxyServer) {
    currentProxy = appSettings.proxyServer;
  }
  createWindow();
  applyProxy(currentProxy).catch(() => {
    // Keep app running even if proxy format is invalid.
  });

  ipcMain.handle("proxy:get", () => currentProxy);
  ipcMain.handle("proxy:set", async (_event, proxyValue) => {
    await applyProxy(proxyValue);
    mainWindow?.webContents.reload();
    return { ok: true, proxy: currentProxy };
  });
  ipcMain.handle("window-lock:get", () => ({ locked: isWindowLocked }));
  ipcMain.handle("window-lock:toggle", () => {
    setWindowLockState(!isWindowLocked);
    return { ok: true, locked: isWindowLocked };
  });
  ipcMain.handle("remember:get", () => ({ enabled: appSettings.rememberSettings }));
  ipcMain.handle("remember:toggle", () => {
    appSettings.rememberSettings = !appSettings.rememberSettings;
    if (appSettings.rememberSettings) {
      trackWindowBounds();
      const currentUrl = mainWindow?.webContents.getURL();
      if (currentUrl) trackCurrentUrl(currentUrl);
      appSettings.proxyServer = currentProxy;
    }
    saveSettingsNow();
    return { ok: true, enabled: appSettings.rememberSettings };
  });
  ipcMain.handle("window:minimize", () => {
    mainWindow?.minimize();
    return { ok: true };
  });

  // Quality-of-life shortcuts:
  // - Ctrl+R: reload
  // - Ctrl+Shift+I: devtools
  globalShortcut.register("Control+R", () => mainWindow?.reload());
  globalShortcut.register("Control+Shift+I", () =>
    mainWindow?.webContents.toggleDevTools()
  );
});

app.on("window-all-closed", () => {
  // On Windows we quit when all windows closed.
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  saveSettingsNow();
  app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
