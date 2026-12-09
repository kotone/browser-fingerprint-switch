import { DEFAULT_LEVEL, PROFILES, PROTECTION_LEVELS } from './profiles.js';

export const RULE_TYPES = ['domain', 'wildcard', 'regex'];
export const RULE_LEVELS = ['inherit', ...Object.keys(PROTECTION_LEVELS)];
export const MAX_RULES = 200;

export function regexSource(value) {
  let source = String(value || '').trim();
  if (source.startsWith('^')) source = source.slice(1);
  if (source.endsWith('$') && !source.endsWith('\\$')) source = source.slice(0, -1);
  return source;
}

export function wildcardToRegex(pattern) {
  const source = String(pattern || '').trim().toLowerCase();
  if (!source || source.length > 200) {
    throw Error('通配符表达式长度需在 1 到 200 之间');
  }
  if (/[^a-z0-9.*-]/.test(source) || source.includes('**') || source.includes('..') || source.includes('/')) {
    throw Error('通配符仅支持小写字母、数字、点、横线与单个 *');
  }
  if (source === '*' || source === '*.' || source.startsWith('.') || source.endsWith('.') || !source.includes('.')) {
    throw Error('通配符格式不正确，请包含有效域名片段（例如 *.google.*）');
  }

  let prefix = '';
  let rest = source;
  if (rest.startsWith('*.')) {
    prefix = '(?:[a-z0-9-]+\\.)*';
    rest = rest.slice(2);
    if (!rest || rest.startsWith('.')) {
      throw Error('通配符格式不正确');
    }
  }

  const body = rest
    .replaceAll('.', '\\.')
    .replaceAll('-', '\\-')
    .replaceAll('*', '[a-z0-9-]+');

  const compiled = prefix + body;
  try {
    new RegExp(`^(?:${compiled})$`, 'i');
  } catch {
    throw Error(`通配符无法编译：${pattern}`);
  }
  return compiled;
}

export function hostPattern(row) {
  if (row.type === 'regex') return regexSource(row.domain);
  if (row.type === 'wildcard') return wildcardToRegex(row.domain);
  return '(?:[a-z0-9-]+\\.)*' + row.domain.replaceAll('.', '\\.');
}

export function requestPattern(row) {
  return `^https?://(?:${hostPattern(row)})(?::[0-9]+)?/`;
}

export function normalizeRules(input) {
  if (!Array.isArray(input) || input.length > MAX_RULES) {
    throw Error(`最多支持 ${MAX_RULES} 条规则`);
  }
  const seen = new Set();

  return input
    .map((row, index) => {
      if (!row || typeof row !== 'object') {
        throw Error('规则条目格式无效');
      }
      const type = row.type === undefined ? 'domain' : row.type;
      if (!RULE_TYPES.includes(type)) {
        throw Error('未知规则类型');
      }

      if (!Object.hasOwn(PROFILES, row.profile)) {
        throw Error(
          `未知配置：${String(row.profile)}。请在 chrome://extensions 重新加载本扩展，然后关闭并重新打开设置页。`
        );
      }

      const level = row.level === undefined ? 'inherit' : row.level;
      if (!RULE_LEVELS.includes(level)) {
        throw Error(`未知防护等级：${String(level)}`);
      }

      const enabled = row.enabled === undefined ? true : Boolean(row.enabled);
      const note = String(row.note || '').trim().slice(0, 80);
      let domain = String(row.domain || '').trim();

      if (type === 'regex') {
        if (!domain || domain.length > 1000 || /[^\x20-\x7e]/.test(domain) || domain.includes('/')) {
          throw Error('正则请填写 ASCII 主机名表达式，不含 / 分隔符，长度不超过 1000');
        }
        try {
          new RegExp(`^(?:${regexSource(domain)})$`, 'i');
        } catch {
          throw Error(`正则表达式无效：${domain}`);
        }
      } else if (type === 'wildcard') {
        domain = domain.toLowerCase();
        wildcardToRegex(domain);
      } else {
        domain = domain.toLowerCase();
        if (domain.includes('://')) {
          const u = new URL(domain);
          if (!['http:', 'https:'].includes(u.protocol)) {
            throw Error('仅支持 HTTP/HTTPS');
          }
          domain = u.hostname;
        }
        domain = domain.replace(/^\*\./, '').replace(/\.$/, '');
        if (!domain || /[/:?#\s]/.test(domain)) {
          throw Error('请输入纯域名或 HTTP/HTTPS 网址');
        }
        domain = new URL(`https://${domain}`).hostname;
        if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(domain)) {
          throw Error('域名格式不正确');
        }
      }

      const key = `${type}:${domain}`;
      if (seen.has(key)) {
        throw Error(`规则重复：${domain}`);
      }
      seen.add(key);

      return { type, domain, profile: row.profile, level, enabled, note, index };
    })
    .sort((a, b) => {
      if (a.type === 'domain' && b.type !== 'domain') return -1;
      if (a.type !== 'domain' && b.type === 'domain') return 1;
      if (a.type === 'domain' && b.type === 'domain') {
        return b.domain.length - a.domain.length || a.index - b.index;
      }
      return a.index - b.index;
    })
    .map(({ index, ...row }) => row);
}

export function normalizeSettings(raw = {}) {
  const source = Array.isArray(raw) ? { rules: raw } : raw && typeof raw === 'object' ? raw : {};
  const globalEnabled = source.globalEnabled === undefined ? true : Boolean(source.globalEnabled);
  const defaultLevel = Object.hasOwn(PROTECTION_LEVELS, source.defaultLevel)
    ? source.defaultLevel
    : DEFAULT_LEVEL;
  const rules = normalizeRules(source.rules || []);
  return { globalEnabled, defaultLevel, rules };
}

export function matchesHost(host, rule) {
  if (rule.type === 'domain') {
    return host === rule.domain || host.endsWith(`.${rule.domain}`);
  }
  const source = rule.type === 'wildcard' ? wildcardToRegex(rule.domain) : regexSource(rule.domain);
  return new RegExp(`^(?:${source})$`, 'i').test(host);
}

export function resolveMatch(host, rules, defaultLevel = DEFAULT_LEVEL) {
  const normalizedHost = String(host || '').trim().toLowerCase().replace(/\.$/, '');
  const fallbackLevel = Object.hasOwn(PROTECTION_LEVELS, defaultLevel) ? defaultLevel : DEFAULT_LEVEL;
  if (!normalizedHost) {
    return { profile: 'default', level: fallbackLevel, rule: null };
  }

  for (const rule of rules || []) {
    if (rule.enabled === false) continue;
    if (matchesHost(normalizedHost, rule)) {
      const level = rule.level && rule.level !== 'inherit' ? rule.level : fallbackLevel;
      return { profile: rule.profile, level, rule };
    }
  }

  return { profile: 'default', level: fallbackLevel, rule: null };
}

export function matchProfile(host, rules) {
  return resolveMatch(host, rules).profile;
}

export function exportConfigJSON(settings) {
  const normalized = normalizeSettings(settings);
  return JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      ...normalized,
    },
    null,
    2
  );
}

export function parseImportedConfig(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(String(jsonText || ''));
  } catch {
    throw Error('JSON 解析失败，请检查文件内容是否完整');
  }
  if (!parsed || (typeof parsed !== 'object' && !Array.isArray(parsed))) {
    throw Error('配置格式无效：顶层应为对象或规则数组');
  }
  return normalizeSettings(parsed);
}
