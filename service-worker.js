// StudyZip MV3 Background Service Worker
// Coordinates YouTube MAIN-world inspection, summarization, storage library,
// desktop notifications, completion toasts, and pure-JS ZIP downloads.

import {
  DEFAULT_SETTINGS,
  filterSegmentsUpTo,
  formatTimestamp,
  getVideoKey,
  mergeSettings,
  parseManualTranscript,
  sanitizeFolderPath,
  sanitizeSlug,
  segmentsToPlainText,
} from '../lib/transcript.js';
import { createZip, uint8ToBase64 } from '../lib/zip.js';
import { buildBundleReadme, summarizeVideo, testProviderConnection } from '../lib/summarizer.js';
import { buildFlashcardsCsv, buildPrintableHtml } from '../lib/markdown.js';

const STORAGE_KEYS = {
  SETTINGS: 'studyzip_settings',
  LIBRARY: 'studyzip_library',
  LATEST_ID: 'studyzip_latest_id',
  UNREAD: 'studyzip_unread_count',
};

const MAX_LIBRARY_ITEMS = 100;
const MAX_TRANSCRIPT_CHARS = 150000;
const recentCompletions = new Map(); // videoKey -> timestamp ms
const lastLiveAiRun = new Map(); // videoKey -> { at: ms, segCount: number }
const liveInFlight = new Set(); // videoKey currently running remote AI enrichment

async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return mergeSettings(data[STORAGE_KEYS.SETTINGS]);
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = mergeSettings({ ...current, ...(partial || {}) });
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs.sendMessage(tab.id, { type: 'SETTINGS_UPDATED', settings: next }).catch(() => {});
      }
    }
  } catch {
    // Ignore tabs query restrictions
  }
  return next;
}

async function getLibrary() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.LIBRARY);
  return Array.isArray(data[STORAGE_KEYS.LIBRARY]) ? data[STORAGE_KEYS.LIBRARY] : [];
}

async function saveLibraryItem(item, matchByVideoKey = false) {
  const list = await getLibrary();
  const filtered = list.filter((x) => {
    if (x.id === item.id) return false;
    if (matchByVideoKey && item.videoKey && x.videoKey === item.videoKey) return false;
    return true;
  });
  const next = [item, ...filtered].slice(0, MAX_LIBRARY_ITEMS);
  await chrome.storage.local.set({
    [STORAGE_KEYS.LIBRARY]: next,
    [STORAGE_KEYS.LATEST_ID]: item.id,
  });
  return next;
}

function stableItemId(videoKey, metaTitle) {
  const base = sanitizeSlug(metaTitle || 'video', 26);
  let hash = 0;
  const s = String(videoKey || metaTitle || 'v');
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  return `${base}-${Math.abs(hash).toString(36)}`;
}

async function updateBadge(incrementUnread = false) {
  const data = await chrome.storage.local.get(STORAGE_KEYS.UNREAD);
  const next = incrementUnread ? (Number(data[STORAGE_KEYS.UNREAD]) || 0) + 1 : 0;
  await chrome.storage.local.set({ [STORAGE_KEYS.UNREAD]: next });
  if (next > 0) {
    await chrome.action.setBadgeText({ text: next > 9 ? '9+' : String(next) });
    await chrome.action.setBadgeBackgroundColor({ color: '#4f46e5' });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
}

async function inspectYouTubeMainWorld(tabId, expectedVideoId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [expectedVideoId || ''],
      func: (expectedId) => {
        const parseSec = (raw) => {
          const m = String(raw || '').match(/(?:(\d+):)?(\d{1,2}):(\d{2})/);
          if (!m) return 0;
          return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
        };

        const player = document.getElementById('movie_player');
        let resp = null;
        if (player && typeof player.getPlayerResponse === 'function') {
          try {
            const live = player.getPlayerResponse();
            if (live && live.videoDetails) {
              if (!expectedId || live.videoDetails.videoId === expectedId) {
                resp = live;
              }
            }
          } catch {
            // Fall back to ytInitialPlayerResponse
          }
        }
        if (!resp && window.ytInitialPlayerResponse && window.ytInitialPlayerResponse.videoDetails) {
          if (!expectedId || window.ytInitialPlayerResponse.videoDetails.videoId === expectedId) {
            resp = window.ytInitialPlayerResponse;
          }
        }
        if (!resp) return null;

        const details = resp.videoDetails || {};
        const rawTracks = resp?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        const captionTracks = rawTracks
          .filter((t) => t && t.baseUrl)
          .map((t) => ({
            baseUrl: t.baseUrl,
            languageCode: t.languageCode || '',
            kind: t.kind || '',
            name: t?.name?.simpleText || t?.name?.runs?.map((r) => r.text).join('') || '',
          }));

        // Extract chapter markers from description if available
        const description = details.shortDescription || '';
        const chapters = [];
        for (const line of description.split(/\r?\n/)) {
          const m = line.match(/^\s*[-*•]?\s*(?:\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?)\s*[-–—:)]*\s*(.+?)\s*$/);
          if (!m) continue;
          const title = m[2].replace(/\s*[-–—]\s*$/, '').trim();
          if (title && title.length <= 100) {
            chapters.push({ start: parseSec(m[1]), title });
          }
        }

        return {
          videoId: details.videoId || '',
          title: details.title || '',
          channel: details.author || '',
          duration: Number(details.lengthSeconds) || 0,
          description,
          captionTracks,
          chapters: chapters.length >= 2 ? chapters : [],
        };
      },
    });
    return results?.[0]?.result || null;
  } catch (err) {
    return null;
  }
}

async function fetchExternalText(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS URLs are permitted.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(parsed.toString(), { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function buildItemEntries(item, settings, prefixDir = '') {
  const entries = [];
  const slug = sanitizeSlug(item.meta?.title || 'video-notes');
  const noteName = prefixDir ? `${prefixDir}/notes.md` : `${slug}-notes.md`;
  entries.push({
    name: noteName,
    content: item.markdown || '',
    date: new Date(item.generatedAt || Date.now()),
  });

  const dir = prefixDir ? `${prefixDir}/` : '';
  if (settings.includeTranscriptTxt && item.transcriptText) {
    entries.push({ name: `${dir}transcript.txt`, content: item.transcriptText });
  }
  if (settings.includePrintableHtml) {
    entries.push({
      name: `${dir}notes.html`,
      content: buildPrintableHtml(item.markdown || '', item.meta || {}),
    });
  }
  if (settings.includeFlashcardsCsv && item.summaryData) {
    entries.push({
      name: `${dir}flashcards.csv`,
      content: buildFlashcardsCsv(item.summaryData, item.meta || {}),
    });
  }
  if (settings.includeMetadataJson) {
    entries.push({
      name: `${dir}metadata.json`,
      content: JSON.stringify(
        {
          id: item.id,
          meta: item.meta,
          mode: item.mode,
          modeLabel: item.modeLabel,
          fallbackReason: item.fallbackReason || '',
          generatedAt: item.generatedAt,
          tags: item.summaryData?.tags || [],
        },
        null,
        2
      ),
    });
  }
  return entries;
}

async function triggerZipDownload(entries, zipBaseName) {
  const settings = await getSettings();
  const folder = sanitizeFolderPath(settings.downloadFolder);
  const safeBase = sanitizeSlug(zipBaseName, 72);
  const filename = folder ? `${folder}/${safeBase}.zip` : `${safeBase}.zip`;
  const zipBytes = await createZip(entries);
  const base64 = uint8ToBase64(zipBytes);
  const dataUrl = `data:application/zip;base64,${base64}`;

  const downloadId = await chrome.downloads.download({
    url: dataUrl,
    filename,
    conflictAction: 'uniquify',
    saveAs: false,
  });
  return { ok: true, downloadId, filename, bytes: zipBytes.byteLength };
}

async function downloadItemZip(itemId) {
  const library = await getLibrary();
  const item = library.find((x) => x.id === itemId);
  if (!item) throw new Error('Saved notes not found.');
  const settings = await getSettings();
  const entries = buildItemEntries(item, settings, '');
  const slug = sanitizeSlug(item.meta?.title || 'video-notes', 56);
  const tag = item.isLive
    ? `live-${formatTimestamp(item.watchedSec || 0).replace(/:/g, 'm')}s`
    : 'complete';
  return await triggerZipDownload(entries, `${slug}-${tag}-notes`);
}

async function downloadBundleZip(itemIds) {
  const library = await getLibrary();
  const idSet = new Set(Array.isArray(itemIds) ? itemIds : []);
  const selected = idSet.size > 0 ? library.filter((x) => idSet.has(x.id)) : library;
  if (selected.length === 0) throw new Error('No videos selected for bundle export.');

  const settings = await getSettings();
  const hasExtras = Boolean(
    settings.includeTranscriptTxt ||
      settings.includePrintableHtml ||
      settings.includeFlashcardsCsv ||
      settings.includeMetadataJson
  );

  const entries = [];
  const usedSlugs = new Set();
  const readmeItems = [];

  for (const item of selected) {
    let slug = sanitizeSlug(item.meta?.title || 'video-notes', 56);
    if (usedSlugs.has(slug)) {
      let n = 2;
      while (usedSlugs.has(`${slug}-${n}`)) n += 1;
      slug = `${slug}-${n}`;
    }
    usedSlugs.add(slug);

    if (hasExtras) {
      entries.push(...buildItemEntries(item, settings, slug));
      readmeItems.push({ ...item, zipEntryName: `${slug}/notes.md` });
    } else {
      const fileName = `${slug}-notes.md`;
      entries.push({
        name: fileName,
        content: item.markdown || '',
        date: new Date(item.generatedAt || Date.now()),
      });
      readmeItems.push({ ...item, zipEntryName: fileName });
    }
  }

  entries.unshift({
    name: 'README.md',
    content: buildBundleReadme(readmeItems),
    date: new Date(),
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  return await triggerZipDownload(entries, `studyzip-bundle-${dateTag}`);
}

async function rememberNotification(notificationId, itemId) {
  try {
    const data = await chrome.storage.session.get('studyzip_notif_map');
    const map = data.studyzip_notif_map || {};
    map[notificationId] = itemId;
    await chrome.storage.session.set({ studyzip_notif_map: map });
  } catch {
    // Session storage fallback ignored
  }
}

async function showDesktopNotification(item, autoDownloaded) {
  try {
    const notifId = `studyzip-${item.id}-${Date.now()}`;
    await rememberNotification(notifId, item.id);
    await chrome.notifications.create(notifId, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: autoDownloaded ? 'StudyZip — ZIP Saved!' : 'StudyZip — Notes Ready!',
      message: `${item.meta?.title || 'Video completed'}\n${(item.summaryData?.tldr || 'Short study notes generated.').slice(0, 160)}`,
      buttons: [{ title: autoDownloaded ? 'Download Again' : 'Download ZIP' }],
      priority: 1,
    });
  } catch {
    // Notifications may be disabled by OS/browser
  }
}

function hasRemoteAiConfigured(settings) {
  if (!settings || settings.provider === 'offline') return false;
  if (settings.geminiApiKey?.trim()) return true;
  const openaiLocal = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(
    (settings.openaiBaseUrl || '').trim()
  );
  if (settings.openaiApiKey?.trim() || (openaiLocal && settings.openaiBaseUrl?.trim())) return true;
  if (settings.ollamaEnabled) return true;
  return false;
}

function buildPanelPayload(item, extra = {}) {
  return {
    itemId: item.id,
    videoKey: item.videoKey,
    title: item.meta?.title || 'Technical Video',
    duration: item.meta?.duration || 0,
    watchedSec: item.watchedSec || 0,
    isLive: Boolean(item.isLive),
    liveScope: item.liveScope || 'watched',
    mode: item.mode,
    modeLabel: item.modeLabel,
    fallbackReason: item.fallbackReason || '',
    tldr: item.summaryData?.tldr || '',
    whyItMatters: item.summaryData?.whyItMatters || '',
    keyConcepts: Array.isArray(item.summaryData?.keyConcepts) ? item.summaryData.keyConcepts : [],
    sections: Array.isArray(item.summaryData?.sections) ? item.summaryData.sections : [],
    codeAndCommands: Array.isArray(item.summaryData?.codeAndCommands) ? item.summaryData.codeAndCommands : [],
    takeaways: Array.isArray(item.summaryData?.takeaways) ? item.summaryData.takeaways : [],
    wordCount: item.wordCount || 0,
    captionCount: item.captionCount || 0,
    markdown: item.markdown || '',
    autoDownloaded: Boolean(item.autoDownloaded),
    updatedAt: item.generatedAt,
    ...extra,
  };
}

async function processLiveUpdate(payload, tabId, options = {}) {
  const settings = await getSettings();
  if (!settings.liveModeEnabled && !options.force) {
    return { ok: true, skipped: true };
  }

  const meta = { ...(payload.meta || {}) };
  const videoKey = payload.videoKey || getVideoKey(meta) || `tab:${tabId || Date.now()}`;
  const liveScope = payload.liveScope || settings.liveScope || 'watched';
  const watchedSec = Math.max(0, Number(payload.watchedSec) || 0);
  const allSegments = Array.isArray(payload.segments) ? payload.segments : [];
  const scopedSegments = liveScope === 'full' ? allSegments : filterSegmentsUpTo(allSegments, watchedSec);
  const itemId = stableItemId(videoKey, meta.title);

  // Check if we already have rich AI notes covering the exact same caption count & scope
  const existingLib = await getLibrary();
  const existing = existingLib.find((x) => x.videoKey === videoKey);
  const aiFresh =
    existing &&
    existing.mode !== 'offline' &&
    existing.liveScope === liveScope &&
    (existing.captionCount || 0) >= scopedSegments.length &&
    !options.force;

  let item = existing;
  if (!aiFresh) {
    const summary = await summarizeVideo(
      {
        meta,
        segments: scopedSegments,
        isLive: true,
        watchedSec,
        liveScope,
        localOnly: true,
      },
      settings
    );
    const rawTranscript = segmentsToPlainText(scopedSegments, true).slice(0, MAX_TRANSCRIPT_CHARS);
    item = {
      id: itemId,
      videoKey,
      isLive: true,
      liveScope,
      watchedSec,
      captionCount: scopedSegments.length,
      meta: { ...meta, completedAt: summary.generatedAt },
      markdown: summary.markdown,
      summaryData: summary.summaryData,
      mode: summary.mode,
      modeLabel: summary.modeLabel,
      fallbackReason: '',
      transcriptText: rawTranscript,
      wordCount: rawTranscript ? rawTranscript.split(/\s+/).filter(Boolean).length : 0,
      generatedAt: summary.generatedAt,
      autoDownloaded: false,
    };
    await saveLibraryItem(item, true);
  } else if (existing) {
    // Still bump watchedSec so live progress stays accurate
    existing.watchedSec = watchedSec;
    item = existing;
  }

  const panelState = buildPanelPayload(item, { watchedSec });
  if (tabId) {
    chrome.tabs
      .sendMessage(tabId, { type: 'LIVE_NOTES_UPDATED', state: panelState }, { frameId: 0 })
      .catch(() => {});
  }

  // Optionally kick off periodic remote AI enrichment without blocking live local updates
  const aiIntervalMs = Math.max(30, Number(settings.liveAiIntervalSec) || 90) * 1000;
  const prevAi = lastLiveAiRun.get(videoKey) || { at: 0, segCount: 0 };
  const enoughNew = scopedSegments.length >= prevAi.segCount + 4 || options.forceAi;
  const canRunAi =
    hasRemoteAiConfigured(settings) &&
    scopedSegments.length >= 2 &&
    !liveInFlight.has(videoKey) &&
    (options.forceAi || (Date.now() - prevAi.at >= aiIntervalMs && enoughNew));

  if (canRunAi) {
    liveInFlight.add(videoKey);
    lastLiveAiRun.set(videoKey, { at: Date.now(), segCount: scopedSegments.length });
    summarizeVideo(
      {
        meta,
        segments: scopedSegments,
        isLive: true,
        watchedSec,
        liveScope,
        localOnly: false,
      },
      settings
    )
      .then(async (aiSummary) => {
        if (aiSummary.mode === 'offline') return;
        const rawTranscript = segmentsToPlainText(scopedSegments, true).slice(0, MAX_TRANSCRIPT_CHARS);
        const enriched = {
          id: itemId,
          videoKey,
          isLive: true,
          liveScope,
          watchedSec,
          captionCount: scopedSegments.length,
          meta: { ...meta, completedAt: aiSummary.generatedAt },
          markdown: aiSummary.markdown,
          summaryData: aiSummary.summaryData,
          mode: aiSummary.mode,
          modeLabel: `${aiSummary.modeLabel} • Live`,
          fallbackReason: aiSummary.fallbackReason || '',
          transcriptText: rawTranscript,
          wordCount: rawTranscript ? rawTranscript.split(/\s+/).filter(Boolean).length : 0,
          generatedAt: aiSummary.generatedAt,
          autoDownloaded: false,
        };
        await saveLibraryItem(enriched, true);
        if (tabId) {
          chrome.tabs
            .sendMessage(
              tabId,
              { type: 'LIVE_NOTES_UPDATED', state: buildPanelPayload(enriched) },
              { frameId: 0 }
            )
            .catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => liveInFlight.delete(videoKey));
  }

  return { ok: true, item, panelState };
}

async function processVideoSummary(payload, tabId, options = {}) {
  const settings = await getSettings();
  const meta = { ...(payload.meta || {}) };
  const videoKey = payload.videoKey || getVideoKey(meta) || `tab:${tabId || Date.now()}`;

  if (options.isAuto) {
    const last = recentCompletions.get(videoKey) || 0;
    if (Date.now() - last < 20000) {
      return { ok: true, skipped: true };
    }
    recentCompletions.set(videoKey, Date.now());
  }

  if (options.isAuto && tabId && settings.showCompletionToast) {
    chrome.tabs
      .sendMessage(
        tabId,
        {
          type: 'SHOW_TOAST',
          state: { status: 'loading', title: meta.title || 'Technical Video' },
        },
        { frameId: 0 }
      )
      .catch(() => {});
  }

  const segments =
    typeof options.manualTranscript === 'string' && options.manualTranscript.trim().length > 0
      ? parseManualTranscript(options.manualTranscript)
      : Array.isArray(payload.segments)
        ? payload.segments
        : [];

  if (typeof options.manualTranscript === 'string' && options.manualTranscript.trim().length > 0) {
    meta.transcriptSource = 'Pasted transcript';
  }

  const summary = await summarizeVideo(
    { meta, segments, isLive: false, watchedSec: meta.duration || 0, localOnly: false },
    settings
  );
  const rawTranscript = segmentsToPlainText(segments, true).slice(0, MAX_TRANSCRIPT_CHARS);
  const itemId = stableItemId(videoKey, meta.title);

  const item = {
    id: itemId,
    videoKey,
    isLive: false,
    liveScope: 'full',
    watchedSec: meta.duration || 0,
    captionCount: segments.length,
    meta: {
      ...meta,
      completedAt: summary.generatedAt,
    },
    markdown: summary.markdown,
    summaryData: summary.summaryData,
    mode: summary.mode,
    modeLabel: summary.modeLabel,
    fallbackReason: summary.fallbackReason || '',
    transcriptText: rawTranscript,
    wordCount: rawTranscript ? rawTranscript.split(/\s+/).filter(Boolean).length : 0,
    generatedAt: summary.generatedAt,
    autoDownloaded: false,
  };

  if (settings.autoDownloadZip && options.isAuto) {
    try {
      await triggerZipDownload(buildItemEntries(item, settings, ''), `${sanitizeSlug(meta.title || 'video-notes', 56)}-complete-notes`);
      item.autoDownloaded = true;
    } catch {
      item.autoDownloaded = false;
    }
  }

  await saveLibraryItem(item, true);
  if (options.isAuto) {
    await updateBadge(true);
  }

  if (tabId) {
    chrome.tabs
      .sendMessage(tabId, { type: 'LIVE_NOTES_UPDATED', state: buildPanelPayload(item) }, { frameId: 0 })
      .catch(() => {});
  }

  if (options.isAuto && tabId && settings.showCompletionToast) {
    chrome.tabs
      .sendMessage(
        tabId,
        {
          type: 'SHOW_TOAST',
          state: {
            status: 'ready',
            itemId: item.id,
            title: item.meta.title,
            tldr: item.summaryData?.tldr || '',
            modeLabel: item.modeLabel,
            fallbackReason: item.fallbackReason,
            autoDownloaded: item.autoDownloaded,
            markdown: item.markdown,
          },
        },
        { frameId: 0 }
      )
      .catch(() => {});
  }

  if (options.isAuto && settings.showDesktopNotification) {
    await showDesktopNotification(item, item.autoDownloaded);
  }

  return { ok: true, item };
}

async function extractBestPayloadFromTab(tabId) {
  // Query frames silently so non-video frames stay quiet and the active video frame replies.
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: 'EXTRACT_VIDEO_PAYLOAD' });
    if (res?.ok && res.payload) return res.payload;
  } catch {
    // Content script may need to be injected (e.g., tab opened before extension install)
  }

  // Attempt dynamic injection into tab when content script isn't present yet
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ['content/content.js'],
  });
  await new Promise((r) => setTimeout(r, 250));
  const retryRes = await chrome.tabs.sendMessage(tabId, { type: 'EXTRACT_VIDEO_PAYLOAD' });
  if (retryRes?.ok && retryRes.payload) return retryRes.payload;
  throw new Error(retryRes?.error || 'Could not detect a video on this tab. Play the video or paste a transcript below.');
}

// Notification click handlers
async function handleNotificationAction(notificationId) {
  try {
    const data = await chrome.storage.session.get('studyzip_notif_map');
    const itemId = data?.studyzip_notif_map?.[notificationId];
    if (itemId) {
      await downloadItemZip(itemId);
      chrome.notifications.clear(notificationId);
    }
  } catch {
    // Ignore
  }
}

chrome.notifications.onButtonClicked.addListener((notificationId) => {
  handleNotificationAction(notificationId);
});
chrome.notifications.onClicked.addListener((notificationId) => {
  handleNotificationAction(notificationId);
});

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  if (!existing[STORAGE_KEYS.SETTINGS]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: DEFAULT_SETTINGS });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  const handle = async () => {
    switch (msg.type) {
      case 'GET_SETTINGS': {
        return { ok: true, settings: await getSettings() };
      }
      case 'SAVE_SETTINGS': {
        return { ok: true, settings: await saveSettings(msg.settings) };
      }
      case 'TEST_PROVIDER': {
        return await testProviderConnection(msg.settings || (await getSettings()));
      }
      case 'GET_YT_PLAYER_DATA': {
        const tabId = sender?.tab?.id;
        if (!tabId) return { ok: false, error: 'Missing tab ID' };
        const data = await inspectYouTubeMainWorld(tabId, msg.expectedVideoId);
        return { ok: Boolean(data), data };
      }
      case 'FETCH_TEXT_URL': {
        const text = await fetchExternalText(msg.url);
        return { ok: true, text };
      }
      case 'LIVE_UPDATE': {
        return await processLiveUpdate(msg.payload || {}, sender?.tab?.id, {
          force: Boolean(msg.force),
          forceAi: Boolean(msg.forceAi),
        });
      }
      case 'OPEN_LIVE_PANEL_TAB': {
        const tabId = msg.tabId;
        if (!tabId) return { ok: false, error: 'Missing tab ID.' };
        try {
          const res = await chrome.tabs.sendMessage(tabId, { type: 'FORCE_LIVE_REFRESH' });
          if (res?.ok) return { ok: true };
        } catch {
          // Content script may not be loaded on a pre-existing tab
        }
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          files: ['content/content.js'],
        });
        await new Promise((r) => setTimeout(r, 300));
        const retry = await chrome.tabs.sendMessage(tabId, { type: 'FORCE_LIVE_REFRESH' });
        return retry?.ok ? { ok: true } : { ok: false, error: 'No active video found on this tab.' };
      }
      case 'VIDEO_COMPLETED': {
        return await processVideoSummary(msg.payload || {}, sender?.tab?.id, { isAuto: true });
      }
      case 'MANUAL_SUMMARIZE_TAB': {
        const tabId = msg.tabId;
        if (msg.manualTranscript && msg.manualTranscript.trim().length > 0 && msg.fallbackMeta) {
          return await processVideoSummary(
            { meta: msg.fallbackMeta, segments: [] },
            tabId,
            { isAuto: false, manualTranscript: msg.manualTranscript }
          );
        }
        const payload = await extractBestPayloadFromTab(tabId);
        return await processVideoSummary(payload, tabId, {
          isAuto: false,
          manualTranscript: msg.manualTranscript || '',
        });
      }
      case 'DOWNLOAD_ITEM_ZIP': {
        return await downloadItemZip(msg.itemId);
      }
      case 'DOWNLOAD_BUNDLE_ZIP': {
        return await downloadBundleZip(msg.itemIds);
      }
      case 'GET_LIBRARY': {
        const library = await getLibrary();
        const extra = await chrome.storage.local.get(STORAGE_KEYS.LATEST_ID);
        return { ok: true, library, latestId: extra[STORAGE_KEYS.LATEST_ID] || '' };
      }
      case 'UPDATE_ITEM_MARKDOWN': {
        const list = await getLibrary();
        const target = list.find((x) => x.id === msg.itemId);
        if (!target) return { ok: false, error: 'Item not found.' };
        target.markdown = String(msg.markdown || '');
        await chrome.storage.local.set({ [STORAGE_KEYS.LIBRARY]: list });
        return { ok: true, item: target };
      }
      case 'DELETE_ITEM': {
        const list = await getLibrary();
        const next = list.filter((x) => x.id !== msg.itemId);
        await chrome.storage.local.set({ [STORAGE_KEYS.LIBRARY]: next });
        return { ok: true, library: next };
      }
      case 'CLEAR_LIBRARY': {
        await chrome.storage.local.set({ [STORAGE_KEYS.LIBRARY]: [], [STORAGE_KEYS.LATEST_ID]: '' });
        return { ok: true };
      }
      case 'CLEAR_BADGE': {
        await updateBadge(false);
        return { ok: true };
      }
      case 'OPEN_SIDE_PANEL': {
        if (msg.itemId) {
          await chrome.storage.local.set({ [STORAGE_KEYS.LATEST_ID]: msg.itemId });
        }
        const tabId = msg.tabId || sender?.tab?.id;
        if (chrome.sidePanel?.open && tabId) {
          await chrome.sidePanel.open({ tabId });
          return { ok: true };
        }
        return { ok: false, error: 'Side panel unavailable.' };
      }
      default:
        return { ok: false, error: `Unknown message type: ${msg.type}` };
    }
  };

  handle()
    .then((result) => sendResponse(result))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));

  return true;
});
