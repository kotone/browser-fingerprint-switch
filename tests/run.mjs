import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { PROFILES, PROTECTION_LEVELS, buildStandardClientProfile } from '../src/shared/profiles.js';
import {
  exportConfigJSON,
  matchProfile,
  normalizeRules,
  normalizeSettings,
  parseImportedConfig,
  resolveMatch,
  wildcardToRegex,
} from '../src/shared/rules.js';
import { buildArtifacts } from '../src/shared/compiler.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRel = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');
const engineCode = readRel('src/inject/engine.js');

// ---------------------------------------------------------------------------
// 1. Rules, wildcards, priority, migration, import/export
// ---------------------------------------------------------------------------
const v1Settings = normalizeSettings({
  rules: [
    { domain: 'https://example.com/path', profile: 'us' },
    { domain: 'jp.example.com', profile: 'jp' },
    { domain: 'real.example.com', profile: 'default' },
  ],
});
assert.equal(v1Settings.globalEnabled, true);
assert.equal(v1Settings.defaultLevel, 'enhanced');
assert.equal(v1Settings.rules[0].enabled, true);
assert.equal(v1Settings.rules[0].level, 'inherit');
assert.equal(matchProfile('x.jp.example.com', v1Settings.rules), 'jp');
assert.equal(matchProfile('real.example.com', v1Settings.rules), 'default');
assert.equal(matchProfile('notexample.com', v1Settings.rules), 'default');

assert.throws(() => normalizeRules([{ domain: 'a.test', profile: 'us' }, { domain: 'a.test', profile: 'jp' }]));
assert.throws(() => normalizeRules([{ domain: 'a.test', profile: 'bogus' }]));
assert.throws(() => normalizeRules([{ domain: 'a.test/path', profile: 'us' }]));
assert.throws(() => wildcardToRegex('**'));
assert.throws(() => wildcardToRegex('google..com'));
assert.throws(() => wildcardToRegex('localhost'));

const mixedRules = normalizeRules([
  { type: 'wildcard', domain: '*.google.*', profile: 'us', level: 'full', note: 'Google' },
  { type: 'domain', domain: 'accounts.google.com', profile: 'default' },
  { type: 'domain', domain: 'disabled.google.com', profile: 'jp', enabled: false },
  { type: 'regex', domain: String.raw`(?:[a-z0-9-]+\.)*example\.org`, profile: 'uk', level: 'standard' },
]);

assert.equal(matchProfile('accounts.google.com', mixedRules), 'default');
assert.equal(matchProfile('disabled.google.com', mixedRules), 'us'); // skipped disabled domain rule, falls through to wildcard
assert.equal(matchProfile('mail.google.com', mixedRules), 'us');
assert.equal(matchProfile('mail.google.co.jp', mixedRules), 'default'); // single-label * protects against multi-label TLD hijack
assert.equal(matchProfile('google.com.evil.test', mixedRules), 'default');
assert.equal(matchProfile('evilgoogle.com', mixedRules), 'default');
assert.equal(resolveMatch('mail.google.com', mixedRules, 'enhanced').level, 'full');
assert.equal(resolveMatch('sub.example.org', mixedRules, 'enhanced').level, 'standard');

const exported = exportConfigJSON({ globalEnabled: true, defaultLevel: 'standard', rules: mixedRules });
const imported = parseImportedConfig(exported);
assert.equal(imported.defaultLevel, 'standard');
assert.equal(imported.rules.length, mixedRules.length);
assert.equal(imported.rules.find((r) => r.type === 'wildcard').note, 'Google');

console.log('PASS: rules normalization, v1 migration, wildcard safety, level inheritance, JSON import/export.');

// ---------------------------------------------------------------------------
// 2. Compiler (domain mode, hybrid mode, full headers, global disabled)
// ---------------------------------------------------------------------------
const domainArtifacts = buildArtifacts(v1Settings);
assert.equal(domainArtifacts.mode, 'domain');
assert.equal(domainArtifacts.scripts.length, 2);
assert.equal(domainArtifacts.network.length, 4);
assert.equal(domainArtifacts.needsWebRTCPrivacy, true);
const parentScript = domainArtifacts.scripts.find((s) => s.matches.includes('*://example.com/*'));
assert.deepEqual(parentScript.js, [
  'src/inject/profiles/us.js',
  'src/inject/levels/enhanced.js',
  'src/inject/engine.js',
]);
assert(parentScript.excludeMatches.includes('*://real.example.com/*'));
assert(parentScript.excludeMatches.includes('*://*.jp.example.com/*'));

const hybridSettings = normalizeSettings({
  globalEnabled: true,
  defaultLevel: 'enhanced',
  rules: [
    { type: 'domain', domain: 'accounts.google.com', profile: 'default' },
    { type: 'domain', domain: 'mail.google.com', profile: 'hk', level: 'full' },
    { type: 'wildcard', domain: '*.google.*', profile: 'us' },
  ],
});
const hybridArtifacts = buildArtifacts(hybridSettings, {
  engineCode,
  rawUserAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
});
assert.equal(hybridArtifacts.mode, 'regex');
assert.equal(hybridArtifacts.scripts.length, 1);
assert.equal(hybridArtifacts.network[0].action.type, 'allow');
assert.deepEqual(hybridArtifacts.network[0].condition.requestDomains, ['accounts.google.com']);
assert.equal(hybridArtifacts.network[0].condition.regexFilter, undefined);
assert.deepEqual(hybridArtifacts.network[1].condition.requestDomains, ['mail.google.com']);
assert.equal(hybridArtifacts.network[1].condition.regexFilter, undefined);
const mailHeaders = hybridArtifacts.network[1].action.requestHeaders;
assert(mailHeaders.some((h) => h.header === 'accept-language' && h.value.startsWith('zh-HK')));
assert(mailHeaders.some((h) => h.header === 'user-agent' && h.value.includes('Chrome/131.0.0.0')));
assert(mailHeaders.some((h) => h.header === 'sec-ch-ua' && h.value.includes('131')));
assert(hybridArtifacts.network[2].condition.regexFilter.includes('google'));

const disabledArtifacts = buildArtifacts({ ...hybridSettings, globalEnabled: false });
assert.equal(disabledArtifacts.mode, 'disabled');
assert.equal(disabledArtifacts.scripts.length, 0);
assert.equal(disabledArtifacts.network.length, 0);
assert.equal(disabledArtifacts.needsWebRTCPrivacy, false);

console.log('PASS: compiler domain mode, hybrid DNR optimization, full UA/CH headers, global disable.');

// ---------------------------------------------------------------------------
// 3. Injection Engine (6 regions × 3 levels, Date/Intl, escape & anti-detection)
// ---------------------------------------------------------------------------
function createBrowserContext({ host = 'app.example.com', rawUA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' } = {}) {
  const childWin = vm.createContext({
    location: { hostname: host },
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(
    'class Navigator{}; globalThis.navigator = new Navigator(); globalThis.Date = Date; globalThis.Intl = Intl; globalThis.Function = Function; globalThis.Number = Number; globalThis.BigInt = BigInt; globalThis.Array = Array; globalThis.String = String;',
    childWin
  );

  const ctx = vm.createContext({
    location: { hostname: host },
    setTimeout,
    clearTimeout,
  });

  vm.runInContext(
    `
    class Navigator {}
    Navigator.prototype.userAgent = ${JSON.stringify(rawUA)};
    Navigator.prototype.language = 'zh-CN';
    Navigator.prototype.languages = ['zh-CN', 'zh'];
    Navigator.prototype.geolocation = {
      getCurrentPosition(cb) { cb({ coords: { latitude: 0, longitude: 0, accuracy: 999 } }); },
      watchPosition() { return 0; },
      clearWatch() {},
    };
    globalThis.navigator = new Navigator();

    class Screen {}
    globalThis.Screen = Screen;
    globalThis.screen = new Screen();

    class HTMLIFrameElement {
      get contentWindow() { return globalThis.__childWin; }
      get contentDocument() { return { defaultView: globalThis.__childWin }; }
    }
    globalThis.HTMLIFrameElement = HTMLIFrameElement;

    class FakeRTC {
      constructor() { this._listeners = new Map(); this._ld = { type: 'offer', sdp: 'v=0\\r\\na=candidate:1 1 udp 2122260223 192.168.1.10 5000 typ host\\r\\na=candidate:2 1 udp 1686052607 203.0.113.5 5001 typ relay\\r\\n' }; }
      get localDescription() { return this._ld; }
      addEventListener(type, fn) { if (!this._listeners.has(type)) this._listeners.set(type, new Set()); this._listeners.get(type).add(fn); }
      removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
      emitCandidate(candidateStr) {
        const ev = { candidate: { candidate: candidateStr } };
        for (const fn of this._listeners.get('icecandidate') || []) fn.call(this, ev);
      }
    }
    globalThis.RTCPeerConnection = FakeRTC;

    class CanvasRenderingContext2D {
      getImageData() {
        const data = new Uint8ClampedArray(64);
        data.fill(120);
        return { width: 4, height: 4, data };
      }
    }
    globalThis.CanvasRenderingContext2D = CanvasRenderingContext2D;

    class WebGLRenderingContext {
      getParameter(p) { return p === 37445 ? 'OrigVendor' : p === 37446 ? 'OrigRenderer' : null; }
      readPixels(x, y, w, h, f, t, pixels) { pixels.fill(100); }
    }
    globalThis.WebGLRenderingContext = WebGLRenderingContext;

    class AudioBuffer {
      constructor() { this._buf = new Float32Array(32); }
      getChannelData() { return this._buf; }
    }
    globalThis.AudioBuffer = AudioBuffer;
    `,
    ctx
  );
  ctx.__childWin = childWin;
  return { ctx, childWin };
}

const expectedOffsets = {
  us: { winter: 300, summer: 240, lang: 'en-US', tz: 'America/New_York' },
  jp: { winter: -540, summer: -540, lang: 'ja-JP', tz: 'Asia/Tokyo' },
  sg: { winter: -480, summer: -480, lang: 'en-SG', tz: 'Asia/Singapore' },
  hk: { winter: -480, summer: -480, lang: 'zh-HK', tz: 'Asia/Hong_Kong' },
  tw: { winter: -480, summer: -480, lang: 'zh-TW', tz: 'Asia/Taipei' },
  uk: { winter: 0, summer: -60, lang: 'en-GB', tz: 'Europe/London' },
};

for (const [pid, exp] of Object.entries(expectedOffsets)) {
  const { ctx, childWin } = createBrowserContext();
  vm.runInContext(readRel(`src/inject/profiles/${pid}.js`), ctx);
  vm.runInContext(readRel('src/inject/levels/standard.js'), ctx);
  vm.runInContext(engineCode, ctx);

  const run = (code) => vm.runInContext(code, ctx);
  assert.equal(run('navigator.language'), exp.lang);
  assert.equal(run('Intl.DateTimeFormat().resolvedOptions().timeZone'), exp.tz);
  assert.equal(run('new Intl.DateTimeFormat("en", { timeZone: "UTC" }).resolvedOptions().timeZone'), 'UTC');
  assert.equal(run('new Date("2026-01-15T12:00:00Z").getTimezoneOffset()'), exp.winter, `${pid} winter`);
  assert.equal(run('new Date("2026-07-15T12:00:00Z").getTimezoneOffset()'), exp.summer, `${pid} summer`);

  // Intl full suite
  assert.equal(run('new Intl.NumberFormat().resolvedOptions().locale').split('-')[0], exp.lang.split('-')[0]);
  assert.equal(run('new Intl.PluralRules().resolvedOptions().locale').split('-')[0], exp.lang.split('-')[0]);
  assert.equal(run('new Intl.RelativeTimeFormat().resolvedOptions().locale').split('-')[0], exp.lang.split('-')[0]);
  assert.equal(run('new Intl.ListFormat().resolvedOptions().locale').split('-')[0], exp.lang.split('-')[0]);
  assert.equal(run('new Intl.DisplayNames(undefined, { type: "region" }).resolvedOptions().locale').split('-')[0], exp.lang.split('-')[0]);
  assert.equal(run('new Intl.Segmenter().resolvedOptions().locale').split('-')[0], exp.lang.split('-')[0]);

  // Date constructor, setters, toString, ISO local vs pure date
  assert.equal(run('new Date(2026, 0, 15, 14, 25, 0).getHours()'), 14);
  assert.equal(run('new Date("2026-01-15T14:25:00").getHours()'), 14);
  assert.equal(run('new Date("2026-01-15").getUTCHours()'), 0);
  assert.equal(run('(() => { const d = new Date("2026-01-15T00:00:00Z"); d.setHours(9, 15, 0, 0); return d.getHours(); })()'), 9);
  assert.equal(run('new Date(NaN).toString()'), 'Invalid Date');
  assert.equal(run('new Date(NaN).toLocaleString()'), 'Invalid Date');
  assert(run('Date()').includes('GMT'));
  assert(!run('new Date("2026-01-15T12:00:00Z").toString()').includes('Invalid'));

  // Zero residue & native toString masking
  assert.equal(run('("__fp_p" in globalThis) || ("__fp_l" in globalThis)'), false);
  assert.equal(run('Symbol.for("regional-fingerprint.apply.v1") in globalThis'), false);
  assert.equal(
    run('Function.prototype.toString.call(Date.prototype.getTimezoneOffset)'),
    'function getTimezoneOffset() { [native code] }'
  );
  assert.equal(
    run('Function.prototype.toString.call(Function.prototype.toString)'),
    'function toString() { [native code] }'
  );

  // Same-origin iframe propagation
  run('new HTMLIFrameElement().contentWindow');
  assert.equal(vm.runInContext('navigator.language', childWin), exp.lang);
  assert.equal(vm.runInContext('Intl.DateTimeFormat().resolvedOptions().timeZone', childWin), exp.tz);
}

console.log('PASS: all 6 presets in standard level, Date/Intl suites, anti-detection, iframe propagation.');

// Enhanced level: Geolocation + WebRTC filtering
{
  const { ctx } = createBrowserContext({ host: 'maps.example.com' });
  vm.runInContext(readRel('src/inject/profiles/jp.js'), ctx);
  vm.runInContext(readRel('src/inject/levels/enhanced.js'), ctx);
  vm.runInContext(engineCode, ctx);

  const pos = await new Promise((resolve) => {
    ctx.__resolveGeo = resolve;
    vm.runInContext('navigator.geolocation.getCurrentPosition(p => __resolveGeo(p));', ctx);
  });
  assert(Math.abs(pos.coords.latitude - PROFILES.jp.geo.latitude) < 0.02);
  assert(Math.abs(pos.coords.longitude - PROFILES.jp.geo.longitude) < 0.02);

  const rtcRes = vm.runInContext(
    `(() => {
      const pc = new RTCPeerConnection();
      const got = [];
      pc.onicecandidate = (e) => { if (e.candidate) got.push(e.candidate.candidate); };
      pc.emitCandidate('candidate:1 1 udp 2122260223 192.168.1.10 5000 typ host');
      pc.emitCandidate('candidate:2 1 udp 2122260223 abc.local 5000 typ host');
      pc.emitCandidate('candidate:3 1 udp 1686052607 203.0.113.5 5001 typ relay');
      return { got, sdp: pc.localDescription.sdp };
    })()`,
    ctx
  );
  assert.equal(rtcRes.got.length, 1);
  assert(rtcRes.got[0].includes('typ relay'));
  assert(!rtcRes.sdp.includes('typ host'));
  assert(rtcRes.sdp.includes('typ relay'));
}

// Full level: UA/Client Hints, hardware, deterministic Canvas/WebGL/Audio
{
  const rawUA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.6778.85 Safari/537.36';
  const expectedClient = buildStandardClientProfile(rawUA);
  const { ctx: ctxA } = createBrowserContext({ host: 'site-a.example', rawUA });
  const { ctx: ctxB } = createBrowserContext({ host: 'site-b.example', rawUA });

  for (const c of [ctxA, ctxB]) {
    vm.runInContext(readRel('src/inject/profiles/us.js'), c);
    vm.runInContext(readRel('src/inject/levels/full.js'), c);
    vm.runInContext(engineCode, c);
  }

  assert.equal(vm.runInContext('navigator.userAgent', ctxA), expectedClient.userAgent);
  assert.equal(vm.runInContext('navigator.platform', ctxA), expectedClient.platform);
  const hiEnt = await vm.runInContext('navigator.userAgentData.getHighEntropyValues(["architecture","platformVersion","fullVersionList"])', ctxA);
  assert.equal(hiEnt.architecture, expectedClient.chArch);
  assert.equal(hiEnt.platformVersion, expectedClient.chPlatformVersion);
  assert.equal(hiEnt.fullVersionList[0].version, '131.0.0.0');
  assert([4, 8, 12, 16].includes(vm.runInContext('navigator.hardwareConcurrency', ctxA)));
  assert([4, 8].includes(vm.runInContext('navigator.deviceMemory', ctxA)));
  assert.equal(vm.runInContext('screen.colorDepth', ctxA), 24);

  const c1 = vm.runInContext('Array.from(new CanvasRenderingContext2D().getImageData().data)', ctxA);
  const c2 = vm.runInContext('Array.from(new CanvasRenderingContext2D().getImageData().data)', ctxA);
  const cB = vm.runInContext('Array.from(new CanvasRenderingContext2D().getImageData().data)', ctxB);
  assert.deepEqual(c1, c2);
  assert.notDeepEqual(c1, cB);

  assert(vm.runInContext('new WebGLRenderingContext().getParameter(37446)', ctxA).includes('ANGLE'));
  const gl1 = vm.runInContext('(() => { const b = new Uint8Array(64); new WebGLRenderingContext().readPixels(0,0,4,4,0,0,b); return Array.from(b); })()', ctxA);
  const gl2 = vm.runInContext('(() => { const b = new Uint8Array(64); new WebGLRenderingContext().readPixels(0,0,4,4,0,0,b); return Array.from(b); })()', ctxA);
  assert.deepEqual(gl1, gl2);

  const audioSame = vm.runInContext('(() => { const ab = new AudioBuffer(); const a = Array.from(ab.getChannelData(0)); const b = Array.from(ab.getChannelData(0)); return JSON.stringify(a) === JSON.stringify(b) && a.some(x => x !== 0); })()', ctxA);
  assert.equal(audioSame, true);
}

// Hybrid mode closure execution test
{
  const { ctx } = createBrowserContext({ host: 'www.google.com' });
  const compiled = buildArtifacts(hybridSettings, { engineCode });
  vm.runInContext(compiled.scripts[0].js[0].code, ctx);
  assert.equal(vm.runInContext('navigator.language', ctx), 'en-US');
  assert.equal(vm.runInContext('Intl.DateTimeFormat().resolvedOptions().timeZone', ctx), 'America/New_York');
  assert.equal(vm.runInContext('("__fp_p" in globalThis) || ("__fpEntry" in globalThis)', ctx), false);
}

console.log('PASS: enhanced Geolocation & WebRTC filtering, full UA/CH/Canvas/WebGL/Audio stability, hybrid closure.');

// ---------------------------------------------------------------------------
// 4. Service Worker integration tests with Mock Chrome APIs
// ---------------------------------------------------------------------------
let messageHandler;
let state = { rules: [] };
let scripts = [];
let userScripts = [];
let network = [];
let badgeText = '';
let badgeColor = '';
let webRtcPolicy = null;
let userEnabled = true;
let failNetwork = false;
const activeTab = { id: 1, url: 'https://mail.google.com/inbox', active: true };

const clone = (v) => structuredClone(v);

globalThis.chrome = {
  runtime: {
    id: 'test-ext',
    getURL: (p) => p,
    onInstalled: { addListener() {} },
    onStartup: { addListener() {} },
    onMessage: {
      addListener(fn) {
        messageHandler = fn;
      },
    },
  },
  storage: {
    local: {
      async get(keys) {
        const res = {};
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          if (k in state) res[k] = clone(state[k]);
        }
        return res;
      },
      async set(v) {
        Object.assign(state, clone(v));
      },
      async remove(key) {
        delete state[key];
      },
    },
  },
  action: {
    async setBadgeText({ text }) {
      badgeText = text;
    },
    async setBadgeBackgroundColor({ color }) {
      badgeColor = color;
    },
  },
  tabs: {
    async query() {
      return [clone(activeTab)];
    },
    async get() {
      return clone(activeTab);
    },
    onActivated: { addListener() {} },
    onUpdated: { addListener() {} },
  },
  scripting: {
    async getRegisteredContentScripts() {
      return clone(scripts);
    },
    async unregisterContentScripts() {
      scripts = [];
    },
    async registerContentScripts(v) {
      scripts = clone(v);
    },
  },
  userScripts: {
    async getScripts() {
      if (!userEnabled) throw Error('not enabled');
      return clone(userScripts);
    },
    async unregister() {
      userScripts = [];
    },
    async register(v) {
      userScripts = clone(v);
    },
  },
  declarativeNetRequest: {
    async isRegexSupported({ regex }) {
      return { isSupported: !regex.includes('(?='), reason: 'syntaxError' };
    },
    async getDynamicRules() {
      return clone(network);
    },
    async updateDynamicRules({ addRules }) {
      if (failNetwork) {
        failNetwork = false;
        throw Error('simulated DNR failure');
      }
      network = clone(addRules);
    },
  },
  privacy: {
    network: {
      webRTCIPHandlingPolicy: {
        async set({ value }) {
          webRtcPolicy = value;
        },
        async clear() {
          webRtcPolicy = null;
        },
      },
    },
  },
};

globalThis.fetch = async (p) => ({ text: async () => readRel(p) });

await import('../src/background/service-worker.js');

const send = (msg) =>
  new Promise((resolve) => messageHandler(msg, { id: 'test-ext' }, resolve));

const initState = await send({ type: 'getState' });
assert.equal(initState.ok, true);
assert.equal(initState.settings.defaultLevel, 'enhanced');

// Save domain rule -> badge becomes US, WebRTC policy enabled
assert.equal(
  (await send({ type: 'saveSettings', settings: { globalEnabled: true, defaultLevel: 'enhanced', rules: [{ domain: 'google.com', profile: 'us' }] } })).ok,
  true
);
assert.equal(badgeText, 'US');
assert.equal(webRtcPolicy, 'disable_non_proxied_udp');

// quickSetSite on child host to default keeps exclusion rule because parent google.com exists
const qDefaultChild = await send({ type: 'quickSetSite', host: 'mail.google.com', profile: 'default' });
assert.equal(qDefaultChild.ok, true);
assert.equal(qDefaultChild.match.profile, 'default');
assert.equal(qDefaultChild.settings.rules.length, 2);
assert.equal(badgeText, '');

// quickSetSite on unmatched host to default removes redundant rule
const qUnmatched = await send({ type: 'quickSetSite', host: 'unrelated.test', profile: 'hk', level: 'standard' });
assert.equal(qUnmatched.ok, true);
assert.equal(qUnmatched.settings.rules.length, 3);
const qCleared = await send({ type: 'quickSetSite', host: 'unrelated.test', profile: 'default' });
assert.equal(qCleared.ok, true);
assert.equal(qCleared.settings.rules.length, 2);

// Global pause clears scripts/DNR/WebRTC and sets OFF badge
assert.equal((await send({ type: 'setGlobalEnabled', enabled: false })).ok, true);
assert.equal(scripts.length, 0);
assert.equal(network.length, 0);
assert.equal(webRtcPolicy, null);
assert.equal(badgeText, 'OFF');

// Re-enable and test failure rollback
assert.equal((await send({ type: 'setGlobalEnabled', enabled: true })).ok, true);
const snapshotState = clone(state);
const snapshotScripts = clone(scripts);
const snapshotNetwork = clone(network);

userEnabled = false;
assert.equal(
  (await send({ type: 'saveSettings', settings: { globalEnabled: true, defaultLevel: 'enhanced', rules: [{ type: 'wildcard', domain: '*.hk.test', profile: 'hk' }] } })).ok,
  false
);
assert.deepEqual(scripts, snapshotScripts);

userEnabled = true;
failNetwork = true;
assert.equal(
  (await send({ type: 'saveSettings', settings: { globalEnabled: true, defaultLevel: 'enhanced', rules: [{ domain: 'tw.test', profile: 'tw' }] } })).ok,
  false
);
assert.deepEqual(state, snapshotState);
assert.deepEqual(network, snapshotNetwork);

// Standard-only rules clear WebRTC privacy policy
assert.equal(
  (await send({ type: 'saveSettings', settings: { globalEnabled: true, defaultLevel: 'standard', rules: [{ domain: 'uk.test', profile: 'uk' }] } })).ok,
  true
);
assert.equal(webRtcPolicy, null);

console.log('PASS: background service worker save, quickSetSite, global toggle, WebRTC policy sync, badge, rollback.');

// ---------------------------------------------------------------------------
// 5. Manifest, wording compliance & static asset integrity
// ---------------------------------------------------------------------------
assert(PROFILES.hk.name.includes('中国香港'));
assert.equal(PROFILES.hk.shortName, '中国香港');
assert(PROFILES.tw.name.includes('中国台湾'));
assert.equal(PROFILES.tw.shortName, '中国台湾');

const manifest = JSON.parse(readRel('manifest.json'));
assert.equal(manifest.version, '2.0.0');
for (const relPath of [
  manifest.background.service_worker,
  manifest.action.default_popup,
  manifest.options_page,
  'src/inject/engine.js',
  'src/ui/verify.html',
  'src/ui/verify.js',
  'src/ui/theme.css',
  ...Object.keys(PROFILES)
    .filter((id) => id !== 'default')
    .map((id) => `src/inject/profiles/${id}.js`),
  ...Object.keys(PROTECTION_LEVELS).map((id) => `src/inject/levels/${id}.js`),
]) {
  assert(fs.existsSync(path.join(rootDir, relPath)), `Missing asset: ${relPath}`);
}

console.log('PASS: manifest v2.0 & all asset paths verified.');
