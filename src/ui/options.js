import { DEFAULT_LEVEL, PROFILES, PROTECTION_LEVELS } from '../shared/profiles.js';
import {
  exportConfigJSON,
  normalizeSettings,
  parseImportedConfig,
  resolveMatch,
} from '../shared/rules.js';

const globalEnabledEl = document.querySelector('#globalEnabled');
const globalLabelEl = document.querySelector('#globalLabel');
const saveStateBadge = document.querySelector('#saveStateBadge');
const globalAlert = document.querySelector('#globalAlert');
const levelGrid = document.querySelector('#levelGrid');
const userScriptsBadge = document.querySelector('#userScriptsBadge');
const userScriptsWarn = document.querySelector('#userScriptsWarn');
const rulesList = document.querySelector('#rulesList');
const filterInput = document.querySelector('#filterInput');
const statusEl = document.querySelector('#status');
const testHostEl = document.querySelector('#testHost');
const testResultEl = document.querySelector('#testResult');
const presetGrid = document.querySelector('#presetGrid');
const importFile = document.querySelector('#importFile');

let selectedDefaultLevel = DEFAULT_LEVEL;
let userScriptsAvailable = true;
let saveTimer = null;
let isSaving = false;
let hasPendingSave = false;

function setSaveBadge(text, cls = 'badge-ok', visible = true) {
  if (!saveStateBadge) return;
  saveStateBadge.hidden = !visible;
  if (!visible) return;
  saveStateBadge.textContent = text;
  saveStateBadge.className = `badge ${cls}`;
}

function setStatus(text, ok = true) {
  statusEl.textContent = text;
  statusEl.className = `status-line ${ok ? 'status-ok' : 'status-err'}`;
}

async function flushAutoSave() {
  clearTimeout(saveTimer);
  saveTimer = null;

  if (isSaving) {
    hasPendingSave = true;
    return;
  }

  let settings;
  try {
    settings = collectSettings();
  } catch (e) {
    setSaveBadge('规则待完善', 'badge-warn');
    setStatus(e.message, false);
    return;
  }

  isSaving = true;
  setSaveBadge('保存中...', 'badge-accent');
  try {
    const res = await chrome.runtime.sendMessage({ type: 'saveSettings', settings });
    if (!res?.ok) {
      const err = res?.error || '保存失败';
      throw Error(
        err.startsWith('未知配置')
          ? `后台未识别所选配置，请到 chrome://extensions 重新加载本扩展，再关闭并重开设置页。详细信息：${err}`
          : err
      );
    }
    globalAlert.hidden = true;
    setSaveBadge('已自动保存', 'badge-ok');
    setStatus('已自动保存并应用（已打开的目标网页刷新后生效）。', true);
  } catch (e) {
    setSaveBadge('应用失败', 'badge-err');
    setStatus(e.message, false);
  } finally {
    isSaving = false;
    if (hasPendingSave) {
      hasPendingSave = false;
      flushAutoSave();
    }
  }
}

function scheduleAutoSave(delay = 0) {
  clearTimeout(saveTimer);
  if (delay <= 0) {
    flushAutoSave();
  } else {
    setSaveBadge('等待保存...', '');
    saveTimer = setTimeout(flushAutoSave, delay);
  }
}

function updateUserScriptsNotice() {
  const hasPattern = [...rulesList.children].some((row) => {
    const enabled = row.querySelector('.rule-enabled').checked;
    const type = row.querySelector('.rule-type').value;
    const domain = row.querySelector('.rule-domain').value.trim();
    return enabled && domain && (type === 'regex' || type === 'wildcard');
  });
  userScriptsWarn.hidden = !hasPattern || userScriptsAvailable;
}

function renderLevelGrid() {
  levelGrid.replaceChildren();
  for (const lvl of Object.values(PROTECTION_LEVELS)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `level-card${lvl.id === selectedDefaultLevel ? ' selected' : ''}`;
    card.innerHTML = `
      <div class="level-card-top">
        <span class="level-card-title">${lvl.name}</span>
        ${lvl.recommended ? '<span class="badge badge-ok">推荐默认</span>' : ''}
        ${lvl.cautionTag ? `<span class="badge badge-warn">${lvl.cautionTag}</span>` : ''}
      </div>
      <p class="muted">${lvl.summary}</p>
      <div class="pill-list">
        ${lvl.features.map((f) => `<span class="pill">${f}</span>`).join('')}
      </div>
    `;
    card.addEventListener('click', () => {
      selectedDefaultLevel = lvl.id;
      renderLevelGrid();
      refreshAllRuleLevels();
      scheduleAutoSave(0);
    });
    levelGrid.append(card);
  }
}

function getRuleLevelLabel(id) {
  const defaultShort = PROTECTION_LEVELS[selectedDefaultLevel]?.shortName || '增强';
  if (id === 'inherit') return `跟随全局（${defaultShort}）`;
  if (id === 'standard') return '标准（语言/时区）';
  if (id === 'enhanced') return '增强（+定位/防泄露）';
  if (id === 'full') return '深度（+UA/硬件/画布）';
  return id;
}

function syncRuleLevelRow(wrap) {
  const profileSelect = wrap.querySelector('.rule-profile');
  const levelSelect = wrap.querySelector('.rule-level');
  if (!profileSelect || !levelSelect) return;

  const inheritOpt = levelSelect.querySelector('option[value="inherit"]');
  if (inheritOpt) {
    inheritOpt.textContent = getRuleLevelLabel('inherit');
  }

  if (profileSelect.value === 'default') {
    levelSelect.disabled = true;
    levelSelect.title = '当前设为「当前环境（不修改）」，无需选择防护等级';
  } else {
    levelSelect.disabled = false;
    const effectiveId = levelSelect.value === 'inherit' ? selectedDefaultLevel : levelSelect.value;
    const lvl = PROTECTION_LEVELS[effectiveId];
    levelSelect.title = lvl ? `${lvl.name}：${lvl.hint}` : '';
  }
}

function refreshAllRuleLevels() {
  for (const row of rulesList.children) {
    syncRuleLevelRow(row);
  }
}

function renderPresetGrid() {
  presetGrid.replaceChildren();
  for (const p of Object.values(PROFILES)) {
    if (p.id === 'default') continue;
    const card = document.createElement('div');
    card.className = 'preset-card';
    card.innerHTML = `
      <div class="preset-head">
        <span><span class="region-dot" style="background:${p.badgeColor}"></span> ${p.name}</span>
        <span class="badge">${p.badge}</span>
      </div>
      <div class="muted">语言：${p.languages.join(', ')}</div>
      <div class="muted">时区：${p.timeZone}</div>
      <div class="muted">坐标：${p.geo.latitude.toFixed(2)}, ${p.geo.longitude.toFixed(2)}</div>
    `;
    presetGrid.append(card);
  }
}

function createRuleRow(row = {}) {
  const wrap = document.createElement('div');
  wrap.className = `rule-row${row.enabled === false ? ' disabled' : ''}`;

  const enabledLabel = document.createElement('label');
  enabledLabel.className = 'switch';
  enabledLabel.title = '启用或暂停此规则';
  const enabledInput = document.createElement('input');
  enabledInput.type = 'checkbox';
  enabledInput.className = 'rule-enabled';
  enabledInput.checked = row.enabled !== false;
  enabledInput.setAttribute('aria-label', '启用规则');
  const slider = document.createElement('span');
  slider.className = 'slider';
  enabledLabel.append(enabledInput, slider);

  const typeSelect = document.createElement('select');
  typeSelect.className = 'rule-type';
  typeSelect.setAttribute('aria-label', '规则类型');
  typeSelect.add(new Option('域名', 'domain'));
  typeSelect.add(new Option('通配符', 'wildcard'));
  typeSelect.add(new Option('主机名正则', 'regex'));
  typeSelect.value = row.type || 'domain';

  const domainInput = document.createElement('input');
  domainInput.type = 'text';
  domainInput.className = 'rule-domain';
  domainInput.value = row.domain || '';
  domainInput.setAttribute('aria-label', '匹配表达式');

  const syncPlaceholder = () => {
    if (typeSelect.value === 'wildcard') {
      domainInput.placeholder = '例如 *.google.* 或 *-api.example.com';
    } else if (typeSelect.value === 'regex') {
      domainInput.placeholder = '例如 ^(?:[a-z0-9-]+\\.)*example\\.org$';
    } else {
      domainInput.placeholder = '例如 example.com 或粘贴网址';
    }
  };
  syncPlaceholder();

  const profileSelect = document.createElement('select');
  profileSelect.className = 'rule-profile';
  profileSelect.setAttribute('aria-label', '地区配置');
  for (const p of Object.values(PROFILES)) {
    profileSelect.add(new Option(p.name, p.id));
  }
  profileSelect.value = row.profile || 'default';

  const levelSelect = document.createElement('select');
  levelSelect.className = 'rule-level';
  levelSelect.setAttribute('aria-label', '单站防护等级');
  levelSelect.add(new Option(getRuleLevelLabel('inherit'), 'inherit'));
  for (const lvl of Object.values(PROTECTION_LEVELS)) {
    levelSelect.add(new Option(getRuleLevelLabel(lvl.id), lvl.id));
  }
  levelSelect.value = row.level || 'inherit';

  const noteInput = document.createElement('input');
  noteInput.type = 'text';
  noteInput.className = 'rule-note';
  noteInput.placeholder = '备注（可选）';
  noteInput.value = row.note || '';
  noteInput.setAttribute('aria-label', '备注');

  const actions = document.createElement('div');
  actions.className = 'rule-actions';

  const upBtn = document.createElement('button');
  upBtn.type = 'button';
  upBtn.className = 'btn btn-sm';
  upBtn.textContent = '↑';
  upBtn.title = '上移（通配符/正则优先级）';
  upBtn.addEventListener('click', () => {
    if (wrap.previousElementSibling) {
      rulesList.insertBefore(wrap, wrap.previousElementSibling);
      scheduleAutoSave(0);
    }
  });

  const downBtn = document.createElement('button');
  downBtn.type = 'button';
  downBtn.className = 'btn btn-sm';
  downBtn.textContent = '↓';
  downBtn.title = '下移（通配符/正则优先级）';
  downBtn.addEventListener('click', () => {
    if (wrap.nextElementSibling) {
      rulesList.insertBefore(wrap.nextElementSibling, wrap);
      scheduleAutoSave(0);
    }
  });

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn btn-sm btn-danger';
  delBtn.textContent = '删除';
  delBtn.addEventListener('click', () => {
    wrap.remove();
    updateUserScriptsNotice();
    scheduleAutoSave(0);
  });

  actions.append(upBtn, downBtn, delBtn);

  enabledInput.addEventListener('change', () => {
    wrap.classList.toggle('disabled', !enabledInput.checked);
    updateUserScriptsNotice();
    scheduleAutoSave(0);
  });
  typeSelect.addEventListener('change', () => {
    syncPlaceholder();
    updateUserScriptsNotice();
    scheduleAutoSave(0);
  });
  for (const el of [profileSelect, levelSelect]) {
    el.addEventListener('change', () => {
      syncRuleLevelRow(wrap);
      updateUserScriptsNotice();
      scheduleAutoSave(0);
    });
  }
  for (const el of [domainInput, noteInput]) {
    el.addEventListener('input', () => {
      updateUserScriptsNotice();
      scheduleAutoSave(450);
    });
    el.addEventListener('blur', () => {
      updateUserScriptsNotice();
      if (saveTimer !== null || domainInput.value.trim()) {
        scheduleAutoSave(0);
      }
    });
  }

  wrap.append(enabledLabel, typeSelect, domainInput, profileSelect, levelSelect, noteInput, actions);
  syncRuleLevelRow(wrap);
  return wrap;
}

function renderRules(rules) {
  rulesList.replaceChildren();
  if (!rules.length) {
    rulesList.append(createRuleRow());
  } else {
    for (const r of rules) {
      rulesList.append(createRuleRow(r));
    }
  }
  applyFilter();
  updateUserScriptsNotice();
}

function collectSettings() {
  const rawRules = [...rulesList.children]
    .map((row) => ({
      enabled: row.querySelector('.rule-enabled').checked,
      type: row.querySelector('.rule-type').value,
      domain: row.querySelector('.rule-domain').value,
      profile: row.querySelector('.rule-profile').value,
      level: row.querySelector('.rule-level').value,
      note: row.querySelector('.rule-note').value,
    }))
    .filter((r) => r.domain.trim());

  return normalizeSettings({
    globalEnabled: globalEnabledEl.checked,
    defaultLevel: selectedDefaultLevel,
    rules: rawRules,
  });
}

function applyFilter() {
  const q = filterInput.value.trim().toLowerCase();
  for (const row of rulesList.children) {
    if (!q) {
      row.hidden = false;
      continue;
    }
    const domain = row.querySelector('.rule-domain').value.toLowerCase();
    const note = row.querySelector('.rule-note').value.toLowerCase();
    const profileId = row.querySelector('.rule-profile').value;
    const profileName = (PROFILES[profileId]?.name || '').toLowerCase();
    row.hidden = !domain.includes(q) && !note.includes(q) && !profileName.includes(q);
  }
}

function applySettingsToUI(settings) {
  globalEnabledEl.checked = settings.globalEnabled;
  globalLabelEl.textContent = settings.globalEnabled ? '全局启用' : '已暂停';
  selectedDefaultLevel = settings.defaultLevel;
  renderLevelGrid();
  renderRules(settings.rules);
}

async function init() {
  renderPresetGrid();
  const res = await chrome.runtime.sendMessage({ type: 'getState' });
  if (!res?.ok) {
    globalAlert.hidden = false;
    globalAlert.textContent = res?.error || '读取配置失败';
    return;
  }

  userScriptsAvailable = Boolean(res.userScriptsAvailable);
  userScriptsBadge.textContent = userScriptsAvailable
    ? '用户脚本：已就绪'
    : '用户脚本：未开启（正则/通配符需开启）';
  userScriptsBadge.className = `badge ${userScriptsAvailable ? 'badge-ok' : 'badge-warn'}`;

  if (res.applyError) {
    globalAlert.hidden = false;
    globalAlert.textContent = `上次启动恢复失败：${res.applyError}`;
  }

  applySettingsToUI(res.settings);
  setSaveBadge('已自动保存', 'badge-ok', false);
}

globalEnabledEl.addEventListener('change', () => {
  globalLabelEl.textContent = globalEnabledEl.checked ? '全局启用' : '已暂停';
  scheduleAutoSave(0);
});

filterInput.addEventListener('input', applyFilter);

document.querySelector('#addRule').addEventListener('click', () => {
  const row = createRuleRow();
  rulesList.append(row);
  filterInput.value = '';
  applyFilter();
  row.querySelector('.rule-domain')?.focus();
});

document.querySelector('#addGoogle').addEventListener('click', () => {
  rulesList.append(
    createRuleRow({
      type: 'regex',
      domain: '^(?:[a-z0-9-]+\\.)*google\\.(?:com|co\\.jp|co\\.uk|com\\.au|de|fr|ca)$',
      profile: 'us',
      level: 'inherit',
      enabled: true,
      note: 'Google 常见域名',
    })
  );
  filterInput.value = '';
  applyFilter();
  updateUserScriptsNotice();
  scheduleAutoSave(0);
});

document.querySelector('#testBtn').addEventListener('click', () => {
  try {
    const raw = testHostEl.value.trim();
    if (!raw) throw Error('请输入测试主机名或网址');
    const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
    const settings = collectSettings();
    const match = resolveMatch(host, settings.rules, settings.defaultLevel);
    const p = PROFILES[match.profile];
    const lvl = PROTECTION_LEVELS[match.level];
    const inheritTip =
      match.profile === 'default'
        ? ''
        : ` · ${lvl.name}（${match.rule?.level === 'inherit' ? '跟随全局' : '站点独立'}）`;
    testResultEl.textContent = `${host} → ${p.name}${inheritTip}${
      settings.globalEnabled ? '' : ' [当前全局开关为暂停状态]'
    }`;
    testResultEl.className = 'status-line status-ok';
  } catch (e) {
    testResultEl.textContent = e.message;
    testResultEl.className = 'status-line status-err';
  }
});

document.querySelector('#exportBtn').addEventListener('click', () => {
  try {
    const json = exportConfigJSON(collectSettings());
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fingerprint-config-v2.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatus('已导出当前编辑中的配置 JSON。', true);
  } catch (e) {
    setStatus(`导出失败：${e.message}`, false);
  }
});

document.querySelector('#importBtn').addEventListener('click', () => {
  importFile.value = '';
  importFile.click();
});

importFile.addEventListener('change', async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const imported = parseImportedConfig(text);
    applySettingsToUI(imported);
    scheduleAutoSave(0);
  } catch (e) {
    setSaveBadge('导入失败', 'badge-err');
    setStatus(`导入失败：${e.message}`, false);
  }
});

init();
