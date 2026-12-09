import { DEFAULT_LEVEL, PROFILES, buildStandardClientProfile } from './profiles.js';
import { hostPattern, requestPattern } from './rules.js';

function effectiveLevel(rule, defaultLevel) {
  return rule.level && rule.level !== 'inherit' ? rule.level : defaultLevel;
}

function buildRequestHeaders(profileId, level, clientProfile) {
  const profile = PROFILES[profileId];
  const headers = [
    { header: 'accept-language', operation: 'set', value: profile.acceptLanguage },
  ];

  if (level === 'full') {
    headers.push(
      { header: 'user-agent', operation: 'set', value: clientProfile.userAgent },
      { header: 'sec-ch-ua', operation: 'set', value: clientProfile.secChUa },
      { header: 'sec-ch-ua-mobile', operation: 'set', value: '?0' },
      { header: 'sec-ch-ua-platform', operation: 'set', value: `"${clientProfile.chPlatform}"` },
      { header: 'sec-ch-ua-platform-version', operation: 'set', value: `"${clientProfile.chPlatformVersion}"` },
      { header: 'sec-ch-ua-full-version-list', operation: 'set', value: clientProfile.secChUaFullVersionList },
      { header: 'sec-ch-ua-arch', operation: 'set', value: `"${clientProfile.chArch}"` },
      { header: 'sec-ch-ua-bitness', operation: 'set', value: `"${clientProfile.chBitness}"` },
      { header: 'sec-ch-ua-model', operation: 'set', value: '""' }
    );
  }

  return headers;
}

function findChildDomains(parentRule, activeRules) {
  return activeRules
    .filter((r) => r.type === 'domain' && r.domain.endsWith(`.${parentRule.domain}`))
    .map((r) => r.domain);
}

export function needsUserScripts(settings) {
  if (!settings?.globalEnabled) return false;
  return (settings.rules || []).some(
    (r) => r.enabled !== false && (r.type === 'regex' || r.type === 'wildcard')
  );
}

export function buildArtifacts(settings, { engineCode = '', rawUserAgent = '' } = {}) {
  if (!settings?.globalEnabled) {
    return { mode: 'disabled', scripts: [], network: [], needsWebRTCPrivacy: false };
  }

  const defaultLevel = settings.defaultLevel || DEFAULT_LEVEL;
  const activeRules = (settings.rules || []).filter((r) => r.enabled !== false);
  const nonDefaultRules = activeRules.filter((r) => r.profile !== 'default');

  if (!nonDefaultRules.length) {
    return { mode: 'empty', scripts: [], network: [], needsWebRTCPrivacy: false };
  }

  const needsWebRTCPrivacy = nonDefaultRules.some((r) => {
    const lvl = effectiveLevel(r, defaultLevel);
    return lvl === 'enhanced' || lvl === 'full';
  });

  const clientProfile = buildStandardClientProfile(rawUserAgent);
  const usePatternEngine = activeRules.some((r) => r.type === 'regex' || r.type === 'wildcard');

  if (!usePatternEngine) {
    return {
      ...buildDomainArtifacts(activeRules, defaultLevel, clientProfile),
      mode: 'domain',
      needsWebRTCPrivacy,
    };
  }

  return {
    ...buildHybridArtifacts(activeRules, defaultLevel, engineCode, clientProfile),
    mode: 'regex',
    needsWebRTCPrivacy,
  };
}

function buildDomainArtifacts(activeRules, defaultLevel, clientProfile) {
  const scripts = [];
  const network = [];
  let scriptId = 1;
  let ruleId = 1;
  const total = activeRules.length;

  for (let i = 0; i < total; i++) {
    const row = activeRules[i];
    if (row.profile === 'default') continue;

    const lvl = effectiveLevel(row, defaultLevel);
    const children = findChildDomains(row, activeRules);
    const toPatterns = (d) => [`*://${d}/*`, `*://*.${d}/*`];

    scripts.push({
      id: `fp-${scriptId++}`,
      matches: toPatterns(row.domain),
      excludeMatches: children.flatMap(toPatterns),
      js: [
        `src/inject/profiles/${row.profile}.js`,
        `src/inject/levels/${lvl}.js`,
        'src/inject/engine.js',
      ],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: true,
      persistAcrossSessions: true,
    });

    const headers = buildRequestHeaders(row.profile, lvl, clientProfile);
    const priority = total - i;
    const excludedReq = children.length ? { excludedRequestDomains: children } : {};
    const excludedInit = children.length ? { excludedInitiatorDomains: children } : {};

    network.push({
      id: ruleId++,
      priority,
      action: { type: 'modifyHeaders', requestHeaders: headers },
      condition: {
        requestDomains: [row.domain],
        ...excludedReq,
        resourceTypes: ['main_frame', 'sub_frame'],
      },
    });

    network.push({
      id: ruleId++,
      priority,
      action: { type: 'modifyHeaders', requestHeaders: headers },
      condition: {
        initiatorDomains: [row.domain],
        ...excludedInit,
        excludedResourceTypes: ['main_frame', 'sub_frame'],
      },
    });
  }

  return { scripts, network };
}

function buildHybridArtifacts(activeRules, defaultLevel, engineCode, clientProfile) {
  const compiledRules = activeRules.map((row) => ({
    type: row.type,
    domain: row.domain,
    profile: row.profile,
    level: effectiveLevel(row, defaultLevel),
    pattern: row.type === 'domain' ? null : hostPattern(row),
  }));

  const minimalProfiles = {};
  for (const [id, p] of Object.entries(PROFILES)) {
    if (id === 'default') continue;
    minimalProfiles[id] = {
      id: p.id,
      languages: p.languages,
      timeZone: p.timeZone,
      geo: p.geo,
    };
  }

  const code = [
    '(() => {',
    `  const rules = ${JSON.stringify(compiledRules)};`,
    `  const profiles = ${JSON.stringify(minimalProfiles)};`,
    '  const host = (location.hostname || "").toLowerCase().replace(/\\.$/, "");',
    '  let matched = null;',
    '  for (const r of rules) {',
    '    if (r.type === "domain") {',
    '      if (host === r.domain || host.endsWith("." + r.domain)) { matched = r; break; }',
    '    } else if (new RegExp("^(?:" + r.pattern + ")$", "i").test(host)) {',
    '      matched = r; break;',
    '    }',
    '  }',
    '  if (!matched || matched.profile === "default") return;',
    '  const profile = profiles[matched.profile];',
    '  if (!profile) return;',
    '  const __fpEntry = { profile, level: matched.level };',
    `  ${engineCode}`,
    '})();',
  ].join('\n');

  const scripts = [
    {
      id: 'fp-regex',
      matches: ['http://*/*', 'https://*/*'],
      js: [{ code }],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: true,
    },
  ];

  const total = activeRules.length;
  const network = activeRules.map((row, index) => {
    const priority = total - index;
    const action =
      row.profile === 'default'
        ? { type: 'allow' }
        : {
            type: 'modifyHeaders',
            requestHeaders: buildRequestHeaders(
              row.profile,
              effectiveLevel(row, defaultLevel),
              clientProfile
            ),
          };

    if (row.type === 'domain') {
      const children = findChildDomains(row, activeRules);
      return {
        id: index + 1,
        priority,
        action,
        condition: {
          requestDomains: [row.domain],
          ...(children.length ? { excludedRequestDomains: children } : {}),
        },
      };
    }

    return {
      id: index + 1,
      priority,
      action,
      condition: {
        regexFilter: requestPattern(row),
        isUrlFilterCaseSensitive: false,
      },
    };
  });

  return { scripts, network };
}
