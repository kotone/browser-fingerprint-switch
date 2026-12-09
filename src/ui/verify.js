function setBadge(el, text, cls) {
  el.textContent = text;
  el.className = `badge ${cls}`;
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function runIntlCheck() {
  const ctors = [
    'DateTimeFormat',
    'NumberFormat',
    'Collator',
    'PluralRules',
    'RelativeTimeFormat',
    'ListFormat',
    'DisplayNames',
    'Segmenter',
  ];
  const resolved = {};
  for (const name of ctors) {
    try {
      const Ctor = Intl[name];
      if (!Ctor) continue;
      const inst = name === 'DisplayNames' ? new Ctor(undefined, { type: 'region' }) : new Ctor();
      resolved[name] = inst.resolvedOptions();
    } catch (e) {
      resolved[name] = { error: e.message };
    }
  }

  const dtf = resolved.DateTimeFormat || {};
  const nf = resolved.NumberFormat || {};
  const sameLocale = dtf.locale && nf.locale && dtf.locale.split('-')[0] === navigator.language.split('-')[0];
  setBadge(
    document.querySelector('#badgeIntl'),
    sameLocale ? '一致' : '需核对',
    sameLocale ? 'badge-ok' : 'badge-warn'
  );
  document.querySelector('#outIntl').textContent = JSON.stringify(
    {
      language: navigator.language,
      languages: navigator.languages,
      dateTimeZone: dtf.timeZone,
      locales: Object.fromEntries(Object.entries(resolved).map(([k, v]) => [k, v.locale || v.error])),
    },
    null,
    2
  );
}

function runDateCheck() {
  const now = new Date();
  const winter = new Date('2026-01-15T12:00:00Z');
  const summer = new Date('2026-07-15T12:00:00Z');
  const constructed = new Date(2026, 0, 15, 12, 30, 0);
  const isoLocal = new Date('2026-01-15T12:30:00');
  const setterDate = new Date('2026-01-15T00:00:00Z');
  setterDate.setHours(9, 15, 0, 0);

  const matchConstruct = constructed.getHours() === 12 && isoLocal.getHours() === 12 && setterDate.getHours() === 9;
  setBadge(
    document.querySelector('#badgeDate'),
    matchConstruct ? '自洽' : '存在偏差',
    matchConstruct ? 'badge-ok' : 'badge-err'
  );
  document.querySelector('#outDate').textContent = JSON.stringify(
    {
      'Date()': Date(),
      toString: now.toString(),
      toDateString: now.toDateString(),
      toTimeString: now.toTimeString(),
      winterOffset: winter.getTimezoneOffset(),
      summerOffset: summer.getTimezoneOffset(),
      constructedHours: constructed.getHours(),
      isoLocalHours: isoLocal.getHours(),
      setterHours: setterDate.getHours(),
    },
    null,
    2
  );
}

async function runEscapeCheck() {
  const out = {};

  // about:blank iframe
  try {
    const f = document.createElement('iframe');
    f.style.display = 'none';
    document.body.append(f);
    out.aboutBlank = {
      language: f.contentWindow.navigator.language,
      timeZone: f.contentWindow.Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    f.remove();
  } catch (e) {
    out.aboutBlank = { error: e.message };
  }

  // srcdoc iframe
  try {
    const f2 = document.createElement('iframe');
    f2.style.display = 'none';
    f2.srcdoc = '<!doctype html><script>window.__probe = { language: navigator.language, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };</script>';
    document.body.append(f2);
    await new Promise((r) => setTimeout(r, 40));
    out.srcdoc = f2.contentWindow.__probe || {
      language: f2.contentWindow.navigator.language,
      timeZone: f2.contentWindow.Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    f2.remove();
  } catch (e) {
    out.srcdoc = { error: e.message };
  }

  // Blob Worker
  try {
    const workerCode = `self.postMessage({ language: navigator.language, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });`;
    const url = URL.createObjectURL(new Blob([workerCode], { type: 'application/javascript' }));
    const workerRes = await new Promise((resolve) => {
      const w = new Worker(url);
      w.onmessage = (ev) => {
        w.terminate();
        resolve(ev.data);
      };
      w.onerror = (err) => resolve({ error: err.message });
      setTimeout(() => resolve({ timeout: true }), 1000);
    });
    URL.revokeObjectURL(url);
    out.blobWorker = workerRes;
  } catch (e) {
    out.blobWorker = { error: e.message };
  }

  // Native toString & global residue
  const fnStr = Function.prototype.toString.call(Date.prototype.getTimezoneOffset);
  out.nativeToString = fnStr;
  out.zeroGlobalResidue =
    !('__fp_p' in globalThis) &&
    !('__fp_l' in globalThis) &&
    !(Symbol.for('regional-fingerprint.apply.v1') in globalThis);

  const mainTZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ok =
    out.aboutBlank?.language === navigator.language &&
    out.aboutBlank?.timeZone === mainTZ &&
    out.blobWorker?.language === navigator.language &&
    out.blobWorker?.timeZone === mainTZ &&
    fnStr.includes('[native code]') &&
    out.zeroGlobalResidue;

  setBadge(document.querySelector('#badgeEscape'), ok ? '防逃逸通过' : '部分未对齐', ok ? 'badge-ok' : 'badge-warn');
  document.querySelector('#outEscape').textContent = JSON.stringify(out, null, 2);
}

function sampleCanvasHash() {
  const c = document.createElement('canvas');
  c.width = 220;
  c.height = 50;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 220, 50);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '18px sans-serif';
  ctx.fillText('Fingerprint v2.0 Test', 12, 32);
  return hashString(c.toDataURL());
}

function sampleWebGL() {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return { unavailable: true };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
  };
}

async function runFullCheck() {
  const uaData = navigator.userAgentData
    ? await navigator.userAgentData.getHighEntropyValues([
        'architecture',
        'bitness',
        'platformVersion',
        'fullVersionList',
      ])
    : null;
  const canvas1 = sampleCanvasHash();
  const canvas2 = sampleCanvasHash();
  const webgl = sampleWebGL();

  const stable = canvas1 === canvas2;
  setBadge(document.querySelector('#badgeFull'), stable ? '确定性稳定' : '异常抖动', stable ? 'badge-ok' : 'badge-err');
  document.querySelector('#outFull').textContent = JSON.stringify(
    {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: navigator.deviceMemory,
      screen: {
        width: screen.width,
        height: screen.height,
        availWidth: screen.availWidth,
        availHeight: screen.availHeight,
        colorDepth: screen.colorDepth,
      },
      userAgentData: uaData,
      canvasHashPass1: canvas1,
      canvasHashPass2: canvas2,
      canvasStable: stable,
      webgl,
    },
    null,
    2
  );
}

async function runAll() {
  runIntlCheck();
  runDateCheck();
  await runEscapeCheck();
  await runFullCheck();
}

document.querySelector('#geoBtn').addEventListener('click', () => {
  const outEl = document.querySelector('#outEnhanced');
  const badge = document.querySelector('#badgeEnhanced');
  if (!navigator.geolocation) {
    outEl.textContent = 'Geolocation API 不可用';
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      setBadge(badge, '已获取定位', 'badge-ok');
      outEl.textContent = JSON.stringify(
        {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        },
        null,
        2
      );
    },
    (err) => {
      setBadge(badge, '定位拒绝/失败', 'badge-warn');
      outEl.textContent = `Geolocation error (${err.code}): ${err.message}`;
    }
  );
});

document.querySelector('#rtcBtn').addEventListener('click', async () => {
  const outEl = document.querySelector('#outEnhanced');
  const badge = document.querySelector('#badgeEnhanced');
  if (typeof RTCPeerConnection !== 'function') {
    outEl.textContent = 'RTCPeerConnection 不可用';
    return;
  }
  const candidates = [];
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  pc.createDataChannel('probe');
  pc.onicecandidate = (ev) => {
    if (ev.candidate) candidates.push(ev.candidate.candidate);
  };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await new Promise((r) => setTimeout(r, 900));
  const sdpCandidates = (pc.localDescription?.sdp || '')
    .split(/\r?\n/)
    .filter((l) => l.startsWith('a=candidate:'));
  pc.close();

  const hasHostLeak = [...candidates, ...sdpCandidates].some((c) => /\btyp\s+host\b/i.test(c));
  setBadge(badge, hasHostLeak ? '检测到 host 候选' : '已过滤 host 候选', hasHostLeak ? 'badge-warn' : 'badge-ok');
  outEl.textContent = JSON.stringify({ eventCandidates: candidates, sdpCandidates, hasHostLeak }, null, 2);
});

document.querySelector('#rerunBtn').addEventListener('click', runAll);

runAll();
