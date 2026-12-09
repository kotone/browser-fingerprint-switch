import { PROFILES } from '../shared/profiles.js';
import { normalizeSettings, requestPattern, resolveMatch } from '../shared/rules.js';
import { buildArtifacts, needsUserScripts } from '../shared/compiler.js';

let queue = Promise.resolve();

function serial(fn) {
  const next = queue.then(fn);
  queue = next.catch(() => {});
  return next;
}

async function userScriptsAPI(required) {
  try {
    if (!chrome.userScripts) throw Error('unavailable');
    await chrome.userScripts.getScripts();
    return chrome.userScripts;
  } catch {
    if (required) {
      throw Error(
        '通配符或正则规则需要启用用户脚本：请到 chrome://extensions → 本扩展详情 → 开启“允许用户脚本”（Chrome 138+）；旧版需开启开发者模式。开启后重新保存。'
      );
    }
    return null;
  }
}

async function applyWebRTCPrivacy(enable) {
  const policy = chrome.privacy?.network?.webRTCIPHandlingPolicy;
  if (!policy) return;
  try {
    if (enable) {
      await policy.set({ value: 'disable_non_proxied_udp' });
    } else {
      await policy.clear({});
    }
  } catch (error) {
    console.warn('WebRTC privacy policy sync skipped:', error?.message || error);
  }
}

async function install(settings) {
  const requireUserScripts = needsUserScripts(settings);
  const api = await userScriptsAPI(requireUserScripts);

  if (requireUserScripts) {
    for (const r of settings.rules) {
      if (r.enabled === false) continue;
      if (r.type !== 'regex' && r.type !== 'wildcard') continue;
      const result = await chrome.declarativeNetRequest.isRegexSupported({
        regex: requestPattern(r),
        isCaseSensitive: false,
      });
      if (!result.isSupported) {
        throw Error(
          `Chrome 网络规则不支持该表达式：${r.domain}（${result.reason}）。请避免反向引用、前后查找或过于复杂的表达式。`
        );
      }
    }
  }

  const engineCode = requireUserScripts
    ? await (await fetch(chrome.runtime.getURL('src/inject/engine.js'))).text()
    : '';
  const rawUserAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const artifacts = buildArtifacts(settings, { engineCode, rawUserAgent });

  const previousScripts = await chrome.scripting.getRegisteredContentScripts();
  const previousUserScripts = api ? await api.getScripts() : [];
  const previousRules = await chrome.declarativeNetRequest.getDynamicRules();

  try {
    await chrome.scripting.unregisterContentScripts();
    if (api) await api.unregister();

    if (artifacts.scripts.length) {
      if (artifacts.mode === 'regex') {
        await api.register(artifacts.scripts);
      } else {
        await chrome.scripting.registerContentScripts(artifacts.scripts);
      }
    }

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: previousRules.map((r) => r.id),
      addRules: artifacts.network,
    });

    await applyWebRTCPrivacy(artifacts.needsWebRTCPrivacy);
  } catch (error) {
    try {
      await chrome.scripting.unregisterContentScripts();
      if (api) await api.unregister();
      if (previousScripts.length) await chrome.scripting.registerContentScripts(previousScripts);
      if (previousUserScripts.length) await api.register(previousUserScripts);
      const currentRules = await chrome.declarativeNetRequest.getDynamicRules();
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: currentRules.map((r) => r.id),
        addRules: previousRules,
      });
    } catch (rollbackError) {
      console.error('Rollback failed:', rollbackError);
    }
    throw error;
  }

  return artifacts;
}

async function readStoredState() {
  const raw = await chrome.storage.local.get([
    'globalEnabled',
    'defaultLevel',
    'rules',
    'applyError',
  ]);
  return {
    settings: normalizeSettings(raw),
    applyError: raw.applyError || '',
  };
}

async function commitSettings(nextSettings) {
  const { settings: previousSettings } = await readStoredState();
  await install(nextSettings);
  try {
    await chrome.storage.local.set({
      globalEnabled: nextSettings.globalEnabled,
      defaultLevel: nextSettings.defaultLevel,
      rules: nextSettings.rules,
    });
    await chrome.storage.local.remove('applyError');
  } catch (error) {
    await install(previousSettings);
    throw error;
  }
  await refreshBadge();
  return nextSettings;
}

async function setBadge(text, color) {
  try {
    await chrome.action.setBadgeText({ text });
    if (color && chrome.action.setBadgeBackgroundColor) {
      await chrome.action.setBadgeBackgroundColor({ color });
    }
  } catch {}
}

async function refreshBadge(explicitTab) {
  const { settings, applyError } = await readStoredState();
  if (applyError) {
    await setBadge('!', '#ef4444');
    return;
  }
  if (!settings.globalEnabled) {
    await setBadge('OFF', '#64748b');
    return;
  }

  let tab = explicitTab;
  if (!tab && chrome.tabs?.query) {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      tab = tabs[0];
    } catch {}
  }

  let host = '';
  try {
    const u = new URL(tab?.url || '');
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      host = u.hostname;
    }
  } catch {}

  if (!host) {
    await setBadge('', '#64748b');
    return;
  }

  const match = resolveMatch(host, settings.rules, settings.defaultLevel);
  if (match.profile === 'default') {
    await setBadge('', '#64748b');
    return;
  }

  const profile = PROFILES[match.profile];
  await setBadge(profile?.badge || '', profile?.badgeColor || '#2563eb');
}

async function restore() {
  try {
    const { settings } = await readStoredState();
    await install(settings);
    await chrome.storage.local.remove('applyError');
    await refreshBadge();
  } catch (error) {
    await chrome.storage.local.set({ applyError: error.message });
    await setBadge('!', '#ef4444');
    console.error(error);
  }
}

chrome.runtime.onInstalled.addListener(() => serial(restore));
chrome.runtime.onStartup.addListener(() => serial(restore));

if (chrome.tabs?.onActivated) {
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    chrome.tabs.get(tabId).then(
      (tab) => refreshBadge(tab),
      () => {}
    );
  });
}

if (chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (tab?.active && (changeInfo.url || changeInfo.status === 'complete')) {
      refreshBadge(tab);
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !message?.type) return;

  if (message.type === 'getState') {
    serial(async () => {
      const state = await readStoredState();
      const api = await userScriptsAPI(false);
      return {
        ...state,
        userScriptsAvailable: Boolean(api),
      };
    }).then(
      (data) => reply({ ok: true, ...data }),
      (error) => reply({ ok: false, error: error.message })
    );
    return true;
  }

  if (message.type === 'saveSettings' || message.type === 'saveRules') {
    serial(async () => {
      const { settings: current } = await readStoredState();
      const candidate =
        message.type === 'saveRules'
          ? { ...current, rules: message.rules }
          : message.settings;
      const nextSettings = normalizeSettings(candidate);
      await commitSettings(nextSettings);
      return nextSettings;
    }).then(
      (settings) => reply({ ok: true, settings, rules: settings.rules }),
      (error) => reply({ ok: false, error: error.message })
    );
    return true;
  }

  if (message.type === 'setGlobalEnabled') {
    serial(async () => {
      const { settings: current } = await readStoredState();
      const nextSettings = normalizeSettings({
        ...current,
        globalEnabled: Boolean(message.enabled),
      });
      await commitSettings(nextSettings);
      return nextSettings;
    }).then(
      (settings) => reply({ ok: true, settings }),
      (error) => reply({ ok: false, error: error.message })
    );
    return true;
  }

  if (message.type === 'quickSetSite') {
    serial(async () => {
      const host = String(message.host || '').trim().toLowerCase().replace(/\.$/, '');
      if (!host) throw Error('当前页面没有有效的网站主机名');

      const { settings: current } = await readStoredState();
      const profile = message.profile;
      const level = message.level || 'inherit';

      const withoutHost = current.rules.filter(
        (r) => !(r.type === 'domain' && r.domain === host)
      );

      let nextRules;
      if (
        profile === 'default' &&
        resolveMatch(host, withoutHost, current.defaultLevel).profile === 'default'
      ) {
        nextRules = withoutHost;
      } else {
        const existing = current.rules.find((r) => r.type === 'domain' && r.domain === host);
        const updatedRule = {
          type: 'domain',
          domain: host,
          profile,
          level,
          enabled: true,
          note: existing?.note || '',
        };
        nextRules = [updatedRule, ...withoutHost];
      }

      const nextSettings = normalizeSettings({
        ...current,
        rules: nextRules,
      });
      await commitSettings(nextSettings);
      const match = resolveMatch(host, nextSettings.rules, nextSettings.defaultLevel);
      return { settings: nextSettings, match };
    }).then(
      (data) => reply({ ok: true, ...data }),
      (error) => reply({ ok: false, error: error.message })
    );
    return true;
  }
});
