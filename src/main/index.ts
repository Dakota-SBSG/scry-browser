import { app, Menu } from 'electron';
import { registerIpcHandlers } from './ipc/registerHandlers';
import { buildScryIdentity } from './privacy/browserIdentity';
import {
  DEADMAN_HEADLESS_FLAG,
  evaluateDeadManState,
  readDeadManStateFromDir,
} from './security/deadManSwitch';
import { executeScorchedEarth } from './security/scorchedEarth';
import { WindowManager } from './window/windowManager';

let windowManager: WindowManager | null = null;

function bootstrap(): void {
  // Headless offline watchdog mode invoked by optional Windows Scheduled Task
  if (process.argv.includes(DEADMAN_HEADLESS_FLAG)) {
    app.whenReady().then(async () => {
      const state = readDeadManStateFromDir(app.getPath('userData'));
      if (evaluateDeadManState(state).expired) {
        await executeScorchedEarth({
          vaultManager: null,
          closeAllWindows: () => {},
          relaunch: false,
        });
      } else {
        app.exit(0);
      }
    });
    return;
  }

  const allowMulti =
    process.env.SCRY_ALLOW_MULTI_INSTANCE === '1' ||
    process.env.AETHER_ALLOW_MULTI_INSTANCE === '1';
  if (!allowMulti) {
    const gotLock = app.requestSingleInstanceLock();
    if (!gotLock) {
      app.quit();
      return;
    }

    app.on('second-instance', () => {
      windowManager?.focusAnyWindow();
    });
  }

  if (process.platform === 'win32') {
    app.setAppUserModelId('com.scry.browser');
  }

  // Enforce OS-level Chromium sandbox on all renderer processes unconditionally
  app.enableSandbox();

  // Defense-in-depth: block any <webview> attachment across all WebContents
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (ev) => {
      ev.preventDefault();
    });
  });

  // Prevent WebRTC from leaking local or non-proxied public IPs when VPN is active
  app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');
  // Prevent GPU shader disk-cache corruption after Scorched Earth wipes userData
  app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

  app.whenReady().then(() => {
    const identity = buildScryIdentity(
      app.userAgentFallback,
      app.getVersion(),
      process.versions.chrome
    );
    app.userAgentFallback = identity.userAgent;

    if (process.platform !== 'darwin') {
      Menu.setApplicationMenu(null);
    }

    windowManager = new WindowManager();
    registerIpcHandlers(windowManager);

    // Enforce Dead Man's Switch BEFORE opening any window if deadline expired while closed
    if (windowManager.startDeadManSwitchMonitor()) {
      return;
    }

    const initialUrl = process.env.SCRY_START_URL ?? process.env.AETHER_START_URL;
    windowManager.createWindow({ isPrivate: false, initialUrl });

    app.on('activate', () => {
      if (windowManager && !windowManager.hasWindows()) {
        windowManager.createWindow({ isPrivate: false });
      }
    });
  });

  app.on('will-quit', () => {
    windowManager?.dispose();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

bootstrap();
