export const DEFAULT_LEVEL = 'enhanced';

export const PROTECTION_LEVELS = {
  standard: {
    id: 'standard',
    name: '标准区域',
    shortName: '标准',
    optionLabel: '标准区域（仅语言与时区，兼容性最好）',
    hint: '只改语言、Accept-Language 和时区（含 Date/Intl 与 iframe 防逃逸）。几乎不会影响网站功能，适合日常多地区浏览和本地化测试。',
    recommended: false,
    summary: '语言、时区、Accept-Language、Date/Intl 全家桶、iframe/Worker 防逃逸与原生签名伪装',
    features: [
      'Navigator 语言',
      'Accept-Language 请求头',
      'Date & Intl 全家桶',
      '同源 iframe / Worker 防逃逸',
      '原生函数签名伪装',
    ],
  },
  enhanced: {
    id: 'enhanced',
    name: '增强定位与防泄露',
    shortName: '增强',
    optionLabel: '增强定位与防泄露（+城市定位 / WebRTC防泄露）',
    hint: '在标准区域基础上，增加城市坐标模拟和 WebRTC 防真实 IP 泄露。适合配合代理使用，兼顾真实性与兼容性（推荐）。',
    recommended: true,
    summary: '包含标准区域全部能力，叠加城市经纬度 Geolocation 联动与 WebRTC IP 防泄露',
    features: [
      '包含标准区域全部能力',
      '城市经纬度 Geolocation 联动',
      'WebRTC 非代理 UDP & Host 候选过滤',
    ],
  },
  full: {
    id: 'full',
    name: '深度全维指纹',
    shortName: '深度',
    optionLabel: '深度全维指纹（+UA / 硬件 / 画布音频微扰）',
    hint: '在增强基础上，额外同步标准化 UA/Client Hints、硬件屏幕参数及 Canvas/WebGL/Audio 稳定微扰。适合高隐私/防硬件关联场景（建议按需单站开启）；在 2K/4K 大屏、在线作图或严风控站点可能引发卡顿或更多验证码，遇异常降回增强或标准即可。',
    recommended: false,
    cautionTag: '建议按需单站开启',
    summary: '包含增强防护全部能力，叠加 UA/Client Hints 头与 JS 同步、确定性硬件与渲染微扰',
    features: [
      '包含增强防护全部能力',
      'UA 与 Client Hints 请求头同步',
      '硬件并发 / 内存 / 屏幕规整',
      '确定性 Canvas / WebGL / Audio 微扰',
    ],
  },
};

export const PROFILES = {
  default: {
    id: 'default',
    name: '当前环境（不修改）',
    shortName: '默认',
    badge: '',
    badgeColor: '#64748b',
  },
  us: {
    id: 'us',
    name: '美国 · 纽约',
    shortName: '美国',
    badge: 'US',
    badgeColor: '#2563eb',
    languages: ['en-US', 'en'],
    timeZone: 'America/New_York',
    acceptLanguage: 'en-US,en;q=0.9',
    geo: { latitude: 40.7128, longitude: -74.006, accuracy: 35 },
  },
  jp: {
    id: 'jp',
    name: '日本 · 东京',
    shortName: '日本',
    badge: 'JP',
    badgeColor: '#dc2626',
    languages: ['ja-JP', 'ja'],
    timeZone: 'Asia/Tokyo',
    acceptLanguage: 'ja-JP,ja;q=0.9',
    geo: { latitude: 35.6762, longitude: 139.6503, accuracy: 30 },
  },
  sg: {
    id: 'sg',
    name: '新加坡',
    shortName: '新加坡',
    badge: 'SG',
    badgeColor: '#059669',
    languages: ['en-SG', 'en'],
    timeZone: 'Asia/Singapore',
    acceptLanguage: 'en-SG,en;q=0.9',
    geo: { latitude: 1.3521, longitude: 103.8198, accuracy: 30 },
  },
  hk: {
    id: 'hk',
    name: '中国香港',
    shortName: '中国香港',
    badge: 'HK',
    badgeColor: '#d97706',
    languages: ['zh-HK', 'zh-TW', 'zh', 'en'],
    timeZone: 'Asia/Hong_Kong',
    acceptLanguage: 'zh-HK,zh-TW;q=0.9,zh;q=0.8,en;q=0.7',
    geo: { latitude: 22.3193, longitude: 114.1694, accuracy: 35 },
  },
  tw: {
    id: 'tw',
    name: '中国台湾 · 台北',
    shortName: '中国台湾',
    badge: 'TW',
    badgeColor: '#7c3aed',
    languages: ['zh-TW', 'zh', 'en-US', 'en'],
    timeZone: 'Asia/Taipei',
    acceptLanguage: 'zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7',
    geo: { latitude: 25.033, longitude: 121.5654, accuracy: 35 },
  },
  uk: {
    id: 'uk',
    name: '英国 · 伦敦',
    shortName: '英国',
    badge: 'UK',
    badgeColor: '#0284c7',
    languages: ['en-GB', 'en'],
    timeZone: 'Europe/London',
    acceptLanguage: 'en-GB,en;q=0.9',
    geo: { latitude: 51.5074, longitude: -0.1278, accuracy: 35 },
  },
};

export function buildStandardClientProfile(rawUA = '') {
  const ua = String(rawUA || '');
  const match = ua.match(/Chrome\/(\d+)\./);
  const major = match ? match[1] : '130';

  let os = 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) {
    os = 'mac';
  } else if (/Linux/i.test(ua)) {
    os = 'linux';
  }

  let platform = 'Win32';
  let uaPlatform = 'Windows NT 10.0; Win64; x64';
  let chPlatform = 'Windows';
  let chPlatformVersion = '15.0.0';
  let chArch = 'x86';

  if (os === 'mac') {
    platform = 'MacIntel';
    uaPlatform = 'Macintosh; Intel Mac OS X 10_15_7';
    chPlatform = 'macOS';
    chPlatformVersion = '14.5.0';
    chArch = /arm64|Apple/i.test(ua) ? 'arm' : 'x86';
  } else if (os === 'linux') {
    platform = 'Linux x86_64';
    uaPlatform = 'X11; Linux x86_64';
    chPlatform = 'Linux';
    chPlatformVersion = '6.5.0';
    chArch = /aarch64|arm/i.test(ua) ? 'arm' : 'x86';
  }

  const chBitness = '64';
  const userAgent = `Mozilla/5.0 (${uaPlatform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  const appVersion = `5.0 (${uaPlatform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  const brands = [
    { brand: 'Chromium', version: major },
    { brand: 'Google Chrome', version: major },
    { brand: 'Not-A.Brand', version: '99' },
  ];
  const fullVersionList = [
    { brand: 'Chromium', version: `${major}.0.0.0` },
    { brand: 'Google Chrome', version: `${major}.0.0.0` },
    { brand: 'Not-A.Brand', version: '99.0.0.0' },
  ];

  return {
    os,
    major,
    userAgent,
    appVersion,
    platform,
    chPlatform,
    chPlatformVersion,
    chArch,
    chBitness,
    brands,
    fullVersionList,
    secChUa: `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not-A.Brand";v="99"`,
    secChUaFullVersionList: `"Chromium";v="${major}.0.0.0", "Google Chrome";v="${major}.0.0.0", "Not-A.Brand";v="99.0.0.0"`,
  };
}
