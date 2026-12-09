import { PROFILES, PROTECTION_LEVELS } from '../shared/profiles.js';
import { resolveMatch } from '../shared/rules.js';

const globalToggle = document.querySelector('#globalToggle');
const globalBadge = document.querySelector('#globalBadge');
const errorBanner = document.querySelector('#errorBanner');
const siteHostEl = document.querySelector('#siteHost');
const siteSummaryEl = document.querySelector('#siteSummary');
const siteControls = document.querySelector('#siteControls');
const regionGrid = document.querySelector('#regionGrid');
const siteLevel = document.querySelector('#siteLevel');
const levelHint = document.querySelector('#levelHint');
const autoReload = document.querySelector('#autoReload');
const applyBtn = document.querySelector('#applyBtn');
const popupStatus = document.querySelector('#popupStatus');
const openOptions = document.querySelector('#openOptions');

let activeTab = null;
let activeHost = '';
let selectedProfile = 'default';
let currentState = null;

function setStatus(text, ok = true) {
  popupStatus.textContent = text;
  popupStatus.className = `status-line ${ok ? 'status-ok' : 'status-err'}`;
}

function renderRegionGrid() {
  regionGrid.replaceChildren();
  const entries = Object.values(PROFILES);
  for (const p of entries) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `region-btn${p.id === 'default' ? ' full-span' : ''}${
      p.id === selectedProfile ? ' selected' : ''
    }`;
    btn.dataset.profile = p.id;

    if (p.id === 'default') {
      btn.innerHTML = `<span class="region-name">${p.name}</span><span class="region-code">还原/排除</span>`;
    } else {
      btn.innerHTML = `<span class="region-code">${p.badge}</span><span class="region-name">${p.shortName}</span>`;
    }

    btn.addEventListener('click', () => {
      selectedProfile = p.id;
      renderRegionGrid();
      renderLevelHint();
    });
    regionGrid.append(btn);
  }
}

function renderLevelOptions() {
  const defaultLevel = currentState?.settings?.defaultLevel || 'enhanced';
  const defaultShort = PROTECTION_LEVELS[defaultLevel]?.shortName || '增强';
  const prevValue = siteLevel.value || 'inherit';

  siteLevel.replaceChildren();
  siteLevel.add(new Option(`跟随全局默认（当前：${defaultShort}）`, 'inherit'));
  for (const lvl of Object.values(PROTECTION_LEVELS)) {
    siteLevel.add(new Option(lvl.optionLabel || lvl.name, lvl.id));
  }
  siteLevel.value = prevValue;
}

function renderLevelHint() {
  if (!levelHint) return;
  if (selectedProfile === 'default') {
    siteLevel.disabled = true;
    levelHint.textContent = '当前设为「当前环境（不修改）」，不对该网站应用任何指纹或定位修改。';
    return;
  }

  siteLevel.disabled = false;
  const defaultLevel = currentState?.settings?.defaultLevel || 'enhanced';
  const isInherit = siteLevel.value === 'inherit';
  const effectiveId = isInherit ? defaultLevel : siteLevel.value;
  const lvl = PROTECTION_LEVELS[effectiveId] || PROTECTION_LEVELS.enhanced;
  levelHint.textContent = isInherit ? `跟随全局「${lvl.shortName}」：${lvl.hint}` : lvl.hint;
}

function renderHeaderAndSummary() {
  if (!currentState) return;
  const { settings, applyError } = currentState;
  globalToggle.checked = settings.globalEnabled;

  if (applyError) {
    errorBanner.hidden = false;
    errorBanner.textContent = `恢复失败：${applyError}`;
  } else {
    errorBanner.hidden = true;
  }

  if (!settings.globalEnabled) {
    globalBadge.textContent = '已暂停';
    globalBadge.className = 'badge badge-warn';
  } else {
    globalBadge.textContent = PROTECTION_LEVELS[settings.defaultLevel]?.shortName || '增强';
    globalBadge.className = 'badge badge-accent';
  }

  if (!activeHost) {
    siteHostEl.textContent = '当前页面不支持应用规则';
    siteSummaryEl.textContent = '请切换到 http:// 或 https:// 网页';
    siteControls.hidden = true;
    return;
  }

  siteHostEl.textContent = activeHost;
  siteControls.hidden = false;

  const match = resolveMatch(activeHost, settings.rules, settings.defaultLevel);
  const profileObj = PROFILES[match.profile];
  const levelObj = PROTECTION_LEVELS[match.level];

  if (!settings.globalEnabled) {
    siteSummaryEl.textContent = `当前全局已暂停（原规则：${profileObj.name}）`;
  } else if (match.profile === 'default') {
    siteSummaryEl.textContent = `当前生效：${profileObj.name}`;
  } else {
    const inheritTip = match.rule?.level === 'inherit' ? '跟随全局' : '站点独立';
    siteSummaryEl.textContent = `当前生效：${profileObj.name} · ${levelObj.shortName}（${inheritTip}）`;
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;
  try {
    const u = new URL(activeTab?.url || '');
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      activeHost = u.hostname;
    }
  } catch {}

  const res = await chrome.runtime.sendMessage({ type: 'getState' });
  if (!res?.ok) {
    errorBanner.hidden = false;
    errorBanner.textContent = res?.error || '无法读取扩展状态';
    return;
  }

  currentState = res;
  renderLevelOptions();
  if (activeHost) {
    const match = resolveMatch(activeHost, res.settings.rules, res.settings.defaultLevel);
    selectedProfile = match.profile;
    siteLevel.value = match.rule?.level || 'inherit';
  }

  renderHeaderAndSummary();
  renderRegionGrid();
  renderLevelHint();
}

siteLevel.addEventListener('change', renderLevelHint);

globalToggle.addEventListener('change', async () => {
  globalToggle.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'setGlobalEnabled',
      enabled: globalToggle.checked,
    });
    if (!res?.ok) throw Error(res?.error || '切换失败');
    currentState.settings = res.settings;
    currentState.applyError = '';
    renderHeaderAndSummary();
    setStatus(res.settings.globalEnabled ? '已启用规则' : '已全局暂停规则');
  } catch (e) {
    globalToggle.checked = !globalToggle.checked;
    setStatus(e.message, false);
  } finally {
    globalToggle.disabled = false;
  }
});

applyBtn.addEventListener('click', async () => {
  if (!activeHost) return;
  applyBtn.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'quickSetSite',
      host: activeHost,
      profile: selectedProfile,
      level: siteLevel.value,
    });
    if (!res?.ok) throw Error(res?.error || '应用失败');
    currentState.settings = res.settings;
    currentState.applyError = '';
    renderHeaderAndSummary();
    setStatus('已保存并应用');
    if (autoReload.checked && activeTab?.id !== undefined) {
      await chrome.tabs.reload(activeTab.id);
    }
  } catch (e) {
    setStatus(e.message, false);
  } finally {
    applyBtn.disabled = false;
  }
});

openOptions.addEventListener('click', () => chrome.runtime.openOptionsPage());

init();
