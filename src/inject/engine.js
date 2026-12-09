(() => {
  const PROFILES = {
    us: {
      id: 'us',
      languages: ['en-US', 'en'],
      timeZone: 'America/New_York',
      geo: { latitude: 40.7128, longitude: -74.006, accuracy: 35 },
    },
    jp: {
      id: 'jp',
      languages: ['ja-JP', 'ja'],
      timeZone: 'Asia/Tokyo',
      geo: { latitude: 35.6762, longitude: 139.6503, accuracy: 30 },
    },
    sg: {
      id: 'sg',
      languages: ['en-SG', 'en'],
      timeZone: 'Asia/Singapore',
      geo: { latitude: 1.3521, longitude: 103.8198, accuracy: 30 },
    },
    hk: {
      id: 'hk',
      languages: ['zh-HK', 'zh-TW', 'zh', 'en'],
      timeZone: 'Asia/Hong_Kong',
      geo: { latitude: 22.3193, longitude: 114.1694, accuracy: 35 },
    },
    tw: {
      id: 'tw',
      languages: ['zh-TW', 'zh', 'en-US', 'en'],
      timeZone: 'Asia/Taipei',
      geo: { latitude: 25.033, longitude: 121.5654, accuracy: 35 },
    },
    uk: {
      id: 'uk',
      languages: ['en-GB', 'en'],
      timeZone: 'Europe/London',
      geo: { latitude: 51.5074, longitude: -0.1278, accuracy: 35 },
    },
  };

  const patchedWindows = new WeakSet();
  const maskedFnMap = new WeakMap();
  const tweakedAudioArrays = new WeakSet();

  function maskFn(fn, name, length) {
    if (typeof fn !== 'function') return fn;
    try {
      Object.defineProperty(fn, 'name', { value: name, configurable: true });
    } catch {}
    if (typeof length === 'number') {
      try {
        Object.defineProperty(fn, 'length', { value: length, configurable: true });
      } catch {}
    }
    const baseName = name.startsWith('get ') ? name.slice(4) : name;
    maskedFnMap.set(fn, `function ${baseName}() { [native code] }`);
    return fn;
  }

  function defineGetter(target, prop, getter) {
    if (!target) return;
    maskFn(getter, `get ${prop}`, 0);
    try {
      Object.defineProperty(target, prop, {
        configurable: true,
        enumerable: true,
        get: getter,
      });
    } catch {}
  }

  function defineMethod(target, prop, fn, length) {
    if (!target) return;
    maskFn(fn, prop, length);
    try {
      Object.defineProperty(target, prop, {
        configurable: true,
        writable: true,
        enumerable: false,
        value: fn,
      });
    } catch {}
  }

  function fnv1a32(str) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildClientProfile(rawUA) {
    const ua = String(rawUA || '');
    const match = ua.match(/Chrome\/(\d+)\./);
    const major = match ? match[1] : '130';

    let os = 'windows';
    if (/Macintosh|Mac OS X/i.test(ua)) os = 'mac';
    else if (/Linux/i.test(ua)) os = 'linux';

    let platform = 'Win32';
    let uaPlatform = 'Windows NT 10.0; Win64; x64';
    let chPlatform = 'Windows';
    let chPlatformVersion = '15.0.0';
    let chArch = 'x86';
    let webglVendor = 'Google Inc. (Intel)';
    let webglRenderer = 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)';

    if (os === 'mac') {
      platform = 'MacIntel';
      uaPlatform = 'Macintosh; Intel Mac OS X 10_15_7';
      chPlatform = 'macOS';
      chPlatformVersion = '14.5.0';
      chArch = /arm64|Apple/i.test(ua) ? 'arm' : 'x86';
      webglVendor = 'Google Inc. (Apple)';
      webglRenderer =
        chArch === 'arm'
          ? 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'
          : 'ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics, OpenGL 4.1)';
    } else if (os === 'linux') {
      platform = 'Linux x86_64';
      uaPlatform = 'X11; Linux x86_64';
      chPlatform = 'Linux';
      chPlatformVersion = '6.5.0';
      chArch = /aarch64|arm/i.test(ua) ? 'arm' : 'x86';
      webglVendor = 'Google Inc. (Mesa)';
      webglRenderer = 'ANGLE (Mesa, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)';
    }

    const userAgent = `Mozilla/5.0 (${uaPlatform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    const appVersion = `5.0 (${uaPlatform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    const brands = Object.freeze([
      Object.freeze({ brand: 'Chromium', version: major }),
      Object.freeze({ brand: 'Google Chrome', version: major }),
      Object.freeze({ brand: 'Not-A.Brand', version: '99' }),
    ]);
    const fullVersionList = Object.freeze([
      Object.freeze({ brand: 'Chromium', version: `${major}.0.0.0` }),
      Object.freeze({ brand: 'Google Chrome', version: `${major}.0.0.0` }),
      Object.freeze({ brand: 'Not-A.Brand', version: '99.0.0.0' }),
    ]);

    return {
      userAgent,
      appVersion,
      platform,
      chPlatform,
      chPlatformVersion,
      chArch,
      chBitness: '64',
      uaFullVersion: `${major}.0.0.0`,
      brands,
      fullVersionList,
      webglVendor,
      webglRenderer,
    };
  }

  function buildWorkerBootstrap(profile) {
    const langsJson = JSON.stringify(profile.languages);
    const tzJson = JSON.stringify(profile.timeZone);
    return `(() => {
      try {
        const langs = Object.freeze(${langsJson});
        const tz = ${tzJson};
        if (typeof Navigator !== 'undefined' && Navigator.prototype) {
          Object.defineProperty(Navigator.prototype, 'language', { configurable: true, get: () => langs[0] });
          Object.defineProperty(Navigator.prototype, 'languages', { configurable: true, get: () => langs });
        }
        const NativeDTF = Intl.DateTimeFormat;
        Intl.DateTimeFormat = new Proxy(NativeDTF, {
          apply(t, th, a) {
            const o = a[1] == null ? {} : { ...a[1] };
            if (o.timeZone === undefined) o.timeZone = tz;
            return Reflect.apply(t, th, [a[0] === undefined ? langs : a[0], o]);
          },
          construct(t, a, nt) {
            const o = a[1] == null ? {} : { ...a[1] };
            if (o.timeZone === undefined) o.timeZone = tz;
            return Reflect.construct(t, [a[0] === undefined ? langs : a[0], o], nt);
          },
        });
        for (const k of ['NumberFormat','Collator','PluralRules','RelativeTimeFormat','ListFormat','DisplayNames','Segmenter']) {
          const N = Intl[k];
          if (typeof N === 'function') {
            Intl[k] = new Proxy(N, {
              apply(t, th, a) { return Reflect.apply(t, th, [a[0] === undefined ? langs : a[0], ...a.slice(1)]); },
              construct(t, a, nt) { return Reflect.construct(t, [a[0] === undefined ? langs : a[0], ...a.slice(1)], nt); },
            });
          }
        }
        const nt = Date.prototype.getTime;
        const pf = new NativeDTF('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
        const off = (d) => {
          const ms = nt.call(d);
          if (!Number.isFinite(ms)) return NaN;
          const p = Object.fromEntries(pf.formatToParts(d).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
          return (Math.floor(ms / 1000) * 1000 - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)) / 60000;
        };
        Date.prototype.getTimezoneOffset = function () { return off(this); };
      } catch {}
    })();`;
  }

  function applyToWindow(win, profile, level) {
    if (!win || patchedWindows.has(win)) return;
    patchedWindows.add(win);

    const host = (win.location && win.location.hostname) || 'local';
    const seed = fnv1a32(`${host}:${profile.id}`);
    const rand = mulberry32(seed);
    const langs = Object.freeze([...profile.languages]);

    // 1. Function.prototype.toString masking
    const nativeToString = win.Function.prototype.toString;
    const toStringWrapper = function toString() {
      if (maskedFnMap.has(this)) return maskedFnMap.get(this);
      return nativeToString.call(this);
    };
    maskFn(toStringWrapper, 'toString', 0);
    try {
      Object.defineProperty(win.Function.prototype, 'toString', {
        configurable: true,
        writable: true,
        enumerable: false,
        value: toStringWrapper,
      });
    } catch {}

    // 2. Standard Level: Navigator language, Intl suite, Date suite, iframe & Worker
    const navProto = win.Navigator ? win.Navigator.prototype : Object.getPrototypeOf(win.navigator || {});
    if (navProto) {
      defineGetter(navProto, 'language', () => langs[0]);
      defineGetter(navProto, 'languages', () => langs);
    }

    const NativeIntl = win.Intl;
    const NativeDTF = NativeIntl.DateTimeFormat;
    const withDefaultTimeZone = (options) => {
      const o = options == null ? {} : { ...options };
      if (o.timeZone === undefined) o.timeZone = profile.timeZone;
      return o;
    };

    const DTFProxy = new Proxy(NativeDTF, {
      apply(target, thisArg, args) {
        return Reflect.apply(target, thisArg, [
          args[0] === undefined ? langs : args[0],
          withDefaultTimeZone(args[1]),
        ]);
      },
      construct(target, args, newTarget) {
        return Reflect.construct(
          target,
          [args[0] === undefined ? langs : args[0], withDefaultTimeZone(args[1])],
          newTarget
        );
      },
    });
    maskFn(DTFProxy, 'DateTimeFormat', 0);
    NativeIntl.DateTimeFormat = DTFProxy;

    for (const ctorName of [
      'NumberFormat',
      'Collator',
      'PluralRules',
      'RelativeTimeFormat',
      'ListFormat',
      'DisplayNames',
      'Segmenter',
    ]) {
      const NativeCtor = NativeIntl[ctorName];
      if (typeof NativeCtor !== 'function') continue;
      const CtorProxy = new Proxy(NativeCtor, {
        apply(target, thisArg, args) {
          const nextArgs = args[0] === undefined ? [langs, ...args.slice(1)] : args;
          return Reflect.apply(target, thisArg, nextArgs);
        },
        construct(target, args, newTarget) {
          const nextArgs = args[0] === undefined ? [langs, ...args.slice(1)] : args;
          return Reflect.construct(target, nextArgs, newTarget);
        },
      });
      maskFn(CtorProxy, ctorName, 0);
      NativeIntl[ctorName] = CtorProxy;
    }

    // Prototype locale methods
    if (win.Number && win.Number.prototype.toLocaleString) {
      const nativeNumTLS = win.Number.prototype.toLocaleString;
      defineMethod(
        win.Number.prototype,
        'toLocaleString',
        function toLocaleString(locales, options) {
          return nativeNumTLS.call(this, locales === undefined ? langs : locales, options);
        },
        0
      );
    }
    if (win.BigInt && win.BigInt.prototype.toLocaleString) {
      const nativeBigTLS = win.BigInt.prototype.toLocaleString;
      defineMethod(
        win.BigInt.prototype,
        'toLocaleString',
        function toLocaleString(locales, options) {
          return nativeBigTLS.call(this, locales === undefined ? langs : locales, options);
        },
        0
      );
    }
    if (win.Array && win.Array.prototype.toLocaleString) {
      const nativeArrTLS = win.Array.prototype.toLocaleString;
      defineMethod(
        win.Array.prototype,
        'toLocaleString',
        function toLocaleString(locales, options) {
          return nativeArrTLS.call(this, locales === undefined ? langs : locales, options);
        },
        0
      );
    }
    if (win.String && win.String.prototype.localeCompare) {
      const nativeLocaleCompare = win.String.prototype.localeCompare;
      defineMethod(
        win.String.prototype,
        'localeCompare',
        function localeCompare(that, locales, options) {
          return nativeLocaleCompare.call(this, that, locales === undefined ? langs : locales, options);
        },
        1
      );
    }

    // Date suite
    const NativeDate = win.Date;
    const nativeGetTime = NativeDate.prototype.getTime;
    const nativeSetTime = NativeDate.prototype.setTime;
    const nativeParse = NativeDate.parse;
    const nativeGetTimezoneOffset = NativeDate.prototype.getTimezoneOffset;
    const nativeUTC = {};
    for (const part of [
      'FullYear',
      'Month',
      'Date',
      'Day',
      'Hours',
      'Minutes',
      'Seconds',
      'Milliseconds',
    ]) {
      nativeUTC[part] = NativeDate.prototype[`getUTC${part}`];
    }

    const partsFormatter = new NativeDTF('en-US', {
      timeZone: profile.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });

    const tzNameFormatter = new NativeDTF('en-US', {
      timeZone: profile.timeZone,
      timeZoneName: 'long',
    });

    const offsetCache = new Map();
    const getOffsetMinutes = (ms) => {
      if (!Number.isFinite(ms)) return NaN;
      const bucket = Math.floor(ms / 60000);
      if (offsetCache.has(bucket)) return offsetCache.get(bucket);

      const d = new NativeDate(ms);
      const parts = partsFormatter.formatToParts(d);
      const map = {};
      for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = Number(p.value);
      }
      const off =
        (Math.floor(ms / 1000) * 1000 -
          NativeDate.UTC(map.year, map.month - 1, map.day, map.hour, map.minute, map.second)) /
        60000;

      if (offsetCache.size >= 256) offsetCache.clear();
      offsetCache.set(bucket, off);
      return off;
    };

    const wallClockToUtc = (y, m, d, hh, mm, ss, ms, noTwoDigitYear = false) => {
      const yn = Number(y);
      const yr = !noTwoDigitYear && Number.isFinite(yn) && Math.trunc(yn) >= 0 && Math.trunc(yn) <= 99
        ? 1900 + Math.trunc(yn)
        : yn;
      const utcGuess = NativeDate.UTC(yr, m, d, hh, mm, ss, ms);
      if (!Number.isFinite(utcGuess)) return NaN;
      const t1 = utcGuess + getOffsetMinutes(utcGuess) * 60000;
      return utcGuess + getOffsetMinutes(t1) * 60000;
    };

    const parseDateString = (input) => {
      const str = String(input).trim();
      if (!str) return NaN;

      // ISO datetime without explicit timezone offset: treat as target local wall-clock
      const isoLocal = str.match(
        /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/
      );
      if (isoLocal) {
        const y = Number(isoLocal[1]);
        const m = Number(isoLocal[2]) - 1;
        const d = Number(isoLocal[3]);
        const hh = Number(isoLocal[4]);
        const mm = Number(isoLocal[5]);
        const ss = isoLocal[6] ? Number(isoLocal[6]) : 0;
        const ms = isoLocal[7] ? Number(isoLocal[7].padEnd(3, '0')) : 0;
        return wallClockToUtc(y, m, d, hh, mm, ss, ms, true);
      }

      // Pure date YYYY-MM-DD / YYYY-MM / YYYY is UTC per ES spec
      if (/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(str)) {
        return nativeParse(str);
      }

      // Explicit timezone suffix (Z, GMT, UTC, +HH:MM, -HHMM, etc.)
      if (/(?:Z|GMT|UTC|[+-]\d{2}:?\d{2})$/i.test(str) || /\([^)]+\)$/.test(str)) {
        return nativeParse(str);
      }

      const t = nativeParse(str);
      if (!Number.isFinite(t)) return NaN;
      const hostOff = nativeGetTimezoneOffset.call(new NativeDate(t));
      const t1 = t + (getOffsetMinutes(t) - hostOff) * 60000;
      return t + (getOffsetMinutes(t1) - hostOff) * 60000;
    };

    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pad2 = (n) => String(n).padStart(2, '0');
    const formatYear = (y) => (y < 0 ? `-${String(-y).padStart(4, '0')}` : String(y).padStart(4, '0'));

    const formatParts = (date) => {
      const ms = nativeGetTime.call(date);
      if (!Number.isFinite(ms)) return null;
      const off = getOffsetMinutes(ms);
      const shifted = new NativeDate(ms - off * 60000);
      const dateStr = `${DAYS[nativeUTC.Day.call(shifted)]} ${MONTHS[nativeUTC.Month.call(shifted)]} ${pad2(
        nativeUTC.Date.call(shifted)
      )} ${formatYear(nativeUTC.FullYear.call(shifted))}`;
      const sign = off <= 0 ? '+' : '-';
      const absMin = Math.abs(off);
      const gmt = `GMT${sign}${pad2(Math.floor(absMin / 60))}${pad2(absMin % 60)}`;
      const tzPart = tzNameFormatter.formatToParts(new NativeDate(ms)).find((p) => p.type === 'timeZoneName');
      const tzName = tzPart ? tzPart.value : profile.timeZone;
      const timeStr = `${pad2(nativeUTC.Hours.call(shifted))}:${pad2(nativeUTC.Minutes.call(shifted))}:${pad2(
        nativeUTC.Seconds.call(shifted)
      )} ${gmt} (${tzName})`;
      return { dateStr, timeStr };
    };

    defineMethod(
      NativeDate.prototype,
      'getTimezoneOffset',
      function getTimezoneOffset() {
        return getOffsetMinutes(nativeGetTime.call(this));
      },
      0
    );

    for (const part of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds']) {
      defineMethod(
        NativeDate.prototype,
        `get${part}`,
        function () {
          const ms = nativeGetTime.call(this);
          if (!Number.isFinite(ms)) return NaN;
          return nativeUTC[part].call(new NativeDate(ms - getOffsetMinutes(ms) * 60000));
        },
        0
      );
    }

    defineMethod(
      NativeDate.prototype,
      'getMilliseconds',
      function getMilliseconds() {
        return nativeUTC.Milliseconds.call(this);
      },
      0
    );

    const readWall = (date, allowNaNZero = false) => {
      let ms = nativeGetTime.call(date);
      if (!Number.isFinite(ms)) {
        if (!allowNaNZero) return null;
        ms = 0;
      }
      const shifted = new NativeDate(ms - getOffsetMinutes(ms) * 60000);
      return [
        nativeUTC.FullYear.call(shifted),
        nativeUTC.Month.call(shifted),
        nativeUTC.Date.call(shifted),
        nativeUTC.Hours.call(shifted),
        nativeUTC.Minutes.call(shifted),
        nativeUTC.Seconds.call(shifted),
        nativeUTC.Milliseconds.call(shifted),
      ];
    };

    const writeWall = (date, parts, noTwoDigitYear = true) => {
      const nextMs = wallClockToUtc(
        parts[0],
        parts[1],
        parts[2],
        parts[3],
        parts[4],
        parts[5],
        parts[6],
        noTwoDigitYear
      );
      nativeSetTime.call(date, nextMs);
      return nextMs;
    };

    defineMethod(
      NativeDate.prototype,
      'setFullYear',
      function setFullYear(y, m, d) {
        const w = readWall(this, true);
        w[0] = Number(y);
        if (arguments.length >= 2) w[1] = Number(m);
        if (arguments.length >= 3) w[2] = Number(d);
        return writeWall(this, w, true);
      },
      3
    );

    defineMethod(
      NativeDate.prototype,
      'setYear',
      function setYear(y) {
        const w = readWall(this, true);
        const yn = Number(y);
        if (!Number.isFinite(yn)) {
          nativeSetTime.call(this, NaN);
          return NaN;
        }
        const yt = Math.trunc(yn);
        w[0] = yt >= 0 && yt <= 99 ? 1900 + yt : yt;
        return writeWall(this, w, true);
      },
      1
    );

    defineMethod(
      NativeDate.prototype,
      'setMonth',
      function setMonth(m, d) {
        const w = readWall(this);
        if (!w) return NaN;
        w[1] = Number(m);
        if (arguments.length >= 2) w[2] = Number(d);
        return writeWall(this, w, true);
      },
      2
    );

    defineMethod(
      NativeDate.prototype,
      'setDate',
      function setDate(d) {
        const w = readWall(this);
        if (!w) return NaN;
        w[2] = Number(d);
        return writeWall(this, w, true);
      },
      1
    );

    defineMethod(
      NativeDate.prototype,
      'setHours',
      function setHours(hh, mm, ss, ms) {
        const w = readWall(this);
        if (!w) return NaN;
        w[3] = Number(hh);
        if (arguments.length >= 2) w[4] = Number(mm);
        if (arguments.length >= 3) w[5] = Number(ss);
        if (arguments.length >= 4) w[6] = Number(ms);
        return writeWall(this, w, true);
      },
      4
    );

    defineMethod(
      NativeDate.prototype,
      'setMinutes',
      function setMinutes(mm, ss, ms) {
        const w = readWall(this);
        if (!w) return NaN;
        w[4] = Number(mm);
        if (arguments.length >= 2) w[5] = Number(ss);
        if (arguments.length >= 3) w[6] = Number(ms);
        return writeWall(this, w, true);
      },
      3
    );

    defineMethod(
      NativeDate.prototype,
      'setSeconds',
      function setSeconds(ss, ms) {
        const w = readWall(this);
        if (!w) return NaN;
        w[5] = Number(ss);
        if (arguments.length >= 2) w[6] = Number(ms);
        return writeWall(this, w, true);
      },
      2
    );

    defineMethod(
      NativeDate.prototype,
      'setMilliseconds',
      function setMilliseconds(ms) {
        const w = readWall(this);
        if (!w) return NaN;
        w[6] = Number(ms);
        return writeWall(this, w, true);
      },
      1
    );

    defineMethod(
      NativeDate.prototype,
      'toString',
      function toString() {
        const p = formatParts(this);
        return p ? `${p.dateStr} ${p.timeStr}` : 'Invalid Date';
      },
      0
    );

    defineMethod(
      NativeDate.prototype,
      'toDateString',
      function toDateString() {
        const p = formatParts(this);
        return p ? p.dateStr : 'Invalid Date';
      },
      0
    );

    defineMethod(
      NativeDate.prototype,
      'toTimeString',
      function toTimeString() {
        const p = formatParts(this);
        return p ? p.timeStr : 'Invalid Date';
      },
      0
    );

    const localeMethods = {
      toLocaleString: {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      },
      toLocaleDateString: {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      },
      toLocaleTimeString: {
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      },
    };
    const dateKeys = [
      'weekday',
      'year',
      'month',
      'day',
      'dayPeriod',
      'hour',
      'minute',
      'second',
      'fractionalSecondDigits',
      'dateStyle',
      'timeStyle',
    ];
    for (const [method, defaults] of Object.entries(localeMethods)) {
      const nativeLocaleFn = NativeDate.prototype[method];
      defineMethod(
        NativeDate.prototype,
        method,
        function (locales, options) {
          if (!Number.isFinite(nativeGetTime.call(this))) return 'Invalid Date';
          const o = withDefaultTimeZone(options);
          if (!dateKeys.some((k) => o[k] !== undefined)) {
            Object.assign(o, defaults);
          }
          return nativeLocaleFn.call(this, locales === undefined ? langs : locales, o);
        },
        0
      );
    }

    defineMethod(
      NativeDate,
      'parse',
      function parse(str) {
        return parseDateString(str);
      },
      1
    );

    const FakeDate = new Proxy(NativeDate, {
      apply() {
        return new FakeDate().toString();
      },
      construct(target, args, newTarget) {
        if (args.length === 0) {
          return Reflect.construct(target, [], newTarget);
        }
        if (args.length === 1) {
          if (typeof args[0] === 'string') {
            return Reflect.construct(target, [parseDateString(args[0])], newTarget);
          }
          return Reflect.construct(target, args, newTarget);
        }
        const ms = wallClockToUtc(
          args[0],
          args[1],
          args[2] ?? 1,
          args[3] ?? 0,
          args[4] ?? 0,
          args[5] ?? 0,
          args[6] ?? 0,
          false
        );
        return Reflect.construct(target, [ms], newTarget);
      },
    });
    maskFn(FakeDate, 'Date', 7);
    win.Date = FakeDate;

    // Same-origin iframe propagation
    if (win.HTMLIFrameElement && win.HTMLIFrameElement.prototype) {
      const iframeProto = win.HTMLIFrameElement.prototype;
      const cwDesc = Object.getOwnPropertyDescriptor(iframeProto, 'contentWindow');
      if (cwDesc && typeof cwDesc.get === 'function') {
        const nativeCW = cwDesc.get;
        defineGetter(iframeProto, 'contentWindow', function () {
          const childWin = nativeCW.call(this);
          if (childWin) {
            try {
              if (childWin.Date) applyToWindow(childWin, profile, level);
            } catch {}
          }
          return childWin;
        });
      }

      const cdDesc = Object.getOwnPropertyDescriptor(iframeProto, 'contentDocument');
      if (cdDesc && typeof cdDesc.get === 'function') {
        const nativeCD = cdDesc.get;
        defineGetter(iframeProto, 'contentDocument', function () {
          const childDoc = nativeCD.call(this);
          if (childDoc && childDoc.defaultView) {
            try {
              if (childDoc.defaultView.Date) applyToWindow(childDoc.defaultView, profile, level);
            } catch {}
          }
          return childDoc;
        });
      }
    }

    // Blob / Data Worker propagation
    if (typeof win.Worker === 'function' && win.Blob && win.URL && typeof win.URL.createObjectURL === 'function') {
      const NativeWorker = win.Worker;
      const bootstrap = buildWorkerBootstrap(profile);
      const WorkerProxy = new Proxy(NativeWorker, {
        construct(target, args, newTarget) {
          try {
            const urlStr = String(args[0] || '');
            const opts = args[1];
            if (urlStr.startsWith('blob:') || urlStr.startsWith('data:')) {
              const isModule = opts && opts.type === 'module';
              const wrapped = isModule
                ? `${bootstrap}\nimport ${JSON.stringify(urlStr)};`
                : `${bootstrap}\nimportScripts(${JSON.stringify(urlStr)});`;
              const blobUrl = win.URL.createObjectURL(
                new win.Blob([wrapped], { type: 'application/javascript' })
              );
              return Reflect.construct(target, [blobUrl, opts], newTarget);
            }
          } catch {}
          return Reflect.construct(target, args, newTarget);
        },
      });
      maskFn(WorkerProxy, 'Worker', 1);
      win.Worker = WorkerProxy;
    }

    if (level === 'standard') return;

    // 3. Enhanced Level: Geolocation + WebRTC ICE/SDP filtering
    if (win.navigator && win.navigator.geolocation && profile.geo) {
      const geo = win.navigator.geolocation;
      const geoProto =
        win.Geolocation && win.Geolocation.prototype
          ? win.Geolocation.prototype
          : Object.hasOwn(geo, 'getCurrentPosition')
          ? geo
          : Object.getPrototypeOf(geo) || geo;
      const latJitter = (rand() - 0.5) * 0.012;
      const lonJitter = (rand() - 0.5) * 0.012;
      const makePosition = () => ({
        coords: {
          latitude: Number((profile.geo.latitude + latJitter).toFixed(6)),
          longitude: Number((profile.geo.longitude + lonJitter).toFixed(6)),
          accuracy: profile.geo.accuracy || 35,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: NativeDate.now(),
      });

      const timers = new Map();
      let nextWatchId = 1;

      defineMethod(
        geoProto,
        'getCurrentPosition',
        function getCurrentPosition(success) {
          if (typeof success !== 'function') return;
          win.setTimeout(() => success(makePosition()), 25);
        },
        1
      );

      defineMethod(
        geoProto,
        'watchPosition',
        function watchPosition(success) {
          const id = nextWatchId++;
          if (typeof success === 'function') {
            const t = win.setTimeout(() => success(makePosition()), 25);
            timers.set(id, t);
          }
          return id;
        },
        1
      );

      defineMethod(
        geoProto,
        'clearWatch',
        function clearWatch(id) {
          const t = timers.get(id);
          if (t !== undefined) {
            win.clearTimeout(t);
            timers.delete(id);
          }
        },
        1
      );
    }

    const isHostOrPrivateCandidate = (candidateStr) => {
      if (!candidateStr) return false;
      if (/\btyp\s+host\b/i.test(candidateStr)) return true;
      if (/\.local\b/i.test(candidateStr)) return true;
      if (/\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/.test(candidateStr)) {
        return true;
      }
      return false;
    };

    const sanitizeSDP = (sdp) => {
      if (typeof sdp !== 'string') return sdp;
      return sdp
        .split(/\r?\n/)
        .filter((line) => !line.startsWith('a=candidate:') || !isHostOrPrivateCandidate(line))
        .join('\r\n');
    };

    for (const rtcKey of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
      const NativeRTC = win[rtcKey];
      if (typeof NativeRTC !== 'function') continue;

      const wrapListener = (listener) => {
        if (typeof listener !== 'function') return listener;
        return function (event) {
          if (event && event.candidate && isHostOrPrivateCandidate(event.candidate.candidate)) {
            return;
          }
          return listener.call(this, event);
        };
      };

      const RTCProxy = new Proxy(NativeRTC, {
        construct(target, args, newTarget) {
          const pc = Reflect.construct(target, args, newTarget);
          const listenerMap = new WeakMap();
          const nativeAdd = pc.addEventListener.bind(pc);
          const nativeRemove = pc.removeEventListener.bind(pc);

          pc.addEventListener = function addEventListener(type, listener, options) {
            if (type === 'icecandidate' && typeof listener === 'function') {
              const wrapped = wrapListener(listener);
              listenerMap.set(listener, wrapped);
              return nativeAdd(type, wrapped, options);
            }
            return nativeAdd(type, listener, options);
          };

          pc.removeEventListener = function removeEventListener(type, listener, options) {
            if (type === 'icecandidate' && listenerMap.has(listener)) {
              return nativeRemove(type, listenerMap.get(listener), options);
            }
            return nativeRemove(type, listener, options);
          };

          let userOnIce = null;
          try {
            Object.defineProperty(pc, 'onicecandidate', {
              configurable: true,
              get: () => userOnIce,
              set: (fn) => {
                userOnIce = fn;
              },
            });
            nativeAdd('icecandidate', (event) => {
              if (typeof userOnIce !== 'function') return;
              if (event && event.candidate && isHostOrPrivateCandidate(event.candidate.candidate)) return;
              userOnIce.call(pc, event);
            });
          } catch {}

          const descProto = Object.getPrototypeOf(pc);
          const ldDesc = descProto && Object.getOwnPropertyDescriptor(descProto, 'localDescription');
          if (ldDesc && typeof ldDesc.get === 'function') {
            try {
              Object.defineProperty(pc, 'localDescription', {
                configurable: true,
                get: () => {
                  const ld = ldDesc.get.call(pc);
                  if (!ld) return ld;
                  return { type: ld.type, sdp: sanitizeSDP(ld.sdp) };
                },
              });
            } catch {}
          }

          return pc;
        },
      });
      maskFn(RTCProxy, rtcKey, 0);
      win[rtcKey] = RTCProxy;
    }

    if (level !== 'full') return;

    // 4. Full Level: UA / Client Hints + Hardware / Screen + Deterministic Canvas / WebGL / Audio
    const rawUA = (win.navigator && win.navigator.userAgent) || '';
    const client = buildClientProfile(rawUA);

    if (navProto) {
      defineGetter(navProto, 'userAgent', () => client.userAgent);
      defineGetter(navProto, 'appVersion', () => client.appVersion);
      defineGetter(navProto, 'platform', () => client.platform);
      defineGetter(navProto, 'maxTouchPoints', () => 0);

      const coresPool = [4, 8, 12, 16];
      const memPool = [4, 8];
      const cores = coresPool[Math.floor(rand() * coresPool.length)];
      const mem = memPool[Math.floor(rand() * memPool.length)];
      defineGetter(navProto, 'hardwareConcurrency', () => cores);
      defineGetter(navProto, 'deviceMemory', () => mem);

      const uaData = {
        brands: client.brands,
        mobile: false,
        platform: client.chPlatform,
        getHighEntropyValues: maskFn(
          async function getHighEntropyValues(hints) {
            const out = {
              brands: client.brands,
              mobile: false,
              platform: client.chPlatform,
            };
            const list = Array.isArray(hints) ? hints : [];
            if (list.includes('architecture')) out.architecture = client.chArch;
            if (list.includes('bitness')) out.bitness = client.chBitness;
            if (list.includes('model')) out.model = '';
            if (list.includes('platformVersion')) out.platformVersion = client.chPlatformVersion;
            if (list.includes('uaFullVersion')) out.uaFullVersion = client.uaFullVersion;
            if (list.includes('fullVersionList')) out.fullVersionList = client.fullVersionList;
            if (list.includes('wow64')) out.wow64 = false;
            return out;
          },
          'getHighEntropyValues',
          1
        ),
        toJSON: maskFn(
          function toJSON() {
            return { brands: client.brands, mobile: false, platform: client.chPlatform };
          },
          'toJSON',
          0
        ),
      };
      defineGetter(navProto, 'userAgentData', () => uaData);
    }

    // Screen normalization
    const resPool = [
      [1920, 1080],
      [1440, 900],
      [1536, 864],
      [2560, 1440],
    ];
    const [screenW, screenH] = resPool[Math.floor(rand() * resPool.length)];
    const screenTarget =
      win.Screen && win.Screen.prototype ? win.Screen.prototype : win.screen || null;
    if (screenTarget) {
      defineGetter(screenTarget, 'width', () => screenW);
      defineGetter(screenTarget, 'height', () => screenH);
      defineGetter(screenTarget, 'availWidth', () => screenW);
      defineGetter(screenTarget, 'availHeight', () => screenH - 40);
      defineGetter(screenTarget, 'colorDepth', () => 24);
      defineGetter(screenTarget, 'pixelDepth', () => 24);
    }

    // Deterministic pixel noise helper (stable per site+profile, only non-transparent pixels)
    const pixelRandSeed = fnv1a32(`${host}:${profile.id}:pixel`);
    const tweakPixels = (data, width, height) => {
      if (!data || data.length < 16 || width <= 0 || height <= 0) return;
      const prng = mulberry32(pixelRandSeed);
      const pixelCount = Math.floor(data.length / 4);
      let modified = 0;
      const attempts = Math.min(32, pixelCount);
      for (let i = 0; i < attempts && modified < 6; i++) {
        const idx = Math.floor(prng() * pixelCount) * 4;
        if (data[idx + 3] === 0) continue;
        const delta = prng() > 0.5 ? 1 : -1;
        const channel = Math.floor(prng() * 3);
        const val = data[idx + channel];
        data[idx + channel] = val === 0 ? 1 : val === 255 ? 254 : val + delta;
        modified++;
      }
    };

    // Canvas 2D deterministic perturbation
    const rawGetImageData =
      win.CanvasRenderingContext2D && win.CanvasRenderingContext2D.prototype.getImageData;
    if (typeof rawGetImageData === 'function') {
      defineMethod(
        win.CanvasRenderingContext2D.prototype,
        'getImageData',
        function getImageData(sx, sy, sw, sh, settings) {
          const imageData = rawGetImageData.call(this, sx, sy, sw, sh, settings);
          try {
            tweakPixels(imageData.data, imageData.width, imageData.height);
          } catch {}
          return imageData;
        },
        4
      );
    }

    if (win.HTMLCanvasElement && win.HTMLCanvasElement.prototype) {
      const canvasProto = win.HTMLCanvasElement.prototype;
      const nativeToDataURL = canvasProto.toDataURL;
      const nativeToBlob = canvasProto.toBlob;

      const cloneAndTweakCanvas = (canvas) => {
        if (!canvas.width || !canvas.height || !win.document || typeof rawGetImageData !== 'function') {
          return canvas;
        }
        const clone = win.document.createElement('canvas');
        clone.width = canvas.width;
        clone.height = canvas.height;
        const ctx = clone.getContext('2d');
        if (!ctx) return canvas;
        ctx.drawImage(canvas, 0, 0);
        const img = rawGetImageData.call(ctx, 0, 0, clone.width, clone.height);
        tweakPixels(img.data, img.width, img.height);
        ctx.putImageData(img, 0, 0);
        return clone;
      };

      if (typeof nativeToDataURL === 'function') {
        defineMethod(
          canvasProto,
          'toDataURL',
          function toDataURL(type, quality) {
            try {
              const target = cloneAndTweakCanvas(this);
              return nativeToDataURL.call(target, type, quality);
            } catch {
              return nativeToDataURL.call(this, type, quality);
            }
          },
          0
        );
      }

      if (typeof nativeToBlob === 'function') {
        defineMethod(
          canvasProto,
          'toBlob',
          function toBlob(callback, type, quality) {
            try {
              const target = cloneAndTweakCanvas(this);
              return nativeToBlob.call(target, callback, type, quality);
            } catch {
              return nativeToBlob.call(this, callback, type, quality);
            }
          },
          1
        );
      }
    }

    // WebGL / WebGL2 deterministic parameter & readPixels perturbation
    for (const glName of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
      const GLCtor = win[glName];
      if (!GLCtor || !GLCtor.prototype) continue;

      const nativeGetParameter = GLCtor.prototype.getParameter;
      if (typeof nativeGetParameter === 'function') {
        defineMethod(
          GLCtor.prototype,
          'getParameter',
          function getParameter(pname) {
            if (pname === 37445) return client.webglVendor;
            if (pname === 37446) return client.webglRenderer;
            return nativeGetParameter.call(this, pname);
          },
          1
        );
      }

      const nativeReadPixels = GLCtor.prototype.readPixels;
      if (typeof nativeReadPixels === 'function') {
        defineMethod(
          GLCtor.prototype,
          'readPixels',
          function readPixels(x, y, width, height, format, type, pixels) {
            const res = nativeReadPixels.apply(this, arguments);
            try {
              if (pixels && (pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray)) {
                tweakPixels(pixels, width, height);
              }
            } catch {}
            return res;
          },
          7
        );
      }
    }

    // Audio deterministic perturbation
    const audioSeed = fnv1a32(`${host}:${profile.id}:audio`);
    if (win.AudioBuffer && win.AudioBuffer.prototype.getChannelData) {
      const nativeGetChannelData = win.AudioBuffer.prototype.getChannelData;
      defineMethod(
        win.AudioBuffer.prototype,
        'getChannelData',
        function getChannelData(channel) {
          const data = nativeGetChannelData.call(this, channel);
          if (data && data.length > 0 && !tweakedAudioArrays.has(data)) {
            const prng = mulberry32(audioSeed ^ (channel + 1));
            const step = Math.max(1, Math.floor(data.length / 8));
            for (let i = 0; i < data.length; i += step) {
              data[i] += (prng() - 0.5) * 1e-7;
            }
            tweakedAudioArrays.add(data);
          }
          return data;
        },
        1
      );
    }

    if (win.AnalyserNode && win.AnalyserNode.prototype.getFloatFrequencyData) {
      const nativeGetFreq = win.AnalyserNode.prototype.getFloatFrequencyData;
      defineMethod(
        win.AnalyserNode.prototype,
        'getFloatFrequencyData',
        function getFloatFrequencyData(array) {
          const res = nativeGetFreq.call(this, array);
          if (array && array.length > 0) {
            const prng = mulberry32(audioSeed);
            const step = Math.max(1, Math.floor(array.length / 8));
            for (let i = 0; i < array.length; i += step) {
              array[i] += (prng() - 0.5) * 1e-4;
            }
          }
          return res;
        },
        1
      );
    }
  }

  // Entry point: direct closure (hybrid/regex mode) or temporary global shims (domain mode)
  if (typeof __fpEntry === 'object' && __fpEntry !== null) {
    applyToWindow(globalThis, __fpEntry.profile, __fpEntry.level);
    return;
  }

  const pid = globalThis.__fp_p;
  const lvl = globalThis.__fp_l || 'enhanced';
  try {
    delete globalThis.__fp_p;
  } catch {}
  try {
    delete globalThis.__fp_l;
  } catch {}

  if (typeof pid === 'string' && Object.hasOwn(PROFILES, pid)) {
    applyToWindow(globalThis, PROFILES[pid], lvl);
  }
})();
