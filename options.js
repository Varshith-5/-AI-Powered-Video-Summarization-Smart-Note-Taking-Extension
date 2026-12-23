import { DEFAULT_SETTINGS, mergeSettings } from '../lib/transcript.js';

const FIELD_IDS = [
  'provider',
  'geminiApiKey',
  'geminiModel',
  'openaiBaseUrl',
  'openaiApiKey',
  'openaiModel',
  'ollamaEnabled',
  'ollamaBaseUrl',
  'ollamaModel',
  'explanationStyle',
  'noteDepth',
  'customInstructions',
  'liveModeEnabled',
  'showLiveNotesPanel',
  'liveScope',
  'liveUpdateIntervalSec',
  'liveAiIntervalSec',
  'autoSummarizeOnEnd',
  'autoDownloadZip',
  'showCompletionToast',
  'showDesktopNotification',
  'completionThreshold',
  'minVideoDurationSec',
  'downloadFolder',
  'includeTranscriptTxt',
  'includePrintableHtml',
  'includeFlashcardsCsv',
  'includeMetadataJson',
];

const form = document.getElementById('settingsForm');
const thresholdInput = document.getElementById('completionThreshold');
const thresholdVal = document.getElementById('thresholdVal');
const testBtn = document.getElementById('testBtn');
const testResult = document.getElementById('testResult');
const resetBtn = document.getElementById('resetBtn');
const saveStatus = document.getElementById('saveStatus');

function send(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: 'No response' });
    });
  });
}

function populate(settings) {
  const merged = mergeSettings(settings);
  for (const id of FIELD_IDS) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (el.type === 'checkbox') {
      el.checked = Boolean(merged[id]);
    } else if (id === 'completionThreshold') {
      const pct = Math.round((Number(merged[id]) || 0.95) * 100);
      el.value = String(pct);
      thresholdVal.textContent = `${pct}%`;
    } else {
      el.value = merged[id] ?? '';
    }
  }
}

function collect() {
  const out = {};
  for (const id of FIELD_IDS) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (el.type === 'checkbox') {
      out[id] = el.checked;
    } else if (id === 'completionThreshold') {
      out[id] = Math.min(1, Math.max(0.8, (Number(el.value) || 95) / 100));
    } else if (id === 'minVideoDurationSec') {
      out[id] = Math.max(10, Math.min(600, Number(el.value) || 30));
    } else if (id === 'liveUpdateIntervalSec') {
      out[id] = Math.max(6, Math.min(120, Number(el.value) || 12));
    } else if (id === 'liveAiIntervalSec') {
      out[id] = Math.max(30, Math.min(600, Number(el.value) || 90));
    } else {
      out[id] = el.value.trim();
    }
  }
  return out;
}

thresholdInput.addEventListener('input', () => {
  thresholdVal.textContent = `${thresholdInput.value}%`;
});

document.querySelectorAll('.eye-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.toggle);
    if (!input) return;
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    btn.textContent = isPass ? 'Hide' : 'Show';
  });
});

testBtn.addEventListener('click', async () => {
  testBtn.disabled = true;
  testResult.className = 'test-result';
  testResult.textContent = 'Testing connection…';
  const res = await send({ type: 'TEST_PROVIDER', settings: collect() });
  testBtn.disabled = false;
  if (res.ok) {
    testResult.className = 'test-result ok';
    testResult.textContent = res.latencyMs ? `${res.message} (${res.latencyMs} ms)` : res.message;
  } else {
    testResult.className = 'test-result err';
    testResult.textContent = res.message || res.error || 'Connection failed.';
  }
});

resetBtn.addEventListener('click', () => {
  if (!confirm('Reset all StudyZip settings to defaults? This will clear entered API keys.')) return;
  populate(DEFAULT_SETTINGS);
  saveStatus.textContent = 'Defaults loaded — click Save Settings to apply.';
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  saveStatus.textContent = 'Saving…';
  const res = await send({ type: 'SAVE_SETTINGS', settings: collect() });
  if (res.ok) {
    saveStatus.textContent = 'Settings saved!';
    setTimeout(() => { saveStatus.textContent = ''; }, 3000);
  } else {
    saveStatus.textContent = res.error || 'Could not save settings.';
  }
});

(async () => {
  const res = await send({ type: 'GET_SETTINGS' });
  populate(res?.settings || DEFAULT_SETTINGS);
})();
