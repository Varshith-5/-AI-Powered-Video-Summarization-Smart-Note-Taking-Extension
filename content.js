// StudyZip Content Script v2.0
// Monitors YouTube & generic HTML5 <video> elements, captures transcripts/captions continuously,
// pushes live updates while watching, detects video completion, and renders an isolated
// Shadow-DOM Live Simple-English Notes Panel + Completion Toast in the top frame.

(() => {
  if (window.__studyZipLoaded) return;
  window.__studyZipLoaded = true;

  const IS_TOP_FRAME = (() => {
    try {
      return window.self === window.top;
    } catch {
      return false;
    }
  })();

  const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  };

  let settings = {
    liveModeEnabled: true,
    showLiveNotesPanel: true,
    liveScope: 'watched',
    liveUpdateIntervalSec: 12,
    autoSummarizeOnEnd: true,
    completionThreshold: 0.95,
    minVideoDurationSec: 30,
    showCompletionToast: true,
  };

  let activeVideo = null;
  let boundVideoListeners = null;
  let activeUrl = location.href;
  let activeVideoKey = '';
  let liveSegments = [];
  let cachedPayload = null;
  let cachedPayloadKey = '';
  let lastPayloadAttemptAt = 0;
  let lastLivePushAt = 0;
  let lastLiveTimeSec = -999;
  let lastLiveSegCount = 0;
  let liveBootSent = false;
  let completedKeys = new Set();
  let completionTimer = null;
  let ytCaptionObserver = null;
  let trackedTextTracks = new WeakSet();
  let lastYtCaptionText = '';

  // UI state (top frame only)
  let liveHost = null;
  let liveShadow = null;
  let livePanelExpanded = true;
  let livePanelDismissed = false;
  let liveScopeOverride = '';
  let lastPanelState = null;

  let toastHost = null;
  let toastShadow = null;
  let currentToastState = null;

  function isYouTubeHost() {
    return /(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|youtu\.be)$/i.test(location.hostname);
  }

  function extractYouTubeVideoId(url) {
    try {
      const u = new URL(url);
      if (u.hostname === 'youtu.be') return u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      const v = u.searchParams.get('v');
      if (v) return v;
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      return m ? m[1] : '';
    } catch {
      return '';
    }
  }

  function decodeEntities(str) {
    return String(str || '')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name.toLowerCase()] ?? full);
  }

  function cleanCaption(text) {
    return decodeEntities(String(text || ''))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\[(?:music|applause|laughter|inaudible|silence|cheering|groans|sighs)\]/gi, ' ')
      .replace(/♪+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseTimestampSec(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
    const m = String(raw || '').trim().replace(',', '.').match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
    if (!m) return 0;
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  }

  function formatTs(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }

  function parseJson3(json) {
    const events = json && Array.isArray(json.events) ? json.events : [];
    const out = [];
    for (const ev of events) {
      if (!ev || !Array.isArray(ev.segs)) continue;
      const text = cleanCaption(ev.segs.map((s) => s.utf8 || '').join(''));
      if (!text) continue;
      out.push({
        start: (Number(ev.tStartMs) || 0) / 1000,
        duration: (Number(ev.dDurationMs) || 0) / 1000,
        text,
      });
    }
    return out;
  }

  function parseXmlCaptions(xml) {
    if (!xml || typeof xml !== 'string') return [];
    const out = [];
    const reText = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    let m;
    while ((m = reText.exec(xml)) !== null) {
      const attrs = m[1];
      const text = cleanCaption(m[2]);
      if (!text) continue;
      const s = attrs.match(/\bstart="([^"]+)"/i);
      const d = attrs.match(/\bdur="([^"]+)"/i);
      out.push({ start: s ? parseFloat(s[1]) : 0, duration: d ? parseFloat(d[1]) : 0, text });
    }
    if (out.length > 0) return out;
    const reP = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    while ((m = reP.exec(xml)) !== null) {
      const attrs = m[1];
      const text = cleanCaption(m[2]);
      if (!text) continue;
      const t = attrs.match(/\bt="([^"]+)"/i);
      const d = attrs.match(/\bd="([^"]+)"/i);
      if (!t) continue;
      out.push({ start: parseFloat(t[1]) / 1000, duration: d ? parseFloat(d[1]) / 1000 : 0, text });
    }
    return out;
  }

  function parseVttSrt(raw) {
    if (!raw || typeof raw !== 'string') return [];
    const blocks = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
    const out = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) continue;
      if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
      const tIdx = lines.findIndex((l) => l.includes('-->'));
      if (tIdx === -1) continue;
      const parts = lines[tIdx].split('-->');
      if (parts.length < 2) continue;
      const start = parseTimestampSec(parts[0].trim().split(/\s+/)[0]);
      const end = parseTimestampSec(parts[1].trim().split(/\s+/)[0]);
      const text = cleanCaption(lines.slice(tIdx + 1).join(' '));
      if (text) out.push({ start, duration: Math.max(0, end - start), text });
    }
    return out;
  }

  function safeSendMessage(msg) {
    return new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.id) {
          resolve(null);
          return;
        }
        chrome.runtime.sendMessage(msg, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response ?? null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function recordLiveSegment(startSec, text) {
    const cleaned = cleanCaption(text);
    if (!cleaned || cleaned.length < 2) return;
    const prev = liveSegments[liveSegments.length - 1];
    if (prev) {
      if (prev.text.toLowerCase() === cleaned.toLowerCase()) return;
      if (
        Math.abs(startSec - prev.start) < 12 &&
        cleaned.toLowerCase().startsWith(prev.text.toLowerCase())
      ) {
        prev.text = cleaned;
        return;
      }
      if (
        Math.abs(startSec - prev.start) < 8 &&
        prev.text.toLowerCase().endsWith(cleaned.toLowerCase())
      ) {
        return;
      }
    }
    liveSegments.push({ start: Math.max(0, Number(startSec) || 0), duration: 0, text: cleaned });
    if (liveSegments.length > 6000) liveSegments.shift();
  }

  function isYouTubeAdPlaying() {
    if (!isYouTubeHost()) return false;
    const player = document.getElementById('movie_player');
    if (!player) return false;
    return player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
  }

  function computeVideoKey(videoEl) {
    if (isYouTubeHost()) {
      const id = extractYouTubeVideoId(location.href);
      if (id) return `yt:${id}`;
    }
    const src = videoEl?.currentSrc || videoEl?.getAttribute('src') || '';
    const base = `${location.origin}${location.pathname}${location.search}`;
    if (src && !src.startsWith('blob:') && src.length < 200) {
      return `${base}#${src}`;
    }
    return base;
  }

  function findBestVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (videos.length === 0) return null;
    let best = null;
    let bestScore = -1;
    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (rect.width < 180 || rect.height < 100) continue;
      const isPlaying = !v.paused && !v.ended ? 1.5 : 1;
      const hasDur = Number.isFinite(v.duration) && v.duration >= 10 ? 1.3 : 0.8;
      const score = area * isPlaying * hasDur;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  function resetVideoState(newKey) {
    activeVideoKey = newKey;
    liveSegments = [];
    lastYtCaptionText = '';
    cachedPayload = null;
    cachedPayloadKey = '';
    lastPayloadAttemptAt = 0;
    lastLivePushAt = 0;
    lastLiveTimeSec = -999;
    lastLiveSegCount = 0;
    liveBootSent = false;
    livePanelDismissed = false;
    liveScopeOverride = '';
    lastPanelState = null;
    if (toastHost && toastHost.parentElement) dismissToast();
  }

  function attachTextTrackListeners(videoEl) {
    try {
      const tracks = videoEl.textTracks;
      if (!tracks) return;
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        if (!track || (track.kind !== 'subtitles' && track.kind !== 'captions')) continue;
        if (trackedTextTracks.has(track)) continue;
        trackedTextTracks.add(track);
        track.addEventListener('cuechange', () => {
          try {
            const active = track.activeCues;
            if (!active) return;
            for (let j = 0; j < active.length; j++) {
              const cue = active[j];
              if (cue && cue.text) {
                recordLiveSegment(cue.startTime ?? videoEl.currentTime ?? 0, cue.text);
              }
            }
          } catch {
            // Ignore cross-origin track errors
          }
        });
      }
    } catch {
      // Ignore if textTracks inaccessible
    }
  }

  function startYouTubeCaptionObserver() {
    if (!isYouTubeHost() || ytCaptionObserver) return;
    ytCaptionObserver = new MutationObserver(() => {
      if (isYouTubeAdPlaying()) return;
      const segs = document.querySelectorAll('.ytp-caption-segment');
      if (!segs || segs.length === 0) return;
      const combined = Array.from(segs)
        .map((el) => el.textContent || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!combined || combined === lastYtCaptionText) return;
      lastYtCaptionText = combined;
      recordLiveSegment(activeVideo?.currentTime || 0, combined);
    });
    ytCaptionObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function pickBestYouTubeCaptionTrack(tracks) {
    if (!Array.isArray(tracks) || tracks.length === 0) return null;
    const isEn = (t) => String(t.languageCode || '').toLowerCase().startsWith('en');
    return (
      tracks.find((t) => isEn(t) && t.kind !== 'asr') ||
      tracks.find((t) => isEn(t)) ||
      tracks.find((t) => t.kind !== 'asr') ||
      tracks[0]
    );
  }

  async function fetchYouTubeTrack(baseUrl) {
    if (!baseUrl) return [];
    const attempts = [];
    try {
      const jsonUrl = new URL(baseUrl);
      jsonUrl.searchParams.set('fmt', 'json3');
      attempts.push({ url: jsonUrl.toString(), kind: 'json3' });
    } catch {
      attempts.push({ url: `${baseUrl}&fmt=json3`, kind: 'json3' });
    }
    attempts.push({ url: baseUrl, kind: 'xml' });

    for (const attempt of attempts) {
      try {
        const res = await fetch(attempt.url, { credentials: 'include' });
        if (!res.ok) continue;
        const text = await res.text();
        if (!text || text.trim().length < 5) continue;
        if (attempt.kind === 'json3' && text.trim().startsWith('{')) {
          const segs = parseJson3(JSON.parse(text));
          if (segs.length > 0) return segs;
        }
        const xmlSegs = parseXmlCaptions(text);
        if (xmlSegs.length > 0) return xmlSegs;
      } catch {
        // Try next format
      }
    }
    return [];
  }

  function scrapeYouTubeTranscriptPanel() {
    const nodes = document.querySelectorAll('ytd-transcript-segment-renderer');
    if (!nodes || nodes.length === 0) return [];
    const segs = [];
    for (const node of nodes) {
      const tsEl = node.querySelector('.segment-timestamp');
      const txtEl = node.querySelector('.segment-text');
      const text = cleanCaption(txtEl?.textContent || '');
      if (!text) continue;
      segs.push({
        start: parseTimestampSec(tsEl?.textContent || '0:00'),
        duration: 0,
        text,
      });
    }
    return segs;
  }

  function scrapeYouTubeChaptersFromDom() {
    const items = document.querySelectorAll('ytd-macro-markers-list-item-renderer');
    const chapters = [];
    for (const item of items) {
      const title = (item.querySelector('#details h4, #details #title')?.textContent || '').trim();
      const time = (item.querySelector('#time')?.textContent || '').trim();
      if (!title || !time) continue;
      chapters.push({ start: parseTimestampSec(time), title });
    }
    return chapters.length >= 2 ? chapters : [];
  }

  async function extractHtml5Captions(videoEl) {
    if (videoEl?.textTracks) {
      let bestCues = [];
      let bestLabel = '';
      for (let i = 0; i < videoEl.textTracks.length; i++) {
        const track = videoEl.textTracks[i];
        if (!track || (track.kind !== 'subtitles' && track.kind !== 'captions')) continue;
        try {
          if (track.cues && track.cues.length > 0) {
            const list = [];
            for (let j = 0; j < track.cues.length; j++) {
              const cue = track.cues[j];
              const text = cleanCaption(cue?.text || '');
              if (text) {
                list.push({
                  start: cue.startTime || 0,
                  duration: Math.max(0, (cue.endTime || 0) - (cue.startTime || 0)),
                  text,
                });
              }
            }
            const isEn = String(track.language || '').toLowerCase().startsWith('en');
            if (list.length > bestCues.length || (isEn && list.length > 0 && !bestLabel.toLowerCase().startsWith('en'))) {
              bestCues = list;
              bestLabel = track.language || track.label || 'captions';
            }
          }
        } catch {
          // Cross-origin cues may throw
        }
      }
      if (bestCues.length > 0) {
        return { segments: bestCues, source: `HTML5 TextTrack (${bestLabel || 'CC'})` };
      }
    }

    const trackEls = Array.from(videoEl?.querySelectorAll('track[src]') || []);
    trackEls.sort((a, b) => {
      const aEn = String(a.srclang || '').toLowerCase().startsWith('en') ? 0 : 1;
      const bEn = String(b.srclang || '').toLowerCase().startsWith('en') ? 0 : 1;
      return aEn - bEn;
    });
    for (const el of trackEls) {
      const kind = String(el.kind || 'subtitles').toLowerCase();
      if (kind !== 'subtitles' && kind !== 'captions') continue;
      let rawUrl = el.src || el.getAttribute('src') || '';
      if (!rawUrl) continue;
      try {
        rawUrl = new URL(rawUrl, location.href).toString();
      } catch {
        continue;
      }
      let text = '';
      try {
        const res = await fetch(rawUrl);
        if (res.ok) text = await res.text();
      } catch {
        const bgRes = await safeSendMessage({ type: 'FETCH_TEXT_URL', url: rawUrl });
        if (bgRes?.ok && bgRes.text) text = bgRes.text;
      }
      if (text) {
        const parsed = parseVttSrt(text);
        if (parsed.length > 0) {
          return { segments: parsed, source: `Subtitle track (${el.srclang || el.label || 'VTT'})` };
        }
      }
    }

    return { segments: [], source: '' };
  }

  function getGenericMeta(videoEl) {
    const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
    const h1Title = document.querySelector('main h1, article h1, h1')?.textContent;
    const rawTitle = (ogTitle || h1Title || document.title || 'Technical Video').trim();
    const siteName =
      document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')?.trim() ||
      location.hostname.replace(/^www\./, '');
    const channel =
      document.querySelector('meta[name="author"]')?.getAttribute('content')?.trim() ||
      document.querySelector('[data-purpose="instructor-name-top"], .instructor-name')?.textContent?.trim() ||
      '';
    const description =
      document.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() ||
      document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ||
      '';

    return {
      title: rawTitle.slice(0, 180),
      channel: channel.slice(0, 100),
      siteName: siteName.slice(0, 80),
      url: location.href,
      videoId: '',
      duration: Number.isFinite(videoEl?.duration) ? Math.floor(videoEl.duration) : 0,
      description: description.slice(0, 6000),
      chapters: [],
    };
  }

  async function extractVideoPayload(videoEl = activeVideo, allowCache = true) {
    const targetVideo = videoEl || findBestVideo();
    const currentKey = computeVideoKey(targetVideo);

    if (allowCache && cachedPayload && cachedPayloadKey === currentKey && cachedPayload.segments?.length > 0) {
      // Keep duration up to date if initially 0
      if (!cachedPayload.meta.duration && Number.isFinite(targetVideo?.duration) && targetVideo.duration > 0) {
        cachedPayload.meta.duration = Math.floor(targetVideo.duration);
      }
      return cachedPayload;
    }

    let meta = getGenericMeta(targetVideo);
    let segments = [];
    let transcriptSource = '';

    if (isYouTubeHost()) {
      const urlVideoId = extractYouTubeVideoId(location.href);
      const ytData = await safeSendMessage({ type: 'GET_YT_PLAYER_DATA', expectedVideoId: urlVideoId });

      if (ytData && ytData.ok && ytData.data) {
        const d = ytData.data;
        meta = {
          title: (d.title || document.querySelector('ytd-watch-metadata h1 yt-formatted-string')?.textContent || meta.title)
            .replace(/\s*-\s*YouTube$/i, '')
            .trim(),
          channel: d.channel || document.querySelector('ytd-channel-name a')?.textContent?.trim() || '',
          siteName: 'YouTube',
          url: urlVideoId ? `https://www.youtube.com/watch?v=${urlVideoId}` : location.href,
          videoId: d.videoId || urlVideoId,
          duration: Number(d.duration) || meta.duration,
          description: d.description || meta.description,
          chapters: Array.isArray(d.chapters) && d.chapters.length >= 2 ? d.chapters : scrapeYouTubeChaptersFromDom(),
        };

        const bestTrack = pickBestYouTubeCaptionTrack(d.captionTracks);
        if (bestTrack?.baseUrl) {
          const fetched = await fetchYouTubeTrack(bestTrack.baseUrl);
          if (fetched.length > 0) {
            segments = fetched;
            transcriptSource = `YouTube captions (${bestTrack.languageCode || 'CC'}${bestTrack.kind === 'asr' ? ' auto' : ''})`;
          }
        }
      } else {
        meta.siteName = 'YouTube';
        meta.videoId = urlVideoId;
        meta.title = (document.querySelector('ytd-watch-metadata h1 yt-formatted-string')?.textContent || meta.title)
          .replace(/\s*-\s*YouTube$/i, '')
          .trim();
        meta.chapters = scrapeYouTubeChaptersFromDom();
      }

      if (segments.length === 0) {
        const panelSegs = scrapeYouTubeTranscriptPanel();
        if (panelSegs.length > 0) {
          segments = panelSegs;
          transcriptSource = 'YouTube transcript panel';
        }
      }
    }

    if (segments.length === 0 && targetVideo) {
      const html5 = await extractHtml5Captions(targetVideo);
      if (html5.segments.length > 0) {
        segments = html5.segments;
        transcriptSource = html5.source;
      }
    }

    if (segments.length === 0 && liveSegments.length > 0) {
      segments = [...liveSegments];
      transcriptSource = 'Live captured captions';
    }

    meta.transcriptSource = transcriptSource || (meta.description ? 'Video description only' : 'Metadata only');
    meta.completedAt = new Date().toISOString();

    const payload = { meta, segments };
    if (segments.length > 0 && transcriptSource !== 'Live captured captions') {
      cachedPayload = payload;
      cachedPayloadKey = currentKey;
    }
    return payload;
  }

  async function pushLiveUpdate(videoEl, options = {}) {
    if (!videoEl || isYouTubeAdPlaying()) return;
    if (!settings.liveModeEnabled && !options.force) return;
    const duration = Number(videoEl.duration) || 0;
    if (!options.force && duration > 0 && duration < (Number(settings.minVideoDurationSec) || 30)) return;

    const key = computeVideoKey(videoEl);
    if (!key) return;
    if (completedKeys.has(key) && !options.force) return;

    const now = Date.now();
    const intervalMs = Math.max(6, Number(settings.liveUpdateIntervalSec) || 12) * 1000;
    const curSec = Math.floor(Number(videoEl.currentTime) || 0);
    const jumped = Math.abs(curSec - lastLiveTimeSec) >= 15;
    const newLiveLines = liveSegments.length >= lastLiveSegCount + 4;

    if (!options.force) {
      if (videoEl.paused && !jumped && liveBootSent) return;
      if (liveBootSent && !jumped && !newLiveLines && now - lastLivePushAt < intervalMs) return;
    }

    lastLivePushAt = now;
    lastLiveTimeSec = curSec;
    liveBootSent = true;

    // Refresh cached full payload at most every 25s when full captions haven't been obtained yet
    const shouldRefreshPayload =
      options.force ||
      !cachedPayload ||
      cachedPayloadKey !== key ||
      (cachedPayload.segments?.length === 0 && now - lastPayloadAttemptAt > 25000);

    let payload;
    if (shouldRefreshPayload) {
      lastPayloadAttemptAt = now;
      payload = await extractVideoPayload(videoEl, true);
    } else {
      payload = cachedPayload;
    }

    // Always prefer live-captured captions if cached payload had none (and check YouTube transcript panel)
    let segments = payload.segments || [];
    if (segments.length === 0 && isYouTubeHost()) {
      const panelSegs = scrapeYouTubeTranscriptPanel();
      if (panelSegs.length > 0) {
        segments = panelSegs;
        payload.meta.transcriptSource = 'YouTube transcript panel';
      }
    }
    if (segments.length === 0 && liveSegments.length > 0) {
      segments = [...liveSegments];
      payload.meta.transcriptSource = 'Live captured captions';
    }
    lastLiveSegCount = liveSegments.length;

    const effectiveScope = liveScopeOverride || settings.liveScope || 'watched';
    await safeSendMessage({
      type: 'LIVE_UPDATE',
      force: Boolean(options.force),
      forceAi: Boolean(options.forceAi),
      payload: {
        meta: {
          ...payload.meta,
          duration: duration > 0 ? Math.floor(duration) : payload.meta.duration,
        },
        segments,
        videoKey: key,
        watchedSec: curSec,
        liveScope: effectiveScope,
      },
    });
  }

  function triggerCompletion(videoEl, reason) {
    if (!settings.autoSummarizeOnEnd) return;
    if (isYouTubeAdPlaying()) return;
    const duration = Number(videoEl?.duration) || 0;
    if (duration < (Number(settings.minVideoDurationSec) || 30)) return;

    const key = computeVideoKey(videoEl);
    if (!key || completedKeys.has(key)) return;
    completedKeys.add(key);

    if (completionTimer) clearTimeout(completionTimer);
    completionTimer = setTimeout(async () => {
      const payload = await extractVideoPayload(videoEl, true);
      payload.triggerReason = reason;
      payload.videoKey = key;
      await safeSendMessage({ type: 'VIDEO_COMPLETED', payload });
    }, 450);
  }

  function unbindCurrentVideo() {
    if (activeVideo && boundVideoListeners) {
      activeVideo.removeEventListener('ended', boundVideoListeners.onEnded);
      activeVideo.removeEventListener('timeupdate', boundVideoListeners.onTimeUpdate);
      activeVideo.removeEventListener('loadedmetadata', boundVideoListeners.onMeta);
      activeVideo.removeEventListener('play', boundVideoListeners.onPlay);
      activeVideo.removeEventListener('seeked', boundVideoListeners.onSeeked);
      activeVideo.removeEventListener('pause', boundVideoListeners.onPause);
    }
    activeVideo = null;
    boundVideoListeners = null;
  }

  function bindVideo(videoEl) {
    if (!videoEl || videoEl === activeVideo) return;
    unbindCurrentVideo();
    activeVideo = videoEl;

    const nextKey = computeVideoKey(videoEl);
    if (nextKey !== activeVideoKey) {
      resetVideoState(nextKey);
    }

    attachTextTrackListeners(videoEl);
    if (isYouTubeHost()) startYouTubeCaptionObserver();

    const onEnded = () => triggerCompletion(videoEl, 'ended');
    const onPlay = () => {
      attachTextTrackListeners(videoEl);
      if (settings.liveModeEnabled && !liveBootSent) {
        setTimeout(() => pushLiveUpdate(videoEl), 1200);
      }
    };
    const onSeeked = () => {
      if (settings.liveModeEnabled && !isYouTubeAdPlaying()) {
        pushLiveUpdate(videoEl);
      }
    };
    const onPause = () => {
      if (settings.liveModeEnabled && liveSegments.length > lastLiveSegCount && !isYouTubeAdPlaying()) {
        pushLiveUpdate(videoEl);
      }
    };
    const onTimeUpdate = () => {
      attachTextTrackListeners(videoEl);
      const dur = Number(videoEl.duration) || 0;
      const cur = Number(videoEl.currentTime) || 0;
      if (dur > 0 && dur < (Number(settings.minVideoDurationSec) || 30)) return;
      const threshold = Math.min(1, Math.max(0.8, Number(settings.completionThreshold) || 0.95));
      if (dur > 0 && cur / dur >= threshold) {
        triggerCompletion(videoEl, 'threshold');
      } else if (settings.liveModeEnabled && !videoEl.paused) {
        pushLiveUpdate(videoEl);
      }
    };
    const onMeta = () => {
      attachTextTrackListeners(videoEl);
      const updatedKey = computeVideoKey(videoEl);
      if (updatedKey && updatedKey !== activeVideoKey) {
        resetVideoState(updatedKey);
      }
    };

    videoEl.addEventListener('ended', onEnded);
    videoEl.addEventListener('timeupdate', onTimeUpdate);
    videoEl.addEventListener('loadedmetadata', onMeta);
    videoEl.addEventListener('play', onPlay);
    videoEl.addEventListener('seeked', onSeeked);
    videoEl.addEventListener('pause', onPause);
    boundVideoListeners = { onEnded, onTimeUpdate, onMeta, onPlay, onSeeked, onPause };

    if (!videoEl.paused && settings.liveModeEnabled) {
      setTimeout(() => pushLiveUpdate(videoEl), 1400);
    }
  }

  function scanForVideo() {
    if (location.href !== activeUrl) {
      activeUrl = location.href;
      const nextKey = computeVideoKey(activeVideo);
      if (nextKey !== activeVideoKey) {
        resetVideoState(nextKey);
      }
    }
    const candidate = findBestVideo();
    if (candidate && candidate !== activeVideo) {
      bindVideo(candidate);
    } else if (activeVideo && !document.contains(activeVideo)) {
      unbindCurrentVideo();
    }
  }

  // ---------------- Live Floating Notes Panel (Shadow DOM, Top Frame) ----------------

  function ensureLiveHost() {
    if (!IS_TOP_FRAME) return null;
    const mountParent = document.fullscreenElement || document.documentElement;
    if (!liveHost) {
      liveHost = document.createElement('div');
      liveHost.id = 'studyzip-live-host';
      liveHost.style.all = 'initial';
      liveHost.style.position = 'fixed';
      liveHost.style.bottom = '18px';
      liveHost.style.right = '18px';
      liveHost.style.zIndex = '2147483646';
      liveHost.style.pointerEvents = 'none';
      liveShadow = liveHost.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        :host { all: initial; }
        * { box-sizing: border-box; }
        .pill-btn {
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 8px;
          background: rgba(15, 23, 42, 0.94);
          color: #f8fafc;
          border: 1px solid rgba(99, 102, 241, 0.45);
          border-radius: 999px;
          padding: 8px 14px;
          font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
          font-size: 12.5px;
          font-weight: 650;
          cursor: pointer;
          box-shadow: 0 12px 30px rgba(2, 6, 23, 0.48);
          backdrop-filter: blur(10px);
        }
        .pill-btn:hover { border-color: #38bdf8; }
        .dot-live {
          width: 8px; height: 8px; border-radius: 50%; background: #ef4444;
          box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7);
          animation: szPulse 1.6s infinite;
        }
        .dot-done { width: 8px; height: 8px; border-radius: 50%; background: #10b981; }
        @keyframes szPulse {
          0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.65); }
          70% { box-shadow: 0 0 0 7px rgba(239, 68, 68, 0); }
          100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
        }
        .panel {
          pointer-events: auto;
          width: 372px;
          max-width: calc(100vw - 28px);
          max-height: min(560px, calc(100vh - 96px));
          display: flex;
          flex-direction: column;
          background: rgba(15, 23, 42, 0.96);
          color: #f1f5f9;
          border: 1px solid rgba(148, 163, 184, 0.24);
          border-radius: 14px;
          box-shadow: 0 22px 54px rgba(2, 6, 23, 0.6), 0 0 0 1px rgba(99, 102, 241, 0.2);
          backdrop-filter: blur(12px);
          font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
          font-size: 12.5px;
          line-height: 1.48;
          overflow: hidden;
        }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 10px 12px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.16);
          background: rgba(30, 41, 59, 0.65);
        }
        .head-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
        .badge {
          font-size: 10.5px; font-weight: 700; letter-spacing: 0.03em;
          padding: 2px 7px; border-radius: 999px;
          background: rgba(239, 68, 68, 0.18); color: #fca5a5;
          text-transform: uppercase;
        }
        .badge.done { background: rgba(16, 185, 129, 0.18); color: #6ee7b7; }
        .mode {
          font-size: 10.5px; color: #a5b4fc; font-weight: 600;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 145px;
        }
        .icon-btn {
          background: transparent; border: none; color: #94a3b8;
          width: 24px; height: 24px; border-radius: 6px;
          cursor: pointer; font-size: 16px; line-height: 1;
          display: inline-flex; align-items: center; justify-content: center;
        }
        .icon-btn:hover { background: rgba(148, 163, 184, 0.18); color: #f8fafc; }
        .meta-bar {
          padding: 8px 12px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.12);
        }
        .title {
          margin: 0; font-weight: 650; font-size: 13px; color: #ffffff;
          display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
        }
        .progress-row { display: flex; align-items: center; gap: 8px; font-size: 11px; color: #94a3b8; }
        .bar { flex: 1; height: 5px; border-radius: 999px; background: rgba(148, 163, 184, 0.22); overflow: hidden; }
        .fill { height: 100%; background: linear-gradient(90deg, #6366f1, #0ea5e9); border-radius: 999px; }
        .scope-row { display: flex; gap: 5px; }
        .scope-btn {
          flex: 1; border: 1px solid rgba(148, 163, 184, 0.22); background: rgba(15, 23, 42, 0.6);
          color: #cbd5e1; border-radius: 7px; padding: 4px 8px; font-size: 11px; font-weight: 600; cursor: pointer;
        }
        .scope-btn.active {
          background: rgba(99, 102, 241, 0.28); border-color: #6366f1; color: #e0e7ff;
        }
        .body {
          padding: 10px 12px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 10px;
          flex: 1;
        }
        .block {
          background: rgba(30, 41, 59, 0.52);
          border: 1px solid rgba(148, 163, 184, 0.14);
          border-radius: 10px;
          padding: 9px 10px;
        }
        .block h4 {
          margin: 0 0 5px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em;
          color: #7dd3fc;
        }
        .block p { margin: 0; color: #e2e8f0; }
        .block .why { margin-top: 5px; font-size: 11.5px; color: #a5b4fc; }
        .term-item { margin: 4px 0; font-size: 12px; color: #e2e8f0; }
        .term-item strong { color: #fde68a; }
        .sec-title { margin: 6px 0 3px; font-size: 12px; font-weight: 650; color: #ffffff; }
        .sec-title .ts {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          color: #38bdf8; margin-right: 5px; font-size: 11px;
        }
        .sec-sum { margin: 0 0 4px; font-size: 11.5px; color: #94a3b8; font-style: italic; }
        ul.clean { margin: 0; padding-left: 16px; }
        ul.clean li { margin: 2px 0; font-size: 12px; color: #e2e8f0; }
        code.snip {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          background: rgba(2, 6, 23, 0.8); color: #86efac;
          padding: 1px 5px; border-radius: 4px; font-size: 11px;
        }
        .foot {
          display: flex; gap: 6px; padding: 9px 12px;
          border-top: 1px solid rgba(148, 163, 184, 0.16);
          background: rgba(2, 6, 23, 0.45);
        }
        .btn {
          border: none; border-radius: 8px; padding: 7px 10px;
          font-size: 11.5px; font-weight: 650; cursor: pointer;
        }
        .btn-primary {
          flex: 1.5; background: linear-gradient(135deg, #4f46e5, #0ea5e9); color: #fff;
        }
        .btn-primary.done { background: #059669; }
        .btn-sec {
          flex: 0.9; background: rgba(148, 163, 184, 0.16); color: #e2e8f0;
          border: 1px solid rgba(148, 163, 184, 0.24);
        }
        .btn:disabled { opacity: 0.55; cursor: not-allowed; }
      `;
      liveShadow.appendChild(style);
      const root = document.createElement('div');
      root.id = 'sz-live-root';
      liveShadow.appendChild(root);
    }
    if (liveHost.parentElement !== mountParent) {
      mountParent.appendChild(liveHost);
    }
    return liveShadow.getElementById('sz-live-root');
  }

  function renderLivePanel(state) {
    if (!IS_TOP_FRAME || !settings.showLiveNotesPanel || livePanelDismissed) return;
    lastPanelState = state;
    const root = ensureLiveHost();
    if (!root) return;
    root.textContent = '';

    const isDone = !state.isLive;
    const dur = Number(state.duration) || 0;
    const watched = Number(state.watchedSec) || 0;
    const pct = dur > 0 ? Math.min(100, Math.round((watched / dur) * 100)) : 0;

    if (!livePanelExpanded) {
      const pill = document.createElement('button');
      pill.className = 'pill-btn';
      const dot = document.createElement('span');
      dot.className = isDone ? 'dot-done' : 'dot-live';
      pill.appendChild(dot);
      pill.appendChild(
        document.createTextNode(
          isDone
            ? 'Notes Ready • Download ZIP ▸'
            : `Live Notes • ${formatTs(watched)}${dur ? ` / ${formatTs(dur)}` : ''} ▸`
        )
      );
      pill.addEventListener('click', () => {
        livePanelExpanded = true;
        renderLivePanel(lastPanelState);
      });
      root.appendChild(pill);
      return;
    }

    const panel = document.createElement('div');
    panel.className = 'panel';

    // Header
    const head = document.createElement('div');
    head.className = 'head';
    const hl = document.createElement('div');
    hl.className = 'head-left';
    const dot = document.createElement('span');
    dot.className = isDone ? 'dot-done' : 'dot-live';
    hl.appendChild(dot);
    const badge = document.createElement('span');
    badge.className = isDone ? 'badge done' : 'badge';
    badge.textContent = isDone ? 'Complete' : 'Live';
    hl.appendChild(badge);
    const mode = document.createElement('span');
    mode.className = 'mode';
    mode.textContent = state.modeLabel || 'Simple English';
    hl.appendChild(mode);
    head.appendChild(hl);

    const hr = document.createElement('div');
    const minBtn = document.createElement('button');
    minBtn.className = 'icon-btn';
    minBtn.title = 'Minimize live notes';
    minBtn.textContent = '–';
    minBtn.addEventListener('click', () => {
      livePanelExpanded = false;
      renderLivePanel(lastPanelState);
    });
    const closeBtn = document.createElement('button');
    closeBtn.className = 'icon-btn';
    closeBtn.title = 'Hide panel for this video';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      livePanelDismissed = true;
      if (liveHost && liveHost.parentElement) liveHost.parentElement.removeChild(liveHost);
    });
    hr.appendChild(minBtn);
    hr.appendChild(closeBtn);
    head.appendChild(hr);
    panel.appendChild(head);

    // Meta bar + scope toggle
    const metaBar = document.createElement('div');
    metaBar.className = 'meta-bar';
    const title = document.createElement('p');
    title.className = 'title';
    title.textContent = state.title || 'Technical Video';
    metaBar.appendChild(title);

    const prow = document.createElement('div');
    prow.className = 'progress-row';
    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('div');
    fill.className = 'fill';
    fill.style.width = `${isDone ? 100 : pct}%`;
    bar.appendChild(fill);
    prow.appendChild(bar);
    const ptxt = document.createElement('span');
    ptxt.textContent = isDone
      ? '100% done'
      : `${formatTs(watched)}${dur ? ` / ${formatTs(dur)} (${pct}%)` : ''}`;
    prow.appendChild(ptxt);
    metaBar.appendChild(prow);

    if (!isDone) {
      const srow = document.createElement('div');
      srow.className = 'scope-row';
      const activeScope = liveScopeOverride || state.liveScope || settings.liveScope || 'watched';
      for (const [val, label] of [['watched', 'Watched so far'], ['full', 'Full video notes']]) {
        const sb = document.createElement('button');
        sb.className = activeScope === val ? 'scope-btn active' : 'scope-btn';
        sb.textContent = label;
        sb.addEventListener('click', () => {
          liveScopeOverride = val;
          if (activeVideo) pushLiveUpdate(activeVideo, { force: true });
        });
        srow.appendChild(sb);
      }
      metaBar.appendChild(srow);
    }
    panel.appendChild(metaBar);

    // Scrollable simple-English notes body
    const body = document.createElement('div');
    body.className = 'body';

    const bp = document.createElement('div');
    bp.className = 'block';
    const bph = document.createElement('h4');
    bph.textContent = 'Big Picture (Simple English)';
    const bpp = document.createElement('p');
    bpp.textContent = state.tldr || 'Listening to the video and building easy-to-read notes…';
    bp.appendChild(bph);
    bp.appendChild(bpp);
    if (state.whyItMatters) {
      const why = document.createElement('p');
      why.className = 'why';
      why.textContent = `Why it matters: ${state.whyItMatters}`;
      bp.appendChild(why);
    }
    body.appendChild(bp);

    if (Array.isArray(state.keyConcepts) && state.keyConcepts.length > 0) {
      const cb = document.createElement('div');
      cb.className = 'block';
      const ch = document.createElement('h4');
      ch.textContent = 'Simple Dictionary';
      cb.appendChild(ch);
      for (const c of state.keyConcepts.slice(0, 6)) {
        const item = document.createElement('p');
        item.className = 'term-item';
        const st = document.createElement('strong');
        st.textContent = `${c.term}: `;
        item.appendChild(st);
        item.appendChild(document.createTextNode(c.explanation || ''));
        cb.appendChild(item);
      }
      body.appendChild(cb);
    }

    if (Array.isArray(state.sections) && state.sections.length > 0) {
      const sb = document.createElement('div');
      sb.className = 'block';
      const sh = document.createElement('h4');
      sh.textContent = isDone ? 'Complete Section Notes' : 'Notes So Far (Step by Step)';
      sb.appendChild(sh);
      const shownSections = isDone ? state.sections : state.sections.slice(-4);
      for (const sec of shownSections) {
        const st = document.createElement('div');
        st.className = 'sec-title';
        if (typeof sec.timestamp === 'number') {
          const ts = document.createElement('span');
          ts.className = 'ts';
          ts.textContent = `[${formatTs(sec.timestamp)}]`;
          st.appendChild(ts);
        }
        st.appendChild(document.createTextNode(sec.title || 'Section'));
        sb.appendChild(st);
        if (sec.simpleSummary) {
          const ss = document.createElement('p');
          ss.className = 'sec-sum';
          ss.textContent = sec.simpleSummary;
          sb.appendChild(ss);
        }
        const ul = document.createElement('ul');
        ul.className = 'clean';
        for (const bullet of (sec.bullets || []).slice(0, 3)) {
          const li = document.createElement('li');
          li.textContent = bullet;
          ul.appendChild(li);
        }
        sb.appendChild(ul);
      }
      body.appendChild(sb);
    }

    if (Array.isArray(state.codeAndCommands) && state.codeAndCommands.length > 0) {
      const kb = document.createElement('div');
      kb.className = 'block';
      const kh = document.createElement('h4');
      kh.textContent = 'Code & Commands (Explained)';
      kb.appendChild(kh);
      for (const cmd of state.codeAndCommands.slice(0, 5)) {
        const p = document.createElement('p');
        p.className = 'term-item';
        const cEl = document.createElement('code');
        cEl.className = 'snip';
        cEl.textContent = typeof cmd === 'string' ? cmd : cmd.snippet;
        p.appendChild(cEl);
        if (typeof cmd === 'object' && cmd.explanation) {
          p.appendChild(document.createTextNode(` — ${cmd.explanation}`));
        }
        kb.appendChild(p);
      }
      body.appendChild(kb);
    }

    panel.appendChild(body);

    // Footer actions
    const foot = document.createElement('div');
    foot.className = 'foot';

    const dlBtn = document.createElement('button');
    dlBtn.className = state.autoDownloaded ? 'btn btn-primary done' : 'btn btn-primary';
    dlBtn.textContent = isDone ? 'Download Complete ZIP' : 'Download New ZIP';
    dlBtn.addEventListener('click', async () => {
      if (!state.itemId) return;
      dlBtn.disabled = true;
      dlBtn.textContent = 'Packing ZIP…';
      const res = await safeSendMessage({ type: 'DOWNLOAD_ITEM_ZIP', itemId: state.itemId });
      dlBtn.disabled = false;
      if (res?.ok) {
        dlBtn.className = 'btn btn-primary done';
        dlBtn.textContent = '✓ ZIP Saved';
        setTimeout(() => {
          dlBtn.className = 'btn btn-primary';
          dlBtn.textContent = isDone ? 'Download Complete ZIP' : 'Download New ZIP';
        }, 2500);
      } else {
        dlBtn.textContent = 'Retry ZIP';
      }
    });
    foot.appendChild(dlBtn);

    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'btn btn-sec';
    refreshBtn.textContent = 'Refresh';
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      refreshBtn.textContent = '…';
      if (activeVideo) await pushLiveUpdate(activeVideo, { force: true, forceAi: true });
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Refresh';
    });
    foot.appendChild(refreshBtn);

    const readerBtn = document.createElement('button');
    readerBtn.className = 'btn btn-sec';
    readerBtn.textContent = 'Full View';
    readerBtn.addEventListener('click', async () => {
      await safeSendMessage({ type: 'OPEN_SIDE_PANEL', itemId: state.itemId });
    });
    foot.appendChild(readerBtn);

    panel.appendChild(foot);
    root.appendChild(panel);
  }

  // ---------------- Completion Toast Fallback (when Live Panel is hidden) ----------------

  function ensureToastHost() {
    if (!IS_TOP_FRAME) return null;
    const mountParent = document.fullscreenElement || document.documentElement;
    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.id = 'studyzip-toast-host';
      toastHost.style.all = 'initial';
      toastHost.style.position = 'fixed';
      toastHost.style.bottom = '20px';
      toastHost.style.right = '20px';
      toastHost.style.zIndex = '2147483647';
      toastHost.style.pointerEvents = 'none';
      toastShadow = toastHost.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        :host { all: initial; }
        .sz-card {
          pointer-events: auto; width: 356px; max-width: calc(100vw - 32px);
          background: #0f172a; color: #f8fafc;
          border: 1px solid rgba(148, 163, 184, 0.22); border-radius: 14px;
          box-shadow: 0 20px 50px rgba(2, 6, 23, 0.55); padding: 14px 16px;
          font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
          font-size: 13px; line-height: 1.45;
        }
        .sz-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
        .sz-brand { font-weight: 700; font-size: 12px; color: #e2e8f0; }
        .sz-close { background: transparent; border: none; color: #94a3b8; font-size: 18px; cursor: pointer; }
        .sz-title { font-weight: 650; font-size: 14px; margin: 0 0 6px; color: #fff; }
        .sz-tldr { color: #cbd5e1; font-size: 12.5px; margin: 0 0 10px; }
        .sz-actions { display: flex; gap: 8px; }
        .sz-btn { flex: 1; border: none; border-radius: 9px; padding: 8px 12px; font-size: 12.5px; font-weight: 600; cursor: pointer; }
        .sz-btn-primary { background: linear-gradient(135deg, #4f46e5, #0ea5e9); color: #fff; }
        .sz-btn-secondary { background: rgba(148, 163, 184, 0.14); color: #e2e8f0; border: 1px solid rgba(148, 163, 184, 0.25); }
      `;
      toastShadow.appendChild(style);
      const root = document.createElement('div');
      root.id = 'sz-root';
      toastShadow.appendChild(root);
    }
    if (toastHost.parentElement !== mountParent) mountParent.appendChild(toastHost);
    return toastShadow.getElementById('sz-root');
  }

  function dismissToast() {
    if (toastHost && toastHost.parentElement) toastHost.parentElement.removeChild(toastHost);
    currentToastState = null;
  }

  function renderToast(state) {
    if (!IS_TOP_FRAME) return;
    // Avoid stacking a duplicate card if the Live Notes panel is already showing
    if (state.status === 'ready' && settings.showLiveNotesPanel && !livePanelDismissed && lastPanelState) {
      return;
    }
    currentToastState = state;
    const root = ensureToastHost();
    if (!root) return;
    root.textContent = '';

    const card = document.createElement('div');
    card.className = 'sz-card';
    const head = document.createElement('div');
    head.className = 'sz-head';
    const brand = document.createElement('span');
    brand.className = 'sz-brand';
    brand.textContent = state.status === 'loading' ? 'StudyZip • Finalizing Notes…' : 'StudyZip • Complete Notes Ready!';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'sz-close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', dismissToast);
    head.appendChild(brand);
    head.appendChild(closeBtn);
    card.appendChild(head);

    const titleEl = document.createElement('p');
    titleEl.className = 'sz-title';
    titleEl.textContent = state.title || 'Technical Video';
    card.appendChild(titleEl);

    const tldrEl = document.createElement('p');
    tldrEl.className = 'sz-tldr';
    tldrEl.textContent = state.status === 'loading' ? 'Writing complete simple-English summary…' : (state.tldr || '');
    card.appendChild(tldrEl);

    if (state.status !== 'loading') {
      const actions = document.createElement('div');
      actions.className = 'sz-actions';
      const dlBtn = document.createElement('button');
      dlBtn.className = 'sz-btn sz-btn-primary';
      dlBtn.textContent = state.autoDownloaded ? 'Download Again' : 'Download ZIP';
      dlBtn.addEventListener('click', async () => {
        const res = await safeSendMessage({ type: 'DOWNLOAD_ITEM_ZIP', itemId: state.itemId });
        if (res?.ok) dlBtn.textContent = '✓ ZIP Saved';
      });
      const viewBtn = document.createElement('button');
      viewBtn.className = 'sz-btn sz-btn-secondary';
      viewBtn.textContent = 'Full View';
      viewBtn.addEventListener('click', () => safeSendMessage({ type: 'OPEN_SIDE_PANEL', itemId: state.itemId }));
      actions.appendChild(dlBtn);
      actions.appendChild(viewBtn);
      card.appendChild(actions);
    }
    root.appendChild(card);
  }

  document.addEventListener('fullscreenchange', () => {
    const mountParent = document.fullscreenElement || document.documentElement;
    if (liveHost && lastPanelState && !livePanelDismissed && liveHost.parentElement !== mountParent) {
      mountParent.appendChild(liveHost);
    }
    if (toastHost && currentToastState && toastHost.parentElement !== mountParent) {
      mountParent.appendChild(toastHost);
    }
  });

  // ---------------- Messaging & Lifecycle ----------------

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    if (msg.type === 'GET_PAGE_VIDEO_STATE') {
      const v = activeVideo || findBestVideo();
      if (!v) {
        if (!IS_TOP_FRAME) return false;
        sendResponse({ hasVideo: false, url: location.href, isTopFrame: IS_TOP_FRAME });
        return false;
      }
      const duration = Number.isFinite(v.duration) ? Math.floor(v.duration) : 0;
      const currentTime = Number.isFinite(v.currentTime) ? Math.floor(v.currentTime) : 0;
      const title = isYouTubeHost()
        ? (document.querySelector('ytd-watch-metadata h1 yt-formatted-string')?.textContent || document.title)
            .replace(/\s*-\s*YouTube$/i, '')
            .trim()
        : (document.querySelector('meta[property="og:title"]')?.getAttribute('content') || document.title).trim();

      sendResponse({
        hasVideo: true,
        isTopFrame: IS_TOP_FRAME,
        url: location.href,
        title: title.slice(0, 180),
        duration,
        currentTime,
        progress: duration > 0 ? Math.min(1, currentTime / duration) : 0,
        liveCaptionCount: liveSegments.length,
        cachedCaptionCount: cachedPayload?.segments?.length || 0,
        isAd: isYouTubeAdPlaying(),
      });
      return false;
    }

    if (msg.type === 'EXTRACT_VIDEO_PAYLOAD') {
      const v = activeVideo || findBestVideo();
      if (!v && !isYouTubeHost()) return false;
      extractVideoPayload(v, false)
        .then((payload) => sendResponse({ ok: true, payload }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (msg.type === 'LIVE_NOTES_UPDATED' && IS_TOP_FRAME) {
      if (settings.showLiveNotesPanel && !livePanelDismissed) {
        renderLivePanel(msg.state || {});
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'FORCE_LIVE_REFRESH') {
      const v = activeVideo || findBestVideo();
      if (!v) return false;
      livePanelDismissed = false;
      livePanelExpanded = true;
      pushLiveUpdate(v, { force: true, forceAi: true })
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true;
    }

    if (msg.type === 'SHOW_TOAST' && IS_TOP_FRAME) {
      renderToast(msg.state || {});
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SETTINGS_UPDATED' && msg.settings) {
      settings = { ...settings, ...msg.settings };
      if (!settings.showLiveNotesPanel && liveHost?.parentElement) {
        liveHost.parentElement.removeChild(liveHost);
      } else if (settings.showLiveNotesPanel && lastPanelState && !livePanelDismissed) {
        renderLivePanel(lastPanelState);
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  async function init() {
    const res = await safeSendMessage({ type: 'GET_SETTINGS' });
    if (res?.settings) settings = { ...settings, ...res.settings };

    scanForVideo();
    if (isYouTubeHost()) startYouTubeCaptionObserver();

    window.addEventListener('yt-navigate-finish', () => setTimeout(scanForVideo, 500));
    window.addEventListener('popstate', () => setTimeout(scanForVideo, 400));

    const domObserver = new MutationObserver(() => {
      if (!activeVideo || !document.contains(activeVideo)) scanForVideo();
    });
    domObserver.observe(document.documentElement, { childList: true, subtree: true });

    setInterval(() => {
      scanForVideo();
      if (activeVideo && !activeVideo.paused && settings.liveModeEnabled) {
        pushLiveUpdate(activeVideo);
      }
    }, 2500);
  }

  init();
})();
