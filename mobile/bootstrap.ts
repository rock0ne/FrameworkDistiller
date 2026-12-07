// Android entry point. There is no Node server on a phone, so this file:
//  1. sets up the few Node globals server.ts expects (process, Buffer);
//  2. loads server.ts so its /api routes register on the in-browser Express stand-in;
//  3. routes window.fetch('/api/...') to those routes (the chosen AI provider is then
//     called directly from the device with the user's own key);
//  4. shows a settings sheet to pick Gemini, Claude or ChatGPT and add keys;
//  5. starts the normal React app.
import { Buffer } from 'buffer';
import { Capacitor, registerPlugin } from '@capacitor/core';

const PROVIDERS = ['gemini', 'anthropic', 'openai'] as const;
type Provider = (typeof PROVIDERS)[number];
const LABEL: Record<Provider, string> = { gemini: 'Gemini', anthropic: 'Claude', openai: 'ChatGPT' };
const SOURCE: Record<Provider, string> = {
  gemini: 'Google AI Studio',
  anthropic: 'Anthropic Console',
  openai: 'OpenAI Platform',
};
const LS = {
  provider: 'fd.aiProvider',
  key: (p: Provider) => `fd.apiKey.${p}`,
  model: (p: Provider) => `fd.model.${p}`,
  seen: 'fd.keyPromptSeen',
};

// ---------- API key storage ----------
// On the phone, keys are kept by the native SecureKeys plugin (AES-GCM with a key held in
// the Android Keystore), not in WebView localStorage. They are loaded into memory once at
// start-up because the AI calls are made from this WebView. Keys saved in localStorage by
// v1.0.0 are moved into the secure store on first launch and deleted from localStorage.
interface SecureKeysPlugin {
  getAll(): Promise<{ values: Record<string, string> }>;
  set(opts: { name: string; value: string }): Promise<void>;
  remove(opts: { name: string }): Promise<void>;
}
const secure = Capacitor.isNativePlatform() ? registerPlugin<SecureKeysPlugin>('SecureKeys') : null;
const keyCache: Partial<Record<Provider, string>> = {};

async function loadKeys(): Promise<void> {
  if (!secure) {
    // Browser preview of the Android build only: no native store, keep the old behaviour.
    for (const p of PROVIDERS) keyCache[p] = localStorage.getItem(LS.key(p)) || '';
    return;
  }
  try {
    const { values } = await secure.getAll();
    for (const p of PROVIDERS) keyCache[p] = values[LS.key(p)] || '';
    for (const p of PROVIDERS) {
      const legacy = localStorage.getItem(LS.key(p));
      if (!legacy) continue;
      if (!keyCache[p]) {
        await secure.set({ name: LS.key(p), value: legacy });
        keyCache[p] = legacy;
      }
      localStorage.removeItem(LS.key(p));
    }
  } catch (err) {
    console.warn('Secure key store unavailable:', err);
  }
}

async function saveKey(p: Provider, value: string | null): Promise<void> {
  if (!secure) {
    if (value) localStorage.setItem(LS.key(p), value);
    else localStorage.removeItem(LS.key(p));
  } else if (value) {
    await secure.set({ name: LS.key(p), value });
  } else {
    await secure.remove({ name: LS.key(p) });
  }
  keyCache[p] = value || '';
}

const getKey = (p: Provider) => keyCache[p] || '';
await loadKeys();

const g = globalThis as any;
g.Buffer = g.Buffer || Buffer;
g.global = g.global || g;
g.process = g.process || {};
g.process.env = g.process.env || {};
g.process.env.NODE_ENV = 'production';
const envGetter = (name: string, read: () => string) =>
  Object.defineProperty(g.process.env, name, { get: read, configurable: true, enumerable: true });
envGetter('AI_PROVIDER', () => localStorage.getItem(LS.provider) || 'gemini');
envGetter('GEMINI_API_KEY', () => getKey('gemini'));
envGetter('ANTHROPIC_API_KEY', () => getKey('anthropic'));
envGetter('OPENAI_API_KEY', () => getKey('openai'));
envGetter('ANTHROPIC_MODEL', () => localStorage.getItem(LS.model('anthropic')) || '');
envGetter('OPENAI_MODEL', () => localStorage.getItem(LS.model('openai')) || '');
g.process.exit = () => undefined;
g.process.cwd = () => '/';
g.process.platform = 'android';
g.process.versions = g.process.versions || {};
g.process.nextTick = (fn: (...a: unknown[]) => void, ...args: unknown[]) => queueMicrotask(() => fn(...args));

const currentProvider = (): Provider => {
  const p = localStorage.getItem(LS.provider) as Provider | null;
  return p && PROVIDERS.includes(p) ? p : 'gemini';
};
const anyKey = () => PROVIDERS.some((p) => Boolean(getKey(p)));

// ---------- settings sheet ----------
const inputCss =
  'width:100%;box-sizing:border-box;padding:10px 11px;border-radius:9px;border:1px solid #334155;background:#131922;color:#f1f5f9;font-size:14px;font-family:monospace';

function showKeyPrompt(reason?: string) {
  if (document.getElementById('fd-key-overlay')) return;
  const sel = currentProvider();
  const keyField = (p: Provider) => `
    <div style="margin-top:10px">
      <div style="display:flex;justify-content:space-between;font-size:12px;color:#94a3b8;margin-bottom:4px">
        <span>${LABEL[p]} key (${SOURCE[p]})</span>
        <span><span data-saved="${p}" style="color:#34d399">${getKey(p) ? 'saved' : ''}</span>
        <button data-clear="${p}" style="background:none;border:0;color:#f87171;font-size:12px;padding:0 0 0 6px">Remove</button></span>
      </div>
      <input data-key="${p}" type="password" autocomplete="off" spellcheck="false" placeholder="Paste to add or replace" style="${inputCss}" />
      ${
        p === 'gemini'
          ? ''
          : `<input data-model="${p}" type="text" spellcheck="false" placeholder="Model (default ${
              p === 'anthropic' ? 'claude-opus-5-5' : 'gpt-5'
            })" value="${localStorage.getItem(LS.model(p)) || ''}" style="${inputCss};margin-top:6px" />`
      }
    </div>`;

  const wrap = document.createElement('div');
  wrap.id = 'fd-key-overlay';
  wrap.innerHTML = `
    <div style="position:fixed;left:0;top:0;width:100vw;height:100dvh;box-sizing:border-box;z-index:2147483647;background:rgba(2,6,12,.72);display:flex;align-items:center;justify-content:center;padding:14px;font-family:system-ui,sans-serif">
      <div style="box-sizing:border-box;width:min(460px, calc(100vw - 28px));max-height:92dvh;overflow:auto;background:#0b0f14;color:#e2e8f0;border:1px solid #1e293b;border-radius:14px;padding:18px">
        <div style="font-size:17px;font-weight:700;margin-bottom:6px">AI provider &amp; API keys</div>
        <div style="font-size:13px;line-height:1.5;color:#94a3b8">${
          reason ? reason + ' ' : ''
        }Pick which AI to use for distilling, Book Digest, ask and quizzes. Offline features work without a key.</div>
        <div style="display:flex;gap:6px;margin-top:12px" id="fd-prov">
          ${PROVIDERS.map(
            (p) =>
              `<button data-prov="${p}" style="flex:1;padding:9px 4px;border-radius:9px;border:1px solid ${
                p === sel ? '#2563eb' : '#334155'
              };background:${p === sel ? '#1d4ed8' : 'transparent'};color:#fff;font-weight:600;font-size:13px">${LABEL[p]}</button>`
          ).join('')}
        </div>
        ${PROVIDERS.map(keyField).join('')}
        <div id="fd-key-msg" style="font-size:12px;min-height:16px;margin-top:8px;color:#f87171"></div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button id="fd-key-save" style="flex:1;padding:10px 14px;border:0;border-radius:9px;background:#2563eb;color:#fff;font-weight:600;font-size:14px">Save</button>
          <button id="fd-key-skip" style="padding:10px 14px;border:0;border-radius:9px;background:#1e293b;color:#cbd5e1;font-weight:600;font-size:14px">Not now</button>
        </div>
        <div style="font-size:11px;color:#64748b;margin-top:10px;line-height:1.45">Keys are stored only on this phone, encrypted with the Android Keystore. The offline Kokoro voices need no key; Gemini and ChatGPT voices use those keys, and voice transcription uses Gemini. Change these any time with the key button in the bottom-left corner.</div>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  let chosen: Provider = sel;
  const clear = new Set<Provider>();
  const q = <T extends Element>(s: string) => wrap.querySelector(s) as T;

  wrap.querySelectorAll<HTMLButtonElement>('[data-prov]').forEach((b) =>
    b.addEventListener('click', () => {
      chosen = b.dataset.prov as Provider;
      wrap.querySelectorAll<HTMLButtonElement>('[data-prov]').forEach((o) => {
        const on = o.dataset.prov === chosen;
        o.style.background = on ? '#1d4ed8' : 'transparent';
        o.style.borderColor = on ? '#2563eb' : '#334155';
      });
    })
  );
  wrap.querySelectorAll<HTMLButtonElement>('[data-clear]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = b.dataset.clear as Provider;
      clear.add(p);
      q<HTMLInputElement>(`[data-key="${p}"]`).value = '';
      const s = q<HTMLElement>(`[data-saved="${p}"]`);
      s.textContent = 'will be removed';
      s.style.color = '#f87171';
    })
  );

  const close = () => {
    localStorage.setItem(LS.seen, '1');
    wrap.remove();
  };
  q<HTMLButtonElement>('#fd-key-skip').onclick = close;
  q<HTMLButtonElement>('#fd-key-save').onclick = async () => {
    const typed: Partial<Record<Provider, string>> = {};
    for (const p of PROVIDERS) typed[p] = q<HTMLInputElement>(`[data-key="${p}"]`).value.trim();
    const willHave = typed[chosen] || (getKey(chosen) && !clear.has(chosen));
    if (!willHave) {
      q<HTMLElement>('#fd-key-msg').textContent = `Add a ${LABEL[chosen]} key, or pick another provider.`;
      return;
    }
    try {
      for (const p of PROVIDERS) {
        if (typed[p]) await saveKey(p, typed[p]!);
        else if (clear.has(p)) await saveKey(p, null);
      }
    } catch (err) {
      q<HTMLElement>('#fd-key-msg').textContent = `Could not save the key: ${err instanceof Error ? err.message : err}`;
      return;
    }
    for (const p of ['anthropic', 'openai'] as Provider[]) {
      const m = q<HTMLInputElement>(`[data-model="${p}"]`).value.trim();
      if (m) localStorage.setItem(LS.model(p), m);
      else localStorage.removeItem(LS.model(p));
    }
    localStorage.setItem(LS.provider, chosen);
    close();
    location.reload(); // re-create AI clients with the new settings
  };
}

function addKeyButton() {
  const b = document.createElement('button');
  b.id = 'fd-key-button';
  b.setAttribute('aria-label', 'AI provider and API keys');
  b.textContent = '🔑';
  b.style.cssText =
    'position:fixed;left:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:2147483646;width:34px;height:34px;border-radius:50%;border:1px solid #334155;background:rgba(15,23,42,.85);font-size:15px;line-height:1;opacity:.75;padding:0';
  b.onclick = () => showKeyPrompt();
  document.body.appendChild(b);
}

// ---------- fetch routing ----------
const realFetch = window.fetch.bind(window);
const { dispatch } = await import('./shims/express');
await import('../server.ts');

function headersToObject(h?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(h || {}).forEach((v, k) => (out[k.toLowerCase()] = v));
  return out;
}

window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(rawUrl, location.href);

  // Google's API is called straight from the device; drop the server-only User-Agent override.
  if (url.hostname.endsWith('googleapis.com')) {
    if (init.headers) {
      const h = new Headers(init.headers);
      h.delete('user-agent');
      init = { ...init, headers: h };
    }
    return realFetch(input, init);
  }

  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) {
    return realFetch(input, init);
  }

  const method = (init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const req = {
    method,
    path: url.pathname,
    url: url.pathname + url.search,
    query: Object.fromEntries(url.searchParams.entries()),
    headers: headersToObject(init.headers),
    body: undefined as unknown,
    rawBody: init.body ?? null,
  };
  const res = await dispatch(req);

  let body: BodyInit | null = null;
  if (res.body instanceof Uint8Array) body = res.body as unknown as BodyInit;
  else if (typeof res.body === 'string') body = res.body;

  const ct = res.headers['content-type'] || '';
  // Read-aloud asks /api/tts for a Gemini studio voice and falls back to the on-device voice
  // when there is no Gemini key, so a missing key there is not worth interrupting the reader.
  const quietKeyErrors = url.pathname === '/api/tts';
  if (
    !quietKeyErrors &&
    ct.includes('json') &&
    typeof body === 'string' &&
    /API key is missing or invalid|GEMINI_API_KEY is not configured/i.test(body)
  ) {
    try {
      const parsed = JSON.parse(body);
      parsed.error = `Add or check your ${LABEL[currentProvider()]} API key (key button, bottom-left).`;
      body = JSON.stringify(parsed);
    } catch {
      /* keep original */
    }
    setTimeout(() => showKeyPrompt('The API key is missing or was rejected.'), 0);
  }

  const headers = { ...res.headers };
  delete headers['content-length'];
  return new Response(res.statusCode === 204 ? null : body, { status: res.statusCode, headers });
};

// ---------- start the app ----------
await import('../src/main.tsx');

addKeyButton();
if (!anyKey() && !localStorage.getItem(LS.seen)) {
  showKeyPrompt();
}
