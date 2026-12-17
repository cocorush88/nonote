const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, Notification, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');

const isDev = !!process.env.JOT_DEV_URL;
let mainWin = null;
let widgetWin = null;
let tray = null;

function configFile() {
  return path.join(app.getPath('userData'), 'config.json');
}

function readConfig() {
  try {
    return { theme: 'auto', launchAtLogin: true, toasted: [], ...JSON.parse(fs.readFileSync(configFile(), 'utf8')) };
  } catch {
    return { theme: 'auto', launchAtLogin: true, toasted: [] };
  }
}

function writeConfig(cfg) {
  try {
    fs.mkdirSync(path.dirname(configFile()), { recursive: true });
    fs.writeFileSync(configFile(), JSON.stringify(cfg, null, 2));
  } catch {
    /* ignore */
  }
}

function patchConfig(patch) {
  const cfg = { ...readConfig(), ...patch };
  writeConfig(cfg);
  return cfg;
}

function rendererPath() {
  return path.join(__dirname, 'renderer', 'index.html');
}

function loadInto(win, search) {
  if (isDev) {
    win.loadURL(process.env.JOT_DEV_URL + (search || ''));
  } else {
    win.loadFile(rendererPath(), search ? { search } : undefined);
  }
}

function createMainWindow() {
  if (mainWin) {
    mainWin.show();
    mainWin.focus();
    return;
  }
  mainWin = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 920,
    minHeight: 640,
    title: '记一下',
    autoHideMenuBar: true,
    backgroundColor: '#F5F5F7',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  loadInto(mainWin);
  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.on('closed', () => {
    mainWin = null;
  });
}

function createWidgetWindow() {
  if (widgetWin) {
    widgetWin.show();
    widgetWin.focus();
    return;
  }
  const cfg = readConfig();
  const wa = screen.getPrimaryDisplay().workArea;
  const x = cfg.widgetPos && Number.isFinite(cfg.widgetPos.x) ? cfg.widgetPos.x : wa.x + wa.width - 372 - 20;
  const y = cfg.widgetPos && Number.isFinite(cfg.widgetPos.y) ? cfg.widgetPos.y : wa.y + 20;

  widgetWin = new BrowserWindow({
    x,
    y,
    width: 372,
    height: 568,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  widgetWin.setAlwaysOnTop(true);
  loadInto(widgetWin, '?mode=widget');
  widgetWin.once('ready-to-show', () => widgetWin.show());
  widgetWin.on('moved', () => {
    if (!widgetWin) return;
    const [wx, wy] = widgetWin.getPosition();
    patchConfig({ widgetPos: { x: wx, y: wy } });
  });
  widgetWin.on('closed', () => {
    widgetWin = null;
  });
}

function toggleWidget() {
  if (widgetWin && widgetWin.isVisible()) {
    widgetWin.hide();
  } else if (widgetWin) {
    widgetWin.show();
    widgetWin.focus();
  } else {
    createWidgetWindow();
  }
}

function applyLoginItem() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: readConfig().launchAtLogin !== false });
}

function setupTray() {
  let image = nativeImage.createEmpty();
  try {
    image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')).resize({ width: 16, height: 16 });
  } catch {
    /* empty */
  }
  tray = new Tray(image);
  tray.setToolTip('记一下');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开主界面', click: () => createMainWindow() },
      { label: '显示 / 隐藏浮窗', click: () => toggleWidget() },
      { type: 'separator' },
      {
        label: '开机自启',
        type: 'checkbox',
        checked: readConfig().launchAtLogin !== false,
        click: (item) => {
          patchConfig({ launchAtLogin: item.checked });
          applyLoginItem();
        },
      },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ])
  );
  tray.on('click', () => toggleWidget());
}

async function pollDue() {
  const cfg = readConfig();
  if (!cfg.url || !cfg.token) return;
  try {
    const res = await fetch(cfg.url.replace(/\/+$/, '') + '/functions/v1/api/items', {
      headers: { Authorization: 'Bearer ' + cfg.token },
    });
    if (!res.ok) return;
    const list = await res.json();
    const now = Date.now();
    const toasted = new Set(cfg.toasted || []);
    const due = (list || []).filter(
      (it) =>
        it.status === 'open' &&
        it.remind_at &&
        new Date(it.remind_at).getTime() <= now &&
        new Date(it.remind_at).getTime() > now - 24 * 3600 * 1000 &&
        !toasted.has(it.id)
    );
    if (!due.length) return;
    due.sort((a, b) => new Date(a.remind_at) - new Date(b.remind_at));
    for (const it of due.slice(0, 5)) {
      const notif = new Notification({
        title: '⏰ ' + it.title,
        body: it.tags && it.tags.length ? '#' + it.tags.join(' #') : '记一下 · 按时提醒',
      });
      notif.on('click', () => createMainWindow());
      notif.show();
      toasted.add(it.id);
    }
    patchConfig({ toasted: [...toasted].slice(-400) });
  } catch {
    /* offline */
  }
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.jot.app');
  createMainWindow();
  createWidgetWindow();
  setupTray();
  applyLoginItem();
  try {
    globalShortcut.register('CommandOrControl+Alt+Space', toggleWidget);
  } catch {
    /* occupied */
  }
  setTimeout(pollDue, 4000);
  setInterval(pollDue, 60000);
  app.on('activate', () => createMainWindow());
});

app.on('window-all-closed', () => {
  /* stay in tray */
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

ipcMain.handle('config:get', () => readConfig());

ipcMain.handle('config:set', (_e, cfg) => {
  const merged = { ...readConfig(), ...cfg };
  writeConfig(merged);
  for (const w of [mainWin, widgetWin]) {
    try {
      w?.webContents.send('config:changed', merged);
    } catch {
      /* window gone */
    }
  }
  return merged;
});

ipcMain.handle('window:openMain', () => createMainWindow());
ipcMain.handle('widget:hide', () => widgetWin?.hide());
ipcMain.handle('widget:toggle', () => toggleWidget());
