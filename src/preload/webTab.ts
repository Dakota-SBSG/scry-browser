import { ipcRenderer, webFrame } from 'electron';

/**
 * Sandboxed web-tab preload script (sandbox: true, contextIsolation: true).
 * Exposes ZERO privileged APIs to web pages; aligns navigator.userAgentData
 * (UA-CH JavaScript API) with SCRY's HTTP Sec-CH-UA & User-Agent headers.
 */
function installScryUserAgentData(): void {
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const chromeMatch = ua.match(/Chrome\/([\d.]+)/i);
    const chromeFull = chromeMatch ? chromeMatch[1] : '134.0.0.0';
    const chromeMajor = chromeFull.split('.')[0] || '134';
    const scryMatch = ua.match(/SCRY\/([\d.]+)/i);
    const scryShort = scryMatch ? scryMatch[1] : '1.0';
    const scryMajor = scryShort.split('.')[0] || '1';
    const scryParts = scryShort.split('.');
    while (scryParts.length < 4) scryParts.push('0');
    const scryFull = scryParts.slice(0, 4).join('.');

    let blockWebAuthnPrompts = true;
    try {
      const flags = ipcRenderer.sendSync('webtab:get-privacy-flags') as {
        blockWebAuthnPrompts?: boolean;
      } | null;
      if (flags && typeof flags.blockWebAuthnPrompts === 'boolean') {
        blockWebAuthnPrompts = flags.blockWebAuthnPrompts;
      }
    } catch {
      // Default to blocking unsolicited Windows Security passkey popups
    }

    const config = JSON.stringify({
      scryMajor,
      scryFull,
      chromeMajor,
      chromeFull,
      blockWebAuthnPrompts,
    });

    const patchScript = `(() => {
      try {
        const cfg = ${config};
        const orig = navigator.userAgentData;
        if (!orig) return;
        const brands = Object.freeze([
          Object.freeze({ brand: 'SCRY', version: cfg.scryMajor }),
          Object.freeze({ brand: 'Chromium', version: cfg.chromeMajor }),
          Object.freeze({ brand: 'Not:A-Brand', version: '24' }),
        ]);
        const fullVersionList = Object.freeze([
          Object.freeze({ brand: 'SCRY', version: cfg.scryFull }),
          Object.freeze({ brand: 'Chromium', version: cfg.chromeFull }),
          Object.freeze({ brand: 'Not:A-Brand', version: '24.0.0.0' }),
        ]);
        const platform = orig.platform || 'Windows';
        const mobile = Boolean(orig.mobile);
        const scryUaData = Object.create(Object.getPrototypeOf(orig));
        Object.defineProperties(scryUaData, {
          brands: { get: () => brands, enumerable: true, configurable: true },
          mobile: { get: () => mobile, enumerable: true, configurable: true },
          platform: { get: () => platform, enumerable: true, configurable: true },
          toJSON: {
            value: () => ({ brands: brands.map((b) => ({ ...b })), mobile, platform }),
            enumerable: true,
            configurable: true,
          },
          getHighEntropyValues: {
            value: async (hints) => {
              const base = typeof orig.getHighEntropyValues === 'function'
                ? await orig.getHighEntropyValues(hints)
                : {};
              const out = { ...base, brands: brands.map((b) => ({ ...b })), mobile, platform };
              if (Array.isArray(hints)) {
                if (hints.includes('fullVersionList')) {
                  out.fullVersionList = fullVersionList.map((b) => ({ ...b }));
                }
                if (hints.includes('uaFullVersion')) {
                  out.uaFullVersion = cfg.scryFull;
                }
              }
              return out;
            },
            enumerable: true,
            configurable: true,
          },
        });
        Object.defineProperty(Navigator.prototype, 'userAgentData', {
          get: () => scryUaData,
          enumerable: true,
          configurable: true,
        });

        // Global Privacy Control & Do Not Track JS signals
        Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', {
          get: () => true,
          enumerable: true,
          configurable: true,
        });
        Object.defineProperty(Navigator.prototype, 'doNotTrack', {
          get: () => '1',
          enumerable: true,
          configurable: true,
        });

        // Suppress unsolicited website Passkey / Windows Security popups when enabled
        if (cfg.blockWebAuthnPrompts && navigator.credentials) {
          const origGet = navigator.credentials.get?.bind(navigator.credentials);
          const origCreate = navigator.credentials.create?.bind(navigator.credentials);
          if (origGet) {
            navigator.credentials.get = function (options) {
              if (options && typeof options === 'object' && 'publicKey' in options) {
                return Promise.reject(
                  new DOMException('Passkey prompts are disabled in SCRY settings.', 'NotAllowedError')
                );
              }
              return origGet(options);
            };
          }
          if (origCreate) {
            navigator.credentials.create = function (options) {
              if (options && typeof options === 'object' && 'publicKey' in options) {
                return Promise.reject(
                  new DOMException('Passkey prompts are disabled in SCRY settings.', 'NotAllowedError')
                );
              }
              return origCreate(options);
            };
          }
          if (typeof PublicKeyCredential !== 'undefined' && PublicKeyCredential.isConditionalMediationAvailable) {
            PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
          }
        }

        // Anti-fingerprinting: clamp hardware concurrency & device memory, remove Battery API
        const realCores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 4;
        Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', {
          get: () => Math.min(4, Math.max(2, realCores)),
          enumerable: true,
          configurable: true,
        });
        if ('deviceMemory' in Navigator.prototype) {
          Object.defineProperty(Navigator.prototype, 'deviceMemory', {
            get: () => 4,
            enumerable: true,
            configurable: true,
          });
        }
        if ('getBattery' in Navigator.prototype) {
          Object.defineProperty(Navigator.prototype, 'getBattery', {
            value: undefined,
            configurable: true,
          });
        }

        // Anti-fingerprinting: normalize WebGL unmasked GPU vendor/renderer strings
        const patchWebGL = (proto) => {
          if (!proto || typeof proto.getParameter !== 'function') return;
          const origGetParam = proto.getParameter;
          proto.getParameter = function (param) {
            if (param === 0x9245) return 'Google Inc. (Generic)';
            if (param === 0x9246) return 'ANGLE (Generic, OpenGL)';
            return origGetParam.call(this, param);
          };
        };
        if (typeof WebGLRenderingContext !== 'undefined') patchWebGL(WebGLRenderingContext.prototype);
        if (typeof WebGL2RenderingContext !== 'undefined') patchWebGL(WebGL2RenderingContext.prototype);

        // Anti-fingerprinting: subtle per-session LSB canvas noise on fingerprint-sized canvases
        const seed = (Math.random() * 0xffffffff) >>> 0;
        const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function (...args) {
          try {
            if (this.width > 0 && this.height > 0 && this.width * this.height <= 400 * 400) {
              const ctx = this.getContext('2d');
              if (ctx) {
                const px = ctx.getImageData(0, 0, 1, 1);
                px.data[0] = (px.data[0] ^ (seed & 1)) & 0xff;
                px.data[1] = (px.data[1] ^ ((seed >>> 1) & 1)) & 0xff;
                ctx.putImageData(px, 0, 0);
              }
            }
          } catch {}
          return origToDataURL.apply(this, args);
        };

        // Active YouTube Ad Blocker (strips player ad payloads + auto-skips fallback ads)
        const host = (location && location.hostname || '').toLowerCase();
        if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
          const stripYtAds = (obj) => {
            if (!obj || typeof obj !== 'object') return obj;
            delete obj.adPlacements;
            delete obj.playerAds;
            delete obj.adSlots;
            delete obj.adBreakHeartbeatParams;
            return obj;
          };

          try {
            if (window.ytInitialPlayerResponse) {
              stripYtAds(window.ytInitialPlayerResponse);
            }
          } catch {}

          const origFetch = window.fetch;
          if (typeof origFetch === 'function') {
            window.fetch = async function (...args) {
              const res = await origFetch.apply(this, args);
              try {
                const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
                if (reqUrl.includes('/youtubei/v1/player')) {
                  const clone = res.clone();
                  const data = await clone.json();
                  stripYtAds(data);
                  const headers = new Headers(res.headers);
                  headers.delete('content-length');
                  return new Response(JSON.stringify(data), {
                    status: res.status,
                    statusText: res.statusText,
                    headers,
                  });
                }
              } catch {}
              return res;
            };
          }

          const sweepYouTubeAd = () => {
            try {
              const player = document.querySelector('.html5-video-player');
              if (player && player.classList.contains('ad-showing')) {
                const video = player.querySelector('video');
                if (video) {
                  video.muted = true;
                  if (Number.isFinite(video.duration) && video.duration > 0) {
                    video.currentTime = video.duration;
                  } else {
                    video.playbackRate = 16;
                  }
                }
                const skipBtn = document.querySelector(
                  '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, button[id^="skip-button"]'
                );
                if (skipBtn && typeof skipBtn.click === 'function') {
                  skipBtn.click();
                }
              }
            } catch {}
          };

          window.setInterval(sweepYouTubeAd, 300);
        } else {
          // Publisher sticky/floating banner ad cleaner (Freestar, Playwire, NitroPay, Primis, adhesion bars)
          const AD_STICKY_RE = /(?:freestar|fs[-_]sticky|sticky[-_]footer|primis|playwire|nitropay|adhesion|anchor[-_]?ad|sticky[-_]?ad|ad[-_]?sticky|pw[-_]?corner|ezoic[-_]?ad|leaderboard[-_]?ad)/i;
          const hideStickyAds = () => {
            try {
              const nodes = document.querySelectorAll('div, aside, section, iframe');
              for (let i = 0; i < nodes.length; i++) {
                const el = nodes[i];
                const tag = ((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')).trim();
                if (!tag || !AD_STICKY_RE.test(tag)) continue;
                el.style.setProperty('display', 'none', 'important');
                el.style.setProperty('height', '0', 'important');
                el.style.setProperty('visibility', 'hidden', 'important');
              }
            } catch {}
          };
          let sweepScheduled = false;
          const scheduleSweep = () => {
            if (sweepScheduled) return;
            sweepScheduled = true;
            window.requestAnimationFrame(() => {
              sweepScheduled = false;
              hideStickyAds();
            });
          };
          const startObserver = () => {
            hideStickyAds();
            try {
              const obs = new MutationObserver(scheduleSweep);
              if (document.body) {
                obs.observe(document.body, { childList: true, subtree: true });
              }
            } catch {}
          };
          if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', startObserver, { once: true });
          } else {
            startObserver();
          }
          window.setTimeout(hideStickyAds, 1500);
          window.setTimeout(hideStickyAds, 4000);
        }
      } catch {}
    })();`;

    void webFrame.executeJavaScript(patchScript, false).catch(() => {});
  } catch {
    // Never break page execution
  }
}

installScryUserAgentData();

// Isolated multi-step + SPA login detector for "Ask to save accounts and passwords"
(() => {
  let rememberedUsername = '';
  let lastSentKey = '';

  const isUsernameInput = (el: HTMLInputElement): boolean => {
    const t = (el.type || 'text').toLowerCase();
    if (t === 'email') return true;
    if (t === 'text' || t === 'tel') {
      const hint = `${el.name} ${el.id} ${el.autocomplete} ${el.placeholder}`.toLowerCase();
      return /user|email|login|identif|account|phone/.test(hint) || t === 'text';
    }
    return false;
  };

  const captureUsernameFromDom = (): string => {
    const inputs = Array.from(document.querySelectorAll('input'));
    for (const inp of inputs) {
      if (isUsernameInput(inp) && inp.value.trim().length > 0 && inp.value.trim().length <= 320) {
        rememberedUsername = inp.value.trim();
        return rememberedUsername;
      }
    }
    return rememberedUsername;
  };

  const tryEmitLogin = (): void => {
    try {
      const inputs = Array.from(document.querySelectorAll('input'));
      const passInput = inputs.find((i) => i.type === 'password' && i.value.length > 0);
      if (!passInput) return;
      const username = captureUsernameFromDom();
      if (!username) return;
      const url = window.location.href;
      const site = window.location.hostname || url;
      const dedupeKey = `${site}|${username}|${passInput.value.length}`;
      if (dedupeKey === lastSentKey) return;
      lastSentKey = dedupeKey;
      ipcRenderer.send('webtab:login-submitted', {
        site,
        url,
        username,
        password: passInput.value,
      });
    } catch {
      // Ignore DOM access errors
    }
  };

  // Track username across multi-step SPA logins (e.g. Google / Microsoft Step 1 -> Step 2)
  window.addEventListener(
    'input',
    (ev) => {
      const el = ev.target;
      if (el instanceof HTMLInputElement && isUsernameInput(el) && el.value.trim()) {
        rememberedUsername = el.value.trim();
      }
    },
    true
  );

  // 1. Standard form submit
  window.addEventListener('submit', () => tryEmitLogin(), true);

  // 2. Pressing Enter inside a password field (SPA logins)
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key === 'Enter' && ev.target instanceof HTMLInputElement && ev.target.type === 'password') {
        tryEmitLogin();
      }
    },
    true
  );

  // 3. Clicking Next / Sign In / Log In button while password field is filled
  window.addEventListener(
    'click',
    (ev) => {
      const target = ev.target as HTMLElement | null;
      const btn = target?.closest?.('button, input[type="submit"], [role="button"]');
      if (btn) {
        tryEmitLogin();
      }
    },
    true
  );

  // 4. In-page Shadow DOM Autofill Dropdown directly below focused login inputs
  let hostEl: HTMLDivElement | null = null;
  let activeInput: HTMLInputElement | null = null;

  const removeDropdown = () => {
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
    activeInput = null;
  };

  const setNativeInputValue = (el: HTMLInputElement, val: string) => {
    const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    if (proto?.set) proto.set.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const isVisibleInput = (el: HTMLInputElement) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  const fillCredential = (creds: { username: string; password: string }) => {
    const inputs = Array.from(document.querySelectorAll('input')).filter(isVisibleInput);
    const passInput = inputs.find((i) => i.type === 'password');
    let userInput: HTMLInputElement | null = null;

    if (activeInput && activeInput.type === 'password') {
      setNativeInputValue(activeInput, creds.password);
      const idx = inputs.indexOf(activeInput);
      for (let j = idx - 1; j >= 0; j--) {
        if (isUsernameInput(inputs[j])) {
          userInput = inputs[j];
          break;
        }
      }
      if (userInput) setNativeInputValue(userInput, creds.username);
    } else if (activeInput && isUsernameInput(activeInput)) {
      setNativeInputValue(activeInput, creds.username);
      if (passInput) setNativeInputValue(passInput, creds.password);
    } else {
      if (passInput) setNativeInputValue(passInput, creds.password);
      userInput = inputs.find((i) => isUsernameInput(i)) ?? null;
      if (userInput) setNativeInputValue(userInput, creds.username);
    }
  };

  const showAutofillDropdown = async (input: HTMLInputElement) => {
    if (input.readOnly || input.disabled) return;
    const isPass = input.type === 'password';
    const isUser = isUsernameInput(input);
    if (!isPass && !isUser) return;

    let matches: Array<{ id: string; site: string; url: string; username: string }> = [];
    try {
      matches = (await ipcRenderer.invoke('webtab:get-matching-logins')) ?? [];
    } catch {
      return;
    }
    if (!Array.isArray(matches) || matches.length === 0) {
      removeDropdown();
      return;
    }

    removeDropdown();
    activeInput = input;

    const rect = input.getBoundingClientRect();
    const container = document.createElement('div');
    container.style.position = 'fixed';
    container.style.left = `${Math.max(8, rect.left)}px`;
    container.style.top = `${rect.bottom + 4}px`;
    container.style.width = `${Math.max(240, Math.min(360, rect.width))}px`;
    container.style.zIndex = '2147483647';

    const shadow = container.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .scry-af {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #14171f;
        color: #e5e7eb;
        border: 1px solid rgba(255,255,255,0.14);
        border-radius: 10px;
        box-shadow: 0 12px 32px rgba(0,0,0,0.55);
        overflow: hidden;
      }
      .scry-af-hdr {
        padding: 6px 10px;
        font-size: 10px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #34d399;
        border-bottom: 1px solid rgba(255,255,255,0.08);
        background: rgba(16,185,129,0.08);
      }
      .scry-af-item {
        display: flex;
        flex-direction: column;
        width: 100%;
        text-align: left;
        background: transparent;
        border: none;
        padding: 8px 10px;
        cursor: pointer;
        color: #e5e7eb;
      }
      .scry-af-item:hover {
        background: rgba(99,102,241,0.18);
      }
      .scry-af-user {
        font-size: 12px;
        font-weight: 600;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .scry-af-site {
        font-size: 10px;
        color: #9ca3af;
        margin-top: 2px;
      }
    `;

    const box = document.createElement('div');
    box.className = 'scry-af';
    const hdr = document.createElement('div');
    hdr.className = 'scry-af-hdr';
    hdr.textContent = 'SCRY Vault Autofill';
    box.appendChild(hdr);

    for (const m of matches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scry-af-item';
      const u = document.createElement('div');
      u.className = 'scry-af-user';
      u.textContent = m.username;
      const s = document.createElement('div');
      s.className = 'scry-af-site';
      s.textContent = `${m.site} • Click to fill`;
      btn.appendChild(u);
      btn.appendChild(s);

      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        void ipcRenderer.invoke('webtab:autofill-login', m.id).then((res: {
          ok?: boolean;
          data?: { username: string; password: string };
        }) => {
          if (res?.ok && res.data) {
            fillCredential(res.data);
          }
          removeDropdown();
        });
      });

      box.appendChild(btn);
    }

    shadow.appendChild(style);
    shadow.appendChild(box);
    document.documentElement.appendChild(container);
    hostEl = container;
  };

  window.addEventListener(
    'focusin',
    (ev) => {
      if (ev.target instanceof HTMLInputElement) {
        void showAutofillDropdown(ev.target);
      }
    },
    true
  );

  window.addEventListener(
    'mousedown',
    (ev) => {
      if (hostEl && ev.target !== activeInput && !hostEl.contains(ev.target as Node)) {
        removeDropdown();
      }
    },
    true
  );

  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key === 'Escape') removeDropdown();
    },
    true
  );

  window.addEventListener('scroll', () => removeDropdown(), true);
})();
