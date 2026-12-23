import { formatTimestamp } from '../lib/transcript.js';

const els = {
  providerBadge: document.getElementById('providerBadge'),
  openPanelBtn: document.getElementById('openPanelBtn'),
  openOptionsBtn: document.getElementById('openOptionsBtn'),
  tabs: Array.from(document.querySelectorAll('.tab')),
  tabCurrent: document.getElementById('tabCurrent'),
  tabLibrary: document.getElementById('tabLibrary'),
  libraryCount: document.getElementById('libraryCount'),
  statusBanner: document.getElementById('statusBanner'),
  videoStatusDot: document.getElementById('videoStatusDot'),
  videoStatusLabel: document.getElementById('videoStatusLabel'),
  videoDuration: document.getElementById('videoDuration'),
  videoTitle: document.getElementById('videoTitle'),
  progressWrap: document.getElementById('progressWrap'),
  progressFill: document.getElementById('progressFill'),
  progressText: document.getElementById('progressText'),
  captionHint: document.getElementById('captionHint'),
  manualTranscript: document.getElementById('manualTranscript'),
  summarizeBtn: document.getElementById('summarizeBtn'),
  showLiveBtn: document.getElementById('showLiveBtn'),
  liveModeToggle: document.getElementById('liveModeToggle'),
  autoDownloadToggle: document.getElementById('autoDownloadToggle'),
  latestCard: document.getElementById('latestCard'),
  latestMode: document.getElementById('latestMode'),
  latestTitle: document.getElementById('latestTitle'),
  latestTldr: document.getElementById('latestTldr'),
  downloadLatestBtn: document.getElementById('downloadLatestBtn'),
  viewLatestBtn: document.getElementById('viewLatestBtn'),
  searchInput: document.getElementById('searchInput'),
  selectAllCheckbox: document.getElementById('selectAllCheckbox'),
  exportBundleBtn: document.getElementById('exportBundleBtn'),
  clearLibraryBtn: document.getElementById('clearLibraryBtn'),
  libraryList: document.getElementById('libraryList'),
  emptyLibrary: document.getElementById('emptyLibrary'),
};

let activeTab = null;
let library = [];
let latestId = '';
let selectedIds = new Set();

function send(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: 'No response from background worker.' });
    });
  });
}

function showBanner(text, kind = 'info') {
  els.statusBanner.textContent = text;
  els.statusBanner.className = `banner${kind === 'error' ? ' error' : kind === 'success' ? ' success' : ''}`;
  if (kind === 'success') {
    setTimeout(() => els.statusBanner.classList.add('hidden'), 4000);
  }
}

function hideBanner() {
  els.statusBanner.classList.add('hidden');
}

function providerLabel(settings) {
  if (!settings) return 'Hybrid Auto';
  const map = {
    auto: 'Hybrid Auto',
    gemini: `Gemini`,
    openai: `OpenAI API`,
    ollama: `Ollama Local`,
    offline: 'Offline Notes',
  };
  return map[settings.provider] || 'Hybrid Auto';
}

function switchTab(name) {
  els.tabs.forEach((t) => {
    const active = t.dataset.tab === name;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  els.tabCurrent.classList.toggle('hidden', name !== 'current');
  els.tabLibrary.classList.toggle('hidden', name !== 'library');
}

function renderLatest() {
  const item = library.find((x) => x.id === latestId) || library[0];
  if (!item) {
    els.latestCard.classList.add('hidden');
    return;
  }
  els.latestCard.classList.remove('hidden');
  els.latestTitle.textContent = item.meta?.title || 'Technical Video Notes';
  els.latestTldr.textContent = item.summaryData?.tldr || '';
  els.latestMode.textContent = item.modeLabel || 'Offline Smart Notes';
  els.downloadLatestBtn.dataset.itemId = item.id;
  els.viewLatestBtn.dataset.itemId = item.id;
}

function updateBulkControls(visibleItems) {
  const visibleSelected = visibleItems.filter((item) => selectedIds.has(item.id)).length;
  els.selectAllCheckbox.checked = visibleItems.length > 0 && visibleSelected === visibleItems.length;
  els.exportBundleBtn.disabled = selectedIds.size === 0;
  els.exportBundleBtn.textContent =
    selectedIds.size > 0 ? `Export ZIP (${selectedIds.size})` : 'Export ZIP';
}

function getFilteredLibrary() {
  const query = els.searchInput.value.trim().toLowerCase();
  return query
    ? library.filter((item) => {
        const hay = `${item.meta?.title || ''} ${item.meta?.channel || ''} ${(item.summaryData?.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(query);
      })
    : library;
}

function renderLibrary() {
  els.libraryCount.textContent = String(library.length);
  const filtered = getFilteredLibrary();

  els.libraryList.textContent = '';
  if (filtered.length === 0) {
    els.emptyLibrary.classList.remove('hidden');
    updateBulkControls([]);
    return;
  }
  els.emptyLibrary.classList.add('hidden');

  for (const item of filtered) {
    const card = document.createElement('div');
    card.className = 'lib-item';

    const head = document.createElement('div');
    head.className = 'lib-item-head';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = selectedIds.has(item.id);
    cb.addEventListener('change', () => {
      if (cb.checked) selectedIds.add(item.id);
      else selectedIds.delete(item.id);
      updateBulkControls(filtered);
    });
    head.appendChild(cb);

    const info = document.createElement('div');
    info.className = 'lib-item-info';

    const title = document.createElement('p');
    title.className = 'lib-item-title';
    title.textContent = item.meta?.title || 'Untitled Video';
    info.appendChild(title);

    const meta = document.createElement('div');
    meta.className = 'lib-item-meta';
    const parts = [];
    if (item.isLive) parts.push('LIVE');
    if (item.meta?.duration) parts.push(formatTimestamp(item.meta.duration));
    if (item.generatedAt) parts.push(item.generatedAt.slice(0, 10));
    if (item.modeLabel) parts.push(item.modeLabel);
    meta.textContent = parts.join(' • ');
    info.appendChild(meta);

    head.appendChild(info);
    card.appendChild(head);

    const actions = document.createElement('div');
    actions.className = 'lib-item-actions';

    const readBtn = document.createElement('button');
    readBtn.className = 'btn btn-secondary btn-sm';
    readBtn.textContent = 'Read';
    readBtn.addEventListener('click', () => openNotesInSidePanel(item.id));
    actions.appendChild(readBtn);

    const zipBtn = document.createElement('button');
    zipBtn.className = 'btn btn-primary btn-sm';
    zipBtn.textContent = 'ZIP';
    zipBtn.addEventListener('click', async () => {
      zipBtn.disabled = true;
      zipBtn.textContent = 'Packing…';
      const res = await send({ type: 'DOWNLOAD_ITEM_ZIP', itemId: item.id });
      zipBtn.disabled = false;
      zipBtn.textContent = res.ok ? '✓ Saved' : 'ZIP';
      if (res.ok) showBanner(`Downloaded ${res.filename}`, 'success');
      else showBanner(res.error || 'ZIP download failed.', 'error');
      setTimeout(() => { zipBtn.textContent = 'ZIP'; }, 2000);
    });
    actions.appendChild(zipBtn);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-ghost btn-sm';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      const res = await send({ type: 'DELETE_ITEM', itemId: item.id });
      if (res.ok) {
        selectedIds.delete(item.id);
        library = res.library || [];
        renderLibrary();
        renderLatest();
      }
    });
    actions.appendChild(delBtn);

    card.appendChild(actions);
    els.libraryList.appendChild(card);
  }

  updateBulkControls(filtered);
}

async function openNotesInSidePanel(itemId) {
  if (itemId) latestId = itemId;
  try {
    if (chrome.sidePanel?.open && activeTab?.id) {
      await send({ type: 'OPEN_SIDE_PANEL', itemId, tabId: activeTab.id });
      window.close();
      return;
    }
  } catch {
    // Fallback below
  }
  chrome.tabs.create({ url: chrome.runtime.getURL(`sidepanel/sidepanel.html${itemId ? `?id=${encodeURIComponent(itemId)}` : ''}`) });
}

async function detectActiveVideo() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tab || null;
  } catch {
    activeTab = null;
  }

  if (!activeTab?.id || /^(?:chrome|edge|about|chrome-extension):/i.test(activeTab.url || '')) {
    els.videoStatusDot.className = 'status-dot warn';
    els.videoStatusLabel.textContent = 'Browser page';
    els.videoTitle.textContent = 'Open a video tab (or paste a transcript below)';
    els.captionHint.textContent = 'Paste a transcript manually anytime to generate a study notes ZIP.';
    return;
  }

  try {
    const state = await new Promise((resolve) => {
      chrome.tabs.sendMessage(activeTab.id, { type: 'GET_PAGE_VIDEO_STATE' }, (res) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(res || null);
      });
    });

    if (state?.hasVideo) {
      const pct = Math.round((state.progress || 0) * 100);
      els.videoStatusDot.className = 'status-dot ready';
      els.videoStatusLabel.textContent = state.isAd ? 'Ad playing' : 'Video detected';
      els.videoDuration.textContent = state.duration ? formatTimestamp(state.duration) : 'LIVE';
      els.videoTitle.textContent = state.title || activeTab.title || 'Technical Video';
      els.progressWrap.classList.remove('hidden');
      els.progressFill.style.width = `${pct}%`;
      els.progressText.textContent = `${pct}%`;
      els.captionHint.textContent =
        state.cachedCaptionCount > 0
          ? `Full captions ready (${state.cachedCaptionCount} lines) — live simple-English notes active.`
          : state.liveCaptionCount > 0
            ? `Captured ${state.liveCaptionCount} live caption lines so far.`
            : 'Play video to start live simple-English notes automatically (turn on CC if needed).';
    } else {
      els.videoStatusDot.className = 'status-dot warn';
      els.videoStatusLabel.textContent = 'No video found';
      els.videoTitle.textContent = activeTab.title || 'No HTML5 video detected on this tab';
      els.progressWrap.classList.add('hidden');
      els.captionHint.textContent = 'Click Summarize after starting a video, or paste a transcript below.';
    }
  } catch {
    els.videoStatusDot.className = 'status-dot warn';
    els.videoStatusLabel.textContent = 'Ready to scan';
    els.videoTitle.textContent = activeTab.title || 'Open tab';
  }
}

async function init() {
  send({ type: 'CLEAR_BADGE' });

  const [settingsRes, libRes] = await Promise.all([
    send({ type: 'GET_SETTINGS' }),
    send({ type: 'GET_LIBRARY' }),
  ]);

  if (settingsRes?.settings) {
    els.providerBadge.textContent = providerLabel(settingsRes.settings);
    els.liveModeToggle.checked = settingsRes.settings.liveModeEnabled !== false;
    els.autoDownloadToggle.checked = Boolean(settingsRes.settings.autoDownloadZip);
  }

  library = Array.isArray(libRes?.library) ? libRes.library : [];
  latestId = libRes?.latestId || '';
  renderLatest();
  renderLibrary();

  await detectActiveVideo();
}

// Event bindings
els.tabs.forEach((tab) => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
});

els.openOptionsBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

els.openPanelBtn.addEventListener('click', () => openNotesInSidePanel(latestId));

els.liveModeToggle.addEventListener('change', async () => {
  await send({
    type: 'SAVE_SETTINGS',
    settings: {
      liveModeEnabled: els.liveModeToggle.checked,
      showLiveNotesPanel: els.liveModeToggle.checked,
    },
  });
  showBanner(
    els.liveModeToggle.checked
      ? 'Live notes enabled — updates continuously while watching.'
      : 'Live notes paused — notes will still generate at video end.',
    'success'
  );
});

els.showLiveBtn.addEventListener('click', async () => {
  if (!activeTab?.id) {
    showBanner('Open a YouTube or course video tab first.', 'error');
    return;
  }
  els.showLiveBtn.disabled = true;
  els.showLiveBtn.textContent = 'Opening…';
  const res = await send({ type: 'OPEN_LIVE_PANEL_TAB', tabId: activeTab.id });
  els.showLiveBtn.disabled = false;
  els.showLiveBtn.textContent = 'Live Panel';
  if (!res?.ok) {
    showBanner(res?.error || 'No active video found on this tab — start playing a video first.', 'error');
  } else {
    showBanner('Live Notes panel updated on the video page!', 'success');
  }
});

els.autoDownloadToggle.addEventListener('change', async () => {
  await send({ type: 'SAVE_SETTINGS', settings: { autoDownloadZip: els.autoDownloadToggle.checked } });
  showBanner(
    els.autoDownloadToggle.checked
      ? 'Auto-download enabled — ZIPs save automatically on video completion.'
      : 'Auto-download disabled — StudyZip will prompt you with a 1-click button.',
    'success'
  );
});

els.summarizeBtn.addEventListener('click', async () => {
  hideBanner();
  const manualTranscript = els.manualTranscript.value.trim();
  if (!activeTab?.id && !manualTranscript) {
    showBanner('Open a video tab or paste a transcript first.', 'error');
    return;
  }

  els.summarizeBtn.disabled = true;
  els.summarizeBtn.textContent = 'Summarizing…';

  const fallbackMeta = manualTranscript
    ? {
        title: activeTab?.title || 'Pasted Technical Notes',
        url: activeTab?.url && /^https?:/i.test(activeTab.url) ? activeTab.url : '',
        siteName: 'Manual Transcript',
        duration: 0,
        description: '',
      }
    : null;

  const res = await send({
    type: 'MANUAL_SUMMARIZE_TAB',
    tabId: activeTab?.id,
    manualTranscript,
    fallbackMeta,
  });

  els.summarizeBtn.disabled = false;
  els.summarizeBtn.textContent = 'Summarize Now';

  if (!res.ok || !res.item) {
    showBanner(res.error || 'Could not summarize this video.', 'error');
    return;
  }

  latestId = res.item.id;
  library = [res.item, ...library.filter((x) => x.id !== res.item.id)];
  renderLatest();
  renderLibrary();

  if (res.item.fallbackReason) {
    showBanner(`Saved offline notes (AI unavailable: ${res.item.fallbackReason.slice(0, 80)})`);
  } else {
    showBanner(`Short notes ready with ${res.item.modeLabel}!`, 'success');
  }
});

els.downloadLatestBtn.addEventListener('click', async () => {
  const id = els.downloadLatestBtn.dataset.itemId;
  if (!id) return;
  els.downloadLatestBtn.disabled = true;
  els.downloadLatestBtn.textContent = 'Packing ZIP…';
  const res = await send({ type: 'DOWNLOAD_ITEM_ZIP', itemId: id });
  els.downloadLatestBtn.disabled = false;
  els.downloadLatestBtn.textContent = res.ok ? '✓ Downloaded' : 'Download ZIP';
  if (res.ok) showBanner(`Saved to Downloads/${res.filename}`, 'success');
  else showBanner(res.error || 'ZIP export failed.', 'error');
  setTimeout(() => { els.downloadLatestBtn.textContent = 'Download ZIP'; }, 2200);
});

els.viewLatestBtn.addEventListener('click', () => {
  openNotesInSidePanel(els.viewLatestBtn.dataset.itemId || latestId);
});

els.searchInput.addEventListener('input', renderLibrary);

els.selectAllCheckbox.addEventListener('change', () => {
  const query = els.searchInput.value.trim().toLowerCase();
  const visible = query
    ? library.filter((item) =>
        `${item.meta?.title || ''} ${item.meta?.channel || ''}`.toLowerCase().includes(query)
      )
    : library;

  if (els.selectAllCheckbox.checked) {
    visible.forEach((item) => selectedIds.add(item.id));
  } else {
    visible.forEach((item) => selectedIds.delete(item.id));
  }
  renderLibrary();
});

els.exportBundleBtn.addEventListener('click', async () => {
  if (selectedIds.size === 0) return;
  els.exportBundleBtn.disabled = true;
  els.exportBundleBtn.textContent = 'Packing…';
  const res = await send({ type: 'DOWNLOAD_BUNDLE_ZIP', itemIds: Array.from(selectedIds) });
  els.exportBundleBtn.disabled = false;
  updateBulkControls(getFilteredLibrary());
  if (res.ok) showBanner(`Bundle saved: Downloads/${res.filename}`, 'success');
  else showBanner(res.error || 'Bundle export failed.', 'error');
});

els.clearLibraryBtn.addEventListener('click', async () => {
  if (library.length === 0) return;
  if (!confirm(`Delete all ${library.length} saved video notes from StudyZip?`)) return;
  await send({ type: 'CLEAR_LIBRARY' });
  library = [];
  latestId = '';
  selectedIds.clear();
  renderLatest();
  renderLibrary();
  showBanner('Library cleared.', 'success');
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.studyzip_library || changes.studyzip_latest_id)) {
    if (changes.studyzip_library) {
      library = Array.isArray(changes.studyzip_library.newValue) ? changes.studyzip_library.newValue : [];
    }
    if (changes.studyzip_latest_id) {
      latestId = changes.studyzip_latest_id.newValue || '';
    }
    renderLatest();
    renderLibrary();
  }
});

init();
