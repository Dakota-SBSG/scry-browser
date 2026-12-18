import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { app, net as electronNet, session, type Session } from 'electron';
import type {
  ActionResult,
  CustomProxyConfig,
  VpnExitCountry,
  VpnMode,
  VpnStatus,
} from '@shared/types';

const VALID_COUNTRIES = new Set<VpnExitCountry>([
  'auto',
  'us',
  'nl',
  'de',
  'se',
  'at',
  'fr',
  'ro',
  'no',
  'pl',
  'ch',
  'lu',
  'dk',
  'fi',
  'it',
  'is',
  'hu',
  'cz',
  'bg',
  'ua',
  'gb',
  'sg',
  'hk',
  'id',
  'za',
]);

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function resolveTorResourcesDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'tor');
  }
  const candidates = [
    path.join(app.getAppPath(), 'resources', 'tor'),
    path.resolve(__dirname, '../../resources/tor'),
    path.resolve(process.cwd(), 'resources', 'tor'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'tor.exe'))) {
      return dir;
    }
  }
  return candidates[0];
}

export class VpnManager {
  private torProcess: ChildProcess | null = null;
  private trackedSessions = new Set<Session>();
  private listeners = new Set<(status: VpnStatus) => void>();

  private mode: VpnMode = 'tor';
  private state: VpnStatus['state'] = 'disconnected';
  private bootstrapProgress = 0;
  private bootstrapSummary: string | null = null;
  private exitCountry: VpnExitCountry = 'auto';
  private customProxy: CustomProxyConfig | null = null;
  private exitIp: string | null = null;
  private isTorVerified = false;
  private socksPort: number | null = null;
  private controlPort: number | null = null;
  private connectedAt: number | null = null;
  private errorMessage: string | null = null;
  private killSwitchEnabled = false;
  private cookieAuthFile: string | null = null;
  private isIntentionalStop = false;
  private lastTorErrorLine: string | null = null;

  constructor() {
    this.trackedSessions.add(session.defaultSession);
    // Supply credentials ONLY when the auth challenge matches our configured 3rd-party proxy host & port
    app.on('login', (event, _wc, _req, authInfo, callback) => {
      if (
        authInfo.isProxy &&
        this.mode === 'custom-proxy' &&
        this.state === 'connected' &&
        this.customProxy?.username &&
        authInfo.host.toLowerCase() === this.customProxy.host.toLowerCase() &&
        authInfo.port === this.customProxy.port
      ) {
        event.preventDefault();
        callback(this.customProxy.username, this.customProxy.password ?? '');
      }
    });
  }

  public registerSession(sess: Session): void {
    this.trackedSessions.add(sess);
    void this.syncProxyForSession(sess);
  }

  public onStatusChange(cb: (status: VpnStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    const snapshot = this.getStatus();
    for (const cb of this.listeners) {
      try {
        cb(snapshot);
      } catch {
        // Ignore listener errors
      }
    }
  }

  public isBinaryAvailable(): boolean {
    const torDir = resolveTorResourcesDir();
    return fs.existsSync(path.join(torDir, 'tor.exe'));
  }

  public getStatus(): VpnStatus {
    return {
      mode: this.mode,
      state: this.state,
      bootstrapProgress: this.bootstrapProgress,
      bootstrapSummary: this.bootstrapSummary,
      exitCountry: this.exitCountry,
      customProxy: this.customProxy
        ? {
            scheme: this.customProxy.scheme,
            host: this.customProxy.host,
            port: this.customProxy.port,
            username: this.customProxy.username,
            label: this.customProxy.label,
          }
        : null,
      exitIp: this.exitIp,
      isTorVerified: this.isTorVerified,
      socksPort: this.socksPort,
      connectedAt: this.connectedAt,
      webrtcProtected: true,
      killSwitchEnabled: this.killSwitchEnabled,
      killSwitchBlocking: this.killSwitchEnabled && this.state !== 'connected',
      binaryAvailable: this.isBinaryAvailable(),
      errorMessage: this.errorMessage,
    };
  }

  public async setMode(mode: VpnMode): Promise<ActionResult<VpnStatus>> {
    if (mode !== 'tor' && mode !== 'custom-proxy') {
      return { ok: false, error: 'Unsupported VPN mode.' };
    }
    if (this.mode !== mode) {
      if (this.state === 'connected' || this.state === 'connecting') {
        await this.disconnect();
      }
      this.mode = mode;
      this.errorMessage = null;
      this.emit();
    }
    return { ok: true, data: this.getStatus() };
  }

  public async setCustomProxy(config: CustomProxyConfig): Promise<ActionResult<VpnStatus>> {
    const scheme = config.scheme;
    if (scheme !== 'socks5' && scheme !== 'http' && scheme !== 'https') {
      return { ok: false, error: 'Proxy protocol must be socks5, http, or https.' };
    }
    const host = (config.host ?? '').trim();
    const port = Number(config.port);
    if (!host || !/^[a-zA-Z0-9.-]+$/.test(host)) {
      return { ok: false, error: 'Enter a valid proxy hostname or IP address.' };
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: 'Port must be between 1 and 65535.' };
    }

    this.customProxy = {
      scheme,
      host,
      port,
      username: config.username?.trim() || undefined,
      password: config.password || undefined,
      label: config.label?.trim() || `${scheme.toUpperCase()} ${host}:${port}`,
    };
    this.mode = 'custom-proxy';
    this.errorMessage = null;
    this.emit();

    if (this.state === 'connected') {
      await this.syncProxyOnAllSessions();
      void this.refreshExitIp();
    }
    return { ok: true, data: this.getStatus() };
  }

  public async setKillSwitch(enabled: boolean): Promise<ActionResult<VpnStatus>> {
    this.killSwitchEnabled = Boolean(enabled);
    await this.syncProxyOnAllSessions();
    this.emit();
    return { ok: true, data: this.getStatus() };
  }

  public async connect(exitCountry?: VpnExitCountry): Promise<ActionResult<VpnStatus>> {
    if (exitCountry && VALID_COUNTRIES.has(exitCountry)) {
      this.exitCountry = exitCountry;
    }

    if (this.state === 'connecting' || this.state === 'connected') {
      return { ok: true, data: this.getStatus() };
    }

    if (this.mode === 'custom-proxy') {
      if (!this.customProxy) {
        this.state = 'error';
        this.errorMessage = 'Configure a 3rd-party VPN / proxy host and port first.';
        this.emit();
        return { ok: false, error: this.errorMessage };
      }
      this.state = 'connected';
      this.bootstrapProgress = 100;
      this.bootstrapSummary = `3rd-party proxy active (${this.customProxy.scheme.toUpperCase()}://${this.customProxy.host}:${this.customProxy.port})`;
      this.exitIp = null;
      this.isTorVerified = false;
      this.connectedAt = Date.now();
      this.errorMessage = null;
      await this.syncProxyOnAllSessions();
      this.emit();
      void this.refreshExitIp();
      return { ok: true, data: this.getStatus() };
    }

    const torDir = resolveTorResourcesDir();
    const torExe = path.join(torDir, 'tor.exe');
    if (!fs.existsSync(torExe)) {
      this.state = 'error';
      this.errorMessage = 'Bundled Tor binary (tor.exe) not found.';
      this.emit();
      return { ok: false, error: this.errorMessage };
    }

    try {
      this.isIntentionalStop = false;
      this.state = 'connecting';
      this.bootstrapProgress = 0;
      this.bootstrapSummary = 'Starting Tor privacy tunnel...';
      this.exitIp = null;
      this.isTorVerified = false;
      this.connectedAt = null;
      this.errorMessage = null;
      this.lastTorErrorLine = null;
      this.emit();

      const socksPort = await findFreePort();
      const controlPort = await findFreePort();
      this.socksPort = socksPort;
      this.controlPort = controlPort;

      const dataDir = path.join(app.getPath('userData'), 'scry-tor-data');
      fs.mkdirSync(dataDir, { recursive: true });
      const cookieFile = path.join(dataDir, 'control_auth_cookie');
      this.cookieAuthFile = cookieFile;

      const args: string[] = [
        '--SocksPort',
        `127.0.0.1:${socksPort}`,
        '--ControlPort',
        `127.0.0.1:${controlPort}`,
        '--CookieAuthentication',
        '1',
        '--CookieAuthFile',
        cookieFile,
        '--DataDirectory',
        dataDir,
        '--AvoidDiskWrites',
        '1',
      ];

      const geoip = path.join(torDir, 'geoip');
      const geoip6 = path.join(torDir, 'geoip6');
      if (fs.existsSync(geoip)) {
        args.push('--GeoIPFile', geoip);
      }
      if (fs.existsSync(geoip6)) {
        args.push('--GeoIPv6File', geoip6);
      }
      if (this.exitCountry !== 'auto') {
        args.push('--ExitNodes', `{${this.exitCountry}}`, '--StrictNodes', '1');
      }

      const proc = spawn(torExe, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.torProcess = proc;

      let lineBuf = '';
      const handleOutput = (chunk: Buffer) => {
        lineBuf += chunk.toString('utf8');
        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() ?? '';
        for (const line of lines) {
          this.parseTorLogLine(line);
        }
      };

      proc.stdout?.on('data', handleOutput);
      proc.stderr?.on('data', handleOutput);

      proc.on('error', (err) => {
        if (this.isIntentionalStop) return;
        this.state = 'error';
        this.errorMessage = `Failed to start Tor: ${err.message}`;
        this.torProcess = null;
        void this.syncProxyOnAllSessions();
        this.emit();
      });

      proc.on('exit', (code) => {
        const wasIntentional = this.isIntentionalStop;
        if (this.torProcess === proc) {
          this.torProcess = null;
        }
        if (!wasIntentional && this.state !== 'disconnected') {
          this.state = 'error';
          this.errorMessage = this.lastTorErrorLine
            ? `Tor error: ${this.lastTorErrorLine}`
            : `Tor tunnel exited unexpectedly (code ${code ?? 'unknown'}).`;
          this.socksPort = null;
          this.controlPort = null;
          this.connectedAt = null;
          void this.syncProxyOnAllSessions();
          this.emit();
        }
      });

      return { ok: true, data: this.getStatus() };
    } catch (err) {
      this.state = 'error';
      this.errorMessage = err instanceof Error ? err.message : String(err);
      this.emit();
      return { ok: false, error: this.errorMessage };
    }
  }

  private parseTorLogLine(line: string): void {
    const errMatch = line.match(/\[err\]\s*(.+)/i);
    if (errMatch?.[1]) {
      this.lastTorErrorLine = errMatch[1].trim();
    }

    const match = line.match(/Bootstrapped (\d+)% \(([^)]+)\):\s*(.+)/);
    if (!match) return;

    const pct = Math.min(100, Math.max(0, Number.parseInt(match[1], 10)));
    const summary = match[3]?.trim() || match[2]?.trim() || null;

    this.bootstrapProgress = pct;
    this.bootstrapSummary = summary;

    if (pct >= 100 && this.state === 'connecting' && this.socksPort) {
      void this.finalizeConnection(this.socksPort);
    } else {
      this.emit();
    }
  }

  private async finalizeConnection(socksPort: number): Promise<void> {
    await this.applyProxyToAllSessions(socksPort);
    if (this.isIntentionalStop || !this.torProcess) return;

    this.state = 'connected';
    this.bootstrapProgress = 100;
    this.bootstrapSummary = 'Encrypted 3-hop Tor tunnel active';
    this.connectedAt = Date.now();
    this.errorMessage = null;
    this.emit();

    // Fetch masked exit IP asynchronously through the Tor proxy
    void this.refreshExitIp();
  }

  public async refreshExitIp(): Promise<void> {
    if (this.state !== 'connected') return;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const res = await electronNet.fetch('https://check.torproject.org/api/ip', {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);
      if (res.ok && this.state === 'connected') {
        const data = (await res.json()) as { IsTor?: boolean; IP?: string };
        if (typeof data.IP === 'string' && data.IP.trim()) {
          this.exitIp = data.IP.trim();
          this.isTorVerified = Boolean(data.IsTor);
          this.emit();
        }
      }
    } catch {
      // Non-fatal: tunnel is still active even if check.torproject.org timed out
    }
  }

  public async newIdentity(): Promise<ActionResult<VpnStatus>> {
    if (this.state !== 'connected' || !this.controlPort || !this.cookieAuthFile) {
      return { ok: false, error: 'VPN is not connected.' };
    }
    if (!fs.existsSync(this.cookieAuthFile)) {
      return { ok: false, error: 'Tor control cookie not found.' };
    }

    try {
      const cookieHex = fs.readFileSync(this.cookieAuthFile).toString('hex').toUpperCase();
      await this.sendControlCommand(this.controlPort, cookieHex, 'SIGNAL NEWNYM');
      this.exitIp = null;
      this.emit();
      // Give Tor a moment to build a fresh circuit, then refresh exit IP
      setTimeout(() => {
        void this.refreshExitIp();
      }, 1200);
      return { ok: true, data: this.getStatus() };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to rotate Tor circuit.',
      };
    }
  }

  private sendControlCommand(port: number, cookieHex: string, command: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: '127.0.0.1', port });
      let response = '';
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error('Tor control port timed out.'));
      }, 5000);

      socket.on('connect', () => {
        socket.write(`AUTHENTICATE ${cookieHex}\r\n${command}\r\nQUIT\r\n`);
      });

      socket.on('data', (chunk) => {
        response += chunk.toString('utf8');
      });

      socket.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });

      socket.on('close', () => {
        clearTimeout(timer);
        if (response.includes('250 OK')) {
          resolve();
        } else {
          reject(new Error(`Tor control rejected command: ${response.trim()}`));
        }
      });
    });
  }

  public async setExitCountry(country: VpnExitCountry): Promise<ActionResult<VpnStatus>> {
    if (!VALID_COUNTRIES.has(country)) {
      return { ok: false, error: 'Unsupported exit country.' };
    }
    const changed = this.exitCountry !== country;
    this.exitCountry = country;
    this.emit();

    if (changed && (this.state === 'connected' || this.state === 'connecting')) {
      await this.disconnect();
      return this.connect(country);
    }
    return { ok: true, data: this.getStatus() };
  }

  public async disconnect(): Promise<ActionResult<VpnStatus>> {
    this.isIntentionalStop = true;

    const proc = this.torProcess;
    this.torProcess = null;
    if (proc && proc.exitCode === null && !proc.killed) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(forceKillTimer);
          clearTimeout(maxWaitTimer);
          resolve();
        };

        proc.once('exit', done);
        proc.once('close', done);

        try {
          proc.kill('SIGTERM');
        } catch {
          done();
          return;
        }

        const forceKillTimer = setTimeout(() => {
          try {
            if (proc.exitCode === null) proc.kill('SIGKILL');
          } catch {
            // Ignore
          }
        }, 600);

        const maxWaitTimer = setTimeout(done, 2500);
      });
    }

    this.state = 'disconnected';
    this.bootstrapProgress = 0;
    this.bootstrapSummary = null;
    this.exitIp = null;
    this.isTorVerified = false;
    this.socksPort = null;
    this.controlPort = null;
    this.connectedAt = null;
    this.errorMessage = null;
    this.lastTorErrorLine = null;
    await this.syncProxyOnAllSessions();
    this.emit();

    return { ok: true, data: this.getStatus() };
  }

  public destroy(): void {
    this.isIntentionalStop = true;
    const proc = this.torProcess;
    this.torProcess = null;
    if (proc && !proc.killed) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // Ignore
      }
    }
  }

  private async syncProxyForSession(sess: Session): Promise<void> {
    if (this.state === 'connected' && this.mode === 'custom-proxy' && this.customProxy) {
      try {
        await sess.setProxy({
          mode: 'fixed_servers',
          proxyRules: `${this.customProxy.scheme}://${this.customProxy.host}:${this.customProxy.port}`,
          proxyBypassRules: '<local>',
        });
      } catch {
        // Ignore closed/destroyed sessions
      }
    } else if (this.state === 'connected' && this.socksPort) {
      await this.applyProxyToSession(sess, this.socksPort);
    } else if (this.killSwitchEnabled) {
      // Fail-closed blackhole SOCKS5 proxy: blocks all non-local traffic & DNS leaks
      try {
        await sess.setProxy({
          mode: 'fixed_servers',
          proxyRules: 'socks5://127.0.0.1:1',
          proxyBypassRules: '<local>',
        });
      } catch {
        // Ignore closed/destroyed sessions
      }
    } else {
      try {
        await sess.setProxy({ mode: 'direct' });
      } catch {
        // Ignore closed/destroyed sessions
      }
    }
  }

  private async syncProxyOnAllSessions(): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const sess of this.trackedSessions) {
      tasks.push(this.syncProxyForSession(sess));
    }
    await Promise.all(tasks);
  }

  private async applyProxyToSession(sess: Session, socksPort: number): Promise<void> {
    try {
      await sess.setProxy({
        mode: 'fixed_servers',
        proxyRules: `socks5://127.0.0.1:${socksPort}`,
        proxyBypassRules: '<local>',
      });
    } catch {
      // Ignore closed/destroyed sessions
    }
  }

  private async applyProxyToAllSessions(socksPort: number): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const sess of this.trackedSessions) {
      tasks.push(this.applyProxyToSession(sess, socksPort));
    }
    await Promise.all(tasks);
  }
}
