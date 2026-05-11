// main.js — MomoStudio Pro | Auto-Update via GitHub
const { app, BrowserWindow, dialog } = require('electron');
const { autoUpdater }                = require('electron-updater');

let win;

autoUpdater.autoDownload         = false;  // لا تحمّل تلقائياً — اسأل الأول
autoUpdater.autoInstallOnAppQuit = true;   // ثبّت عند الإغلاق لو اتحمّل

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    title: 'MomoStudio Pro',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.loadFile('index.html');

  // تحقق من التحديثات بعد 3 ثواني من الفتح
  win.webContents.on('did-finish-load', () => {
    setTimeout(() => checkForUpdates(), 3000);
  });
}

function checkForUpdates() {
  autoUpdater.checkForUpdates().catch(err => {
    console.log('Update check failed:', err.message);
  });
}

// ── لقى تحديث → اسأل المستخدم ──
autoUpdater.on('update-available', (info) => {
  dialog.showMessageBox(win, {
    type:      'info',
    title:     'تحديث جديد متاح 🎉',
    message:   `الإصدار ${info.version} متاح الآن!`,
    detail:    `الإصدار الحالي: ${app.getVersion()}\nالإصدار الجديد: ${info.version}\n\nهل تريد تحميل التحديث الآن؟`,
    buttons:   ['تحميل التحديث', 'لاحقاً'],
    defaultId: 0,
    cancelId:  1,
    noLink:    true,
  }).then(({ response }) => {
    if (response === 0) autoUpdater.downloadUpdate();
  });
});

autoUpdater.on('update-not-available', () => {
  console.log('Already up to date.');
});

// ── تقدم التحميل ──
autoUpdater.on('download-progress', ({ percent }) => {
  const p = Math.round(percent);
  win.setProgressBar(p / 100);
  win.setTitle(`MomoStudio Pro — جاري التحديث ${p}%`);
});

// ── اكتمل التحميل → اسأل عن التثبيت ──
autoUpdater.on('update-downloaded', (info) => {
  win.setProgressBar(-1);
  win.setTitle('MomoStudio Pro');

  dialog.showMessageBox(win, {
    type:      'info',
    title:     'التحديث جاهز ✅',
    message:   `الإصدار ${info.version} اتحمّل بنجاح!`,
    detail:    'سيتم إعادة تشغيل التطبيق لتثبيت التحديث.\nهل تريد إعادة التشغيل الآن؟',
    buttons:   ['إعادة التشغيل والتثبيت', 'لاحقاً'],
    defaultId: 0,
    cancelId:  1,
    noLink:    true,
  }).then(({ response }) => {
    if (response === 0) autoUpdater.quitAndInstall();
  });
});

autoUpdater.on('error', (err) => {
  console.log('Updater error:', err.message);
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
