// Shared transcript, metadata, and settings utilities for StudyZip.

export const DEFAULT_SETTINGS = {
  // Provider selection: 'auto' | 'gemini' | 'openai' | 'ollama' | 'offline'
  provider: 'auto',

  // Gemini (Google AI Studio)
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',

  // OpenAI-compatible (OpenAI, Groq, OpenRouter, Together, LM Studio, etc.)
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiApiKey: '',
  openaiModel: 'gpt-4o-mini',

  // Ollama (local server)
  ollamaEnabled: false,
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'llama3.2',

  // Summarization preferences
  noteDepth: 'detailed', // 'concise' | 'standard' | 'detailed'
  explanationStyle: 'simple', // 'simple' | 'balanced' | 'technical'
  customInstructions: '',

  // Continuous live notes while watching
  liveModeEnabled: true,
  showLiveNotesPanel: true,
  liveScope: 'watched', // 'watched' (00:00 -> current time) | 'full' (entire available transcript)
  liveUpdateIntervalSec: 12, // Fast local simple-English refresh cadence
  liveAiIntervalSec: 90, // Optional AI enrichment cadence while watching (avoids quota burn)

  // Completion & export behavior
  autoSummarizeOnEnd: true,
  autoDownloadZip: false,
  showCompletionToast: true,
  showDesktopNotification: true,
  completionThreshold: 0.95, // 0.85 - 1.00
  minVideoDurationSec: 30,

  // Optional extra files inside exported ZIP (default keeps ZIP strictly focused on notes.md)
  includeTranscriptTxt: false,
  includePrintableHtml: false,
  includeFlashcardsCsv: false,
  includeMetadataJson: false,

  // Downloads subfolder under Chrome Downloads directory
  downloadFolder: 'StudyZip',
};

export function mergeSettings(saved) {
  return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
}

export function formatTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function parseTimestampToSeconds(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const text = String(raw || '').trim().replace(',', '.');
  const match = text.match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
  if (!match) return 0;
  const hrs = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  return hrs * 3600 + mins * 60 + secs;
}

export function isYouTubeUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'youtu.be' ||
      parsed.hostname === 'www.youtube.com' ||
      parsed.hostname === 'youtube.com' ||
      parsed.hostname === 'm.youtube.com' ||
      parsed.hostname === 'www.youtube-nocookie.com'
    );
  } catch {
    return false;
  }
}

export function extractYouTubeVideoId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'youtu.be') {
      return parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    }
    const v = parsed.searchParams.get('v');
    if (v) return v;
    const match = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

export function buildTimestampUrl(baseUrl, seconds) {
  const sec = Math.max(0, Math.floor(Number(seconds) || 0));
  if (!baseUrl) return '';
  if (!isYouTubeUrl(baseUrl)) return baseUrl;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.hostname === 'youtu.be') {
      parsed.searchParams.set('t', String(sec));
      return parsed.toString();
    }
    parsed.searchParams.set('t', `${sec}s`);
    return parsed.toString();
  } catch {
    return baseUrl;
  }
}

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input)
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

export function cleanCaptionLine(text) {
  return decodeHtmlEntities(String(text || ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[(?:music|applause|laughter|inaudible|silence|cheering|groans|sighs)\]/gi, ' ')
    .replace(/♪+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function mergeSegments(rawSegments) {
  if (!Array.isArray(rawSegments)) return [];
  const cleaned = [];
  for (const seg of rawSegments) {
    if (!seg) continue;
    const text = cleanCaptionLine(seg.text);
    if (!text) continue;
    const start = Math.max(0, Number(seg.start) || 0);
    const duration = Math.max(0, Number(seg.duration) || 0);
    cleaned.push({ start, duration, text });
  }
  cleaned.sort((a, b) => a.start - b.start);

  const merged = [];
  for (const seg of cleaned) {
    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push(seg);
      continue;
    }
    const sameText = seg.text.toLowerCase() === prev.text.toLowerCase();
    if (sameText && Math.abs(seg.start - prev.start) < 12) {
      continue;
    }
    // Handle rolling live captions where the new cue extends the previous cue prefix
    if (
      Math.abs(seg.start - prev.start) < 10 &&
      seg.text.toLowerCase().startsWith(prev.text.toLowerCase()) &&
      seg.text.length > prev.text.length
    ) {
      prev.text = seg.text;
      prev.duration = Math.max(prev.duration, seg.start + seg.duration - prev.start);
      continue;
    }
    // Handle suffix overlap from rolling auto-captions
    if (
      Math.abs(seg.start - prev.start) < 8 &&
      prev.text.toLowerCase().endsWith(seg.text.toLowerCase())
    ) {
      continue;
    }
    merged.push(seg);
  }
  return merged;
}

export function parseJson3Captions(json) {
  const events = json && Array.isArray(json.events) ? json.events : [];
  const segments = [];
  for (const ev of events) {
    if (!ev || !Array.isArray(ev.segs)) continue;
    const text = ev.segs.map((s) => s.utf8 || '').join('').trim();
    if (!text || text === '\n') continue;
    segments.push({
      start: (Number(ev.tStartMs) || 0) / 1000,
      duration: (Number(ev.dDurationMs) || 0) / 1000,
      text,
    });
  }
  return mergeSegments(segments);
}

export function parseXmlCaptions(xmlText) {
  if (!xmlText || typeof xmlText !== 'string') return [];
  const segments = [];
  // Format 1: <text start="1.23" dur="4.56">...</text>
  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match;
  while ((match = textRegex.exec(xmlText)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const startMatch = attrs.match(/\bstart="([^"]+)"/i);
    const durMatch = attrs.match(/\bdur="([^"]+)"/i);
    segments.push({
      start: startMatch ? parseFloat(startMatch[1]) : 0,
      duration: durMatch ? parseFloat(durMatch[1]) : 0,
      text: body,
    });
  }
  if (segments.length > 0) return mergeSegments(segments);

  // Format 2: <p t="1230" d="4560">...</p> (srv3)
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  while ((match = pRegex.exec(xmlText)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const tMatch = attrs.match(/\bt="([^"]+)"/i);
    const dMatch = attrs.match(/\bd="([^"]+)"/i);
    if (!tMatch) continue;
    segments.push({
      start: parseFloat(tMatch[1]) / 1000,
      duration: dMatch ? parseFloat(dMatch[1]) / 1000 : 0,
      text: body,
    });
  }
  return mergeSegments(segments);
}

export function parseVttOrSrt(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const segments = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    const first = lines[0];
    if (
      first.startsWith('WEBVTT') ||
      first.startsWith('NOTE') ||
      first.startsWith('STYLE') ||
      first.startsWith('REGION')
    ) {
      continue;
    }

    let timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;
    const timeParts = lines[timeLineIdx].split('-->');
    if (timeParts.length < 2) continue;

    const startRaw = timeParts[0].trim().split(/\s+/)[0];
    const endRaw = timeParts[1].trim().split(/\s+/)[0];
    const start = parseTimestampToSeconds(startRaw);
    const end = parseTimestampToSeconds(endRaw);
    const text = lines.slice(timeLineIdx + 1).join(' ');
    if (!text) continue;

    segments.push({
      start,
      duration: Math.max(0, end - start),
      text,
    });
  }

  return mergeSegments(segments);
}

export function parseChaptersFromDescription(description, durationSec = 0) {
  if (!description || typeof description !== 'string') return [];
  const lines = description.split(/\r?\n/);
  const chapters = [];
  const lineRegex = /^\s*[-*•]?\s*(?:\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?)\s*[-–—:)]*\s*(.+?)\s*$/;

  for (const line of lines) {
    const match = line.match(lineRegex);
    if (!match) continue;
    const start = parseTimestampToSeconds(match[1]);
    const title = match[2].replace(/\s*[-–—]\s*$/, '').trim();
    if (!title || title.length > 100) continue;
    if (durationSec > 0 && start > durationSec) continue;
    chapters.push({ start, title });
  }

  if (chapters.length < 2) return [];
  chapters.sort((a, b) => a.start - b.start);
  const unique = [];
  for (const ch of chapters) {
    const prev = unique[unique.length - 1];
    if (prev && Math.abs(ch.start - prev.start) < 2) continue;
    unique.push(ch);
  }
  return unique.length >= 2 ? unique : [];
}

export function parseManualTranscript(text) {
  if (!text || typeof text !== 'string') return [];
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.includes('-->')) {
    const parsed = parseVttOrSrt(trimmed);
    if (parsed.length > 0) return parsed;
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const segments = [];
  const tsPrefix = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–—:]?\s*(.+)$/;
  let hasTimestamps = 0;

  for (const line of lines) {
    const m = line.match(tsPrefix);
    if (m) {
      hasTimestamps += 1;
      segments.push({ start: parseTimestampToSeconds(m[1]), duration: 0, text: m[2] });
    } else if (segments.length > 0 && hasTimestamps > 0) {
      segments[segments.length - 1].text += ' ' + line;
    } else {
      segments.push({ start: 0, duration: 0, text: line });
    }
  }

  return mergeSegments(segments);
}

export function segmentsToPlainText(segments, includeTimestamps = true) {
  if (!Array.isArray(segments) || segments.length === 0) return '';
  return segments
    .map((seg) => {
      if (includeTimestamps && seg.start >= 0) {
        return `[${formatTimestamp(seg.start)}] ${seg.text}`;
      }
      return seg.text;
    })
    .join('\n');
}

export function estimateWordCount(segmentsOrText) {
  const text = Array.isArray(segmentsOrText)
    ? segmentsOrText.map((s) => s.text || '').join(' ')
    : String(segmentsOrText || '');
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

export function getVideoKey(meta) {
  if (!meta) return '';
  if (meta.videoId) return `yt:${meta.videoId}`;
  try {
    const parsed = new URL(meta.url);
    return `${parsed.origin}${parsed.pathname}${parsed.searchParams.get('v') ? `?v=${parsed.searchParams.get('v')}` : ''}`;
  } catch {
    return String(meta.url || meta.title || '');
  }
}

export function sanitizeSlug(input, maxLen = 68) {
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  let slug = String(input || 'video-notes')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (slug.length > maxLen) {
    slug = slug.slice(0, maxLen).replace(/-+$/g, '');
  }
  if (!slug || reserved.test(slug)) {
    slug = 'study-notes';
  }
  return slug;
}

export function sanitizeFolderPath(folder) {
  const cleaned = String(folder || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/^\.+|\.+$/g, '').trim())
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/');
  return cleaned;
}

export function filterSegmentsUpTo(segments, maxSeconds) {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  const cap = Number(maxSeconds);
  if (!Number.isFinite(cap) || cap <= 0) return segments;
  // Allow a tiny 4-second lookahead so the sentence currently being spoken finishes cleanly
  return segments.filter((seg) => (Number(seg?.start) || 0) <= cap + 4);
}
