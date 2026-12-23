import { renderMarkdownInto } from '../lib/markdown.js';

const els = {
  modePill: document.getElementById('modePill'),
  videoSelect: document.getElementById('videoSelect'),
  downloadZipBtn: document.getElementById('downloadZipBtn'),
  copyBtn: document.getElementById('copyBtn'),
  editToggleBtn: document.getElementById('editToggleBtn'),
  statusBar: document.getElementById('statusBar'),
  emptyState: document.getElementById('emptyState'),
  previewPane: document.getElementById('previewPane'),
  editPane: document.getElementById('editPane'),
  editor: document.getElementById('editor'),
  saveEditBtn: document.getElementById('saveEditBtn'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),
};

let library = [];
let currentItem = null;
let editing = false;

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

function showStatus(text, isError = false) {
  els.statusBar.textContent = text;
  els.statusBar.className = isError ? 'status-bar error' : 'status-bar';
  setTimeout(() => els.statusBar.classList.add('hidden'), 3000);
}

function setEditMode(flag) {
  editing = flag;
  els.editPane.classList.toggle('hidden', !editing);
  els.previewPane.classList.toggle('hidden', editing);
  els.editToggleBtn.textContent = editing ? 'Preview' : 'Edit';
  if (editing && currentItem) {
    els.editor.value = currentItem.markdown || '';
  }
}

function renderItem(item) {
  currentItem = item || null;
  if (!currentItem) {
    els.emptyState.classList.remove('hidden');
    els.previewPane.classList.add('hidden');
    els.editPane.classList.add('hidden');
    els.modePill.classList.add('hidden');
    els.downloadZipBtn.disabled = true;
    els.copyBtn.disabled = true;
    els.editToggleBtn.disabled = true;
    return;
  }

  els.emptyState.classList.add('hidden');
  els.downloadZipBtn.disabled = false;
  els.copyBtn.disabled = false;
  els.editToggleBtn.disabled = false;
  els.modePill.textContent = currentItem.modeLabel || 'Offline Smart Notes';
  els.modePill.classList.remove('hidden');
  renderMarkdownInto(els.previewPane, currentItem.markdown || '');
  setEditMode(false);
}

function populateSelect(preferredId) {
  els.videoSelect.textContent = '';
  for (const item of library) {
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = item.meta?.title || 'Untitled Video';
    els.videoSelect.appendChild(opt);
  }
  const chosen = library.find((x) => x.id === preferredId) || library[0] || null;
  if (chosen) els.videoSelect.value = chosen.id;
  renderItem(chosen);
}

async function loadLibrary(preferredId) {
  const res = await send({ type: 'GET_LIBRARY' });
  library = Array.isArray(res?.library) ? res.library : [];
  populateSelect(preferredId || res?.latestId || '');
}

els.videoSelect.addEventListener('change', () => {
  const selected = library.find((x) => x.id === els.videoSelect.value);
  renderItem(selected);
});

els.downloadZipBtn.addEventListener('click', async () => {
  if (!currentItem) return;
  els.downloadZipBtn.disabled = true;
  els.downloadZipBtn.textContent = 'Packing…';
  const res = await send({ type: 'DOWNLOAD_ITEM_ZIP', itemId: currentItem.id });
  els.downloadZipBtn.disabled = false;
  els.downloadZipBtn.textContent = 'Download ZIP';
  if (res.ok) showStatus(`Saved Downloads/${res.filename}`);
  else showStatus(res.error || 'ZIP download failed.', true);
});

els.copyBtn.addEventListener('click', async () => {
  if (!currentItem) return;
  try {
    await navigator.clipboard.writeText(currentItem.markdown || '');
    showStatus('Markdown copied to clipboard!');
  } catch {
    showStatus('Could not access clipboard.', true);
  }
});

els.editToggleBtn.addEventListener('click', () => {
  if (!currentItem) return;
  setEditMode(!editing);
});

els.cancelEditBtn.addEventListener('click', () => setEditMode(false));

els.saveEditBtn.addEventListener('click', async () => {
  if (!currentItem) return;
  const markdown = els.editor.value;
  const res = await send({ type: 'UPDATE_ITEM_MARKDOWN', itemId: currentItem.id, markdown });
  if (res.ok && res.item) {
    currentItem.markdown = res.item.markdown;
    renderMarkdownInto(els.previewPane, currentItem.markdown);
    setEditMode(false);
    showStatus('Notes updated!');
  } else {
    showStatus(res.error || 'Could not save edits.', true);
  }
});

// React live when videos update continuously while the Side Panel is open (without wiping unsaved edits)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && !editing && (changes.studyzip_library || changes.studyzip_latest_id)) {
    const newLatest = changes.studyzip_latest_id?.newValue || currentItem?.id;
    loadLibrary(newLatest);
  }
});

const params = new URLSearchParams(location.search);
loadLibrary(params.get('id') || '');
