// Hybrid Live + Complete Technical Video Summarizer (v2.0)
// Writes clear, beginner-friendly SIMPLE ENGLISH study notes that explain concepts thoroughly.
// Supports: Gemini API, OpenAI-compatible APIs, Ollama local models, Chrome Built-in AI,
// and an instant offline Simple-English explainer with a curated plain-English glossary.

import {
  buildTimestampUrl,
  formatTimestamp,
  mergeSettings,
  parseChaptersFromDescription,
  segmentsToPlainText,
} from './transcript.js';
import { explainCodeOrCommandSimple, explainConceptSimple, SIMPLE_GLOSSARY } from './glossary.js';

const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can', 'could',
  'did', 'do', 'does', 'doing', 'down', 'during', 'each', 'few', 'for', 'from', 'further', 'get', 'got',
  'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his', 'how',
  'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'know', 'let', 'like', 'll', 'm', 'me',
  'might', 'more', 'most', 'must', 'my', 'myself', 'no', 'nor', 'not', 'now', 'of', 'off', 'ok', 'okay',
  'on', 'once', 'only', 'or', 'other', 'ought', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 're',
  'really', 'right', 's', 'same', 'say', 'see', 'she', 'should', 'so', 'some', 'such', 't', 'take', 'than',
  'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'these', 'they', 'thing',
  'things', 'think', 'this', 'those', 'through', 'to', 'too', 'uh', 'um', 'under', 'until', 'up', 'us',
  've', 'very', 'want', 'was', 'way', 'we', 'well', 'were', 'what', 'when', 'where', 'which', 'while',
  'who', 'whom', 'why', 'will', 'with', 'would', 'yeah', 'yes', 'you', 'your', 'yours', 'yourself',
  'gonna', 'wanna', 'kinda', 'sorta', 'actually', 'basically', 'literally', 'guys', 'hey', 'hello',
  'welcome', 'today', 'video', 'going', 'look', 'make', 'sure', 'also', 'even', 'back', 'one', 'two',
  'first', 'much', 'many', 'need', 'go', 'come', 'said', 'still', 'something', 'anything', 'everything',
  'maybe', 'probably', 'pretty', 'little', 'big', 'lot', 'lots', 'kind', 'sort', 'mean', 'means', 'now',
]);

const FILLER_SENTENCE_PATTERNS = [
  /\bsubscribe\b/i,
  /\blike and share\b/i,
  /\bsmash that (?:like|subscribe)\b/i,
  /\bhit the bell\b/i,
  /\bnotification bell\b/i,
  /\bpatreon\b/i,
  /\bsponsor(?:ed)?\b/i,
  /\bpromo code\b/i,
  /\blink in the description\b/i,
  /\bthanks? for watching\b/i,
  /\bsee you (?:all )?in the next\b/i,
  /\bdon'?t forget to\b/i,
  /\bwelcome back to (?:my|the) channel\b/i,
  /\bcheck out my (?:course|website|newsletter)\b/i,
];

const EXTRA_TECH_TERMS = new Set([
  'aws', 'gcp', 'azure', 'branch', 'build', 'byte', 'bytes', 'cdn', 'ci', 'cd', 'code', 'commit',
  'context', 'cron', 'cuda', 'data', 'debug', 'dynamic', 'engine', 'environment', 'event', 'exception',
  'express', 'fetch', 'flask', 'garbage', 'html', 'ios', 'ip', 'iteration', 'java', 'json', 'lambda',
  'layer', 'machine', 'learning', 'method', 'migration', 'module', 'nextjs', 'node', 'object', 'package',
  'parallel', 'parser', 'pattern', 'payload', 'port', 'prompt', 'query', 'redux', 'render', 'rendering',
  'repo', 'repository', 'request', 'response', 'router', 'rust', 'socket', 'sort', 'sorting', 'storage',
  'stream', 'streaming', 'struct', 'syntax', 'testing', 'unit', 'url', 'version', 'virtual', 'vue',
  'webpack', 'worker', 'xml', 'ttl', 'lru', 'lfu', 'api', 'sql', 'http', 'https', 'dns', 'tcp', 'udp',
]);

const DEFINITION_CUES = [
  /\b(?:is defined as|is basically|refers to|means that|stands for|is essentially|is an? |is the )\b/i,
  /\b(?:works by|the key (?:idea|takeaway|point|difference)|important (?:to note|thing|rule))\b/i,
  /\b(?:remember that|in short|to summarize|tl;?dr|rule of thumb|best practice|pro tip)\b/i,
  /\b(?:difference between|trade-?off|pros and cons|advantage|disadvantage|compared to|instead of)\b/i,
  /\b(?:step (?:one|two|three|1|2|3)|first you|finally you|time complexity|space complexity|for example|imagine)\b/i,
  /\b(?:why (?:do we|we need|it matters)|problem is|solves this|prevents|allows you to)\b/i,
];

const COMMAND_OR_CODE_PATTERN =
  /(?:\b(?:npm|pnpm|yarn|npx|pip|pip3|python|python3|node|git|docker|kubectl|curl|wget|brew|apt|cargo|go|terraform|uvicorn|pytest)\s+[a-z0-9_./:@=-]+(?:\s+[a-z0-9_./:@=-]+){0,3}|O\([a-zA-Z0-9^+\s*]+\)|`[^`]{2,48}`|\b[a-zA-Z_$][a-zA-Z0-9_$]*\([^)]{0,32}\))/g;

function depthConfig(noteDepth) {
  if (noteDepth === 'concise') {
    return { tldrSentences: 2, maxConcepts: 6, maxSections: 6, bulletsPerSection: 2, maxTakeaways: 4, maxQuestions: 3 };
  }
  if (noteDepth === 'standard') {
    return { tldrSentences: 3, maxConcepts: 8, maxSections: 8, bulletsPerSection: 3, maxTakeaways: 6, maxQuestions: 4 };
  }
  return { tldrSentences: 4, maxConcepts: 12, maxSections: 12, bulletsPerSection: 4, maxTakeaways: 8, maxQuestions: 5 };
}

function isKnownTechTerm(word) {
  const lower = String(word || '').toLowerCase();
  return Boolean(SIMPLE_GLOSSARY[lower]) || EXTRA_TECH_TERMS.has(lower);
}

// Converts raw spoken caption sentences into clean, easy-to-read simple English.
function simplifySpokenEnglish(rawText) {
  let s = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Remove repeated filler interjections and verbal crutches
  s = s.replace(/\b(?:uh+|um+|er+|ah+|hmm+)\b[,.]?/gi, ' ');
  s = s.replace(/\b(?:you know|i mean|kind of|sort of|basically|actually|literally|right\?|okay so|so yeah|alright guys|hey guys)\b[,.]?/gi, ' ');

  // Convert conversational presenter openings into clean study-note language
  s = s.replace(/^(?:in this video|today)\s+(?:we(?:'re| are)\s+going\s+to|we\s+will|i(?:'m| am)\s+going\s+to|we)\s+(?:cover|talk about|learn about|look at|explore|discuss|dive into)\s+/i, 'This lesson explains ');
  s = s.replace(/^(?:so|and|but|now|okay|ok|well|alright|great)[,\s]+/i, '');
  s = s.replace(/^(?:let'?s\s+(?:go ahead and|take a look at|see how|talk about))\s+/i, 'How to ');
  s = s.replace(/^i(?:'m| am)\s+going\s+to\s+show\s+you\s+/i, 'This section shows ');
  s = s.replace(/^we(?:'re| are)\s+going\s+to\s+/i, 'You will ');
  s = s.replace(/\bgonna\b/gi, 'going to');
  s = s.replace(/\bwanna\b/gi, 'want to');
  s = s.replace(/\bkinda\b/gi, 'somewhat');
  s = s.replace(/\bgotta\b/gi, 'need to');

  // Tidy punctuation and capitalization
  s = s.replace(/\s+,/g, ',').replace(/,\s*,+/g, ',').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[,;:\-–—]+\s*/, '');
  if (!s) return '';
  s = s[0].toUpperCase() + s.slice(1);
  if (!/[.!?…]$/.test(s)) s += '.';
  if (s.length > 260) {
    const cut = s.lastIndexOf(' ', 250);
    s = s.slice(0, cut > 130 ? cut : 250).trim().replace(/[,;:\s]+$/, '') + '…';
  }
  return s;
}

function splitIntoTimestampedSentences(segments) {
  const sentences = [];
  let bufferText = '';
  let bufferStart = 0;

  const flush = () => {
    const cleaned = bufferText.replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 20) {
      sentences.push({ start: bufferStart, text: cleaned });
    }
    bufferText = '';
  };

  for (const seg of segments) {
    const text = String(seg.text || '').trim();
    if (!text) continue;
    if (!bufferText) bufferStart = seg.start || 0;

    const parts = (bufferText ? ' ' + text : text).split(/(?<=[.!?])\s+(?=[A-Z0-9`"'([])/);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i].trim();
      if (!part) continue;
      if (i === 0) {
        bufferText = bufferText ? `${bufferText} ${part}` : part;
      } else {
        flush();
        bufferStart = seg.start || 0;
        bufferText = part;
      }
      if (/[.!?]$/.test(bufferText) && bufferText.length >= 35) {
        flush();
      } else if (bufferText.length >= 210) {
        flush();
      }
    }
  }
  flush();
  return sentences;
}

function isFillerSentence(text) {
  if (text.length < 22) return true;
  if (text.split(/\s+/).length < 5) return true;
  return FILLER_SENTENCE_PATTERNS.some((re) => re.test(text));
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_+#./-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

function extractTechnicalTokens(text) {
  const found = new Set();
  const rawTokens = String(text || '').match(/\b[A-Za-z][A-Za-z0-9_+#./-]{1,30}\b/g) || [];
  for (const tokRaw of rawTokens) {
    const tok = tokRaw.replace(/[.,;:]+$/, '');
    const lower = tok.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;
    const isCamel = /[a-z][A-Z]/.test(tok);
    const isAcronym = /^[A-Z]{2,6}s?$/.test(tok) && tok !== 'I' && tok !== 'OK';
    const isSnake = tok.includes('_') && tok.length >= 4;
    const known = isKnownTechTerm(lower);
    if (known || isCamel || isAcronym || isSnake) {
      found.add(tok);
    }
  }
  return Array.from(found);
}

function scoreSentence(sentenceText, tfScores, idx, total) {
  if (isFillerSentence(sentenceText)) return -10;
  const tokens = tokenize(sentenceText);
  if (tokens.length === 0) return -5;

  let score = 0;
  for (const tok of new Set(tokens)) {
    score += tfScores.get(tok) || 0;
    if (isKnownTechTerm(tok)) score += 1.25;
  }
  score = score / Math.sqrt(tokens.length + 2);

  for (const cue of DEFINITION_CUES) {
    if (cue.test(sentenceText)) score += 1.8;
  }

  COMMAND_OR_CODE_PATTERN.lastIndex = 0;
  if (COMMAND_OR_CODE_PATTERN.test(sentenceText)) {
    COMMAND_OR_CODE_PATTERN.lastIndex = 0;
    score += 1.4;
  }

  score += Math.min(2.6, extractTechnicalTokens(sentenceText).length * 0.45);
  if (/\b\d+(?:\.\d+)?\s*(?:%|ms|s|kb|mb|gb|x|bits?|bytes?)\b/i.test(sentenceText)) {
    score += 0.6;
  }

  const wordCount = sentenceText.split(/\s+/).length;
  if (wordCount >= 8 && wordCount <= 30) score += 0.6;
  if (wordCount > 45) score -= 0.7;

  const pos = total > 1 ? idx / (total - 1) : 0.5;
  if (pos >= 0.02 && pos <= 0.16) score += 0.45;
  if (pos >= 0.82 && pos <= 0.98) score += 0.35;

  return score;
}

function buildOfflineSectionTitle(sentences, fallbackIdx, total) {
  const counts = new Map();
  for (const s of sentences) {
    for (const tok of extractTechnicalTokens(s.text)) {
      const key = tok.toLowerCase();
      if (key.length < 2) continue;
      const entry = counts.get(key) || { display: tok, count: 0 };
      entry.count += 1;
      if (/[A-Z]/.test(tok) && !/[A-Z]/.test(entry.display)) entry.display = tok;
      counts.set(key, entry);
    }
  }
  const top = Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 2)
    .map((x) => x.display);

  if (top.length >= 2) return `${top[0]} and ${top[1]}`;
  if (top.length === 1) return `Understanding ${top[0]}`;
  if (fallbackIdx === 0) return 'Introduction & Basics';
  if (fallbackIdx === total - 1) return 'Summary & Next Steps';
  return `Section ${fallbackIdx + 1}`;
}

function buildPlainSectionSummary(topSentences, title) {
  if (!topSentences || topSentences.length === 0) {
    return `This part walks through ${title.toLowerCase()} in simple steps.`;
  }
  const lead = simplifySpokenEnglish(topSentences[0].text);
  return lead || `This part explains ${title.toLowerCase()} clearly.`;
}

function summarizeOffline(payload, settings) {
  const meta = payload.meta || {};
  const segments = Array.isArray(payload.segments) ? payload.segments : [];
  const cfg = depthConfig(settings.noteDepth || 'detailed');
  const isLive = Boolean(payload.isLive);
  const chapters =
    Array.isArray(meta.chapters) && meta.chapters.length >= 2
      ? meta.chapters
      : parseChaptersFromDescription(meta.description || '', meta.duration || 0);

  const hasTranscript = segments.length > 0;
  let sentences = [];

  if (hasTranscript) {
    sentences = splitIntoTimestampedSentences(segments);
  } else if (meta.description && meta.description.trim().length > 40) {
    const descSegments = meta.description
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 15 && !/^https?:\/\//i.test(l))
      .map((text) => ({ start: 0, text }));
    sentences = splitIntoTimestampedSentences(descSegments);
  }

  if (sentences.length === 0) {
    const title = meta.title || 'Technical Video';
    return {
      tldr: isLive
        ? `Waiting for captions from "${title}". Turn on YouTube captions (CC) or give playback a few seconds — notes will appear here automatically in simple English as you watch.`
        : `No captions were found for "${title}". Turn on captions (CC) while watching or paste the transcript in StudyZip to get complete simple-English notes.`,
      whyItMatters: 'Once captions arrive, StudyZip explains each concept step by step in plain English.',
      keyConcepts: [],
      sections: chapters.slice(0, cfg.maxSections).map((ch) => ({
        title: ch.title,
        timestamp: ch.start,
        simpleSummary: 'Chapter detected — waiting for spoken captions in this section.',
        bullets: ['Enable CC captions on the video player or paste the transcript in the StudyZip popup.'],
      })),
      codeAndCommands: [],
      takeaways: [
        'Turn on CC captions on YouTube so StudyZip can read and explain every sentence live.',
        'You can also open the YouTube transcript panel or paste the transcript directly in StudyZip.',
      ],
      reviewQuestions: [
        {
          question: `What main problem does "${title}" try to solve?`,
          hint: 'Write it in one simple sentence as if explaining to a friend.',
        },
      ],
      cheatSheet: [`Topic: ${title} (waiting for caption text).`],
      tags: extractTechnicalTokens(title).slice(0, 5),
      coverage: isLive ? 'listening' : 'metadata-only',
    };
  }

  // Term frequency table
  const tf = new Map();
  let totalTokens = 0;
  for (const s of sentences) {
    for (const tok of tokenize(s.text)) {
      tf.set(tok, (tf.get(tok) || 0) + 1);
      totalTokens += 1;
    }
  }
  const tfScores = new Map();
  for (const [tok, count] of tf.entries()) {
    const freqRatio = count / Math.max(1, totalTokens);
    tfScores.set(tok, freqRatio > 0.08 ? 0.45 : 1 + Math.log(1 + count));
  }

  const scored = sentences.map((s, idx) => ({
    ...s,
    idx,
    score: scoreSentence(s.text, tfScores, idx, sentences.length),
  }));

  // 1. Big Picture (Simple English overview)
  const tldrPicked = [...scored]
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, cfg.tldrSentences)
    .sort((a, b) => a.idx - b.idx);

  const tldr =
    tldrPicked.length > 0
      ? tldrPicked.map((s) => simplifySpokenEnglish(s.text)).join(' ')
      : simplifySpokenEnglish(sentences[0].text);

  // 2. Simple Dictionary: prioritize terms with real plain-English glossary definitions!
  const termCounts = new Map();
  const termSentence = new Map();
  for (const s of scored) {
    if (s.score < 0) continue;
    for (const tok of extractTechnicalTokens(s.text)) {
      const key = tok.toLowerCase();
      if (key.length < 2) continue;
      const cur = termCounts.get(key) || { display: tok, count: 0, hasGlossary: Boolean(explainConceptSimple(key)) };
      cur.count += 1;
      if (/[A-Z]/.test(tok) && !/[A-Z]/.test(cur.display)) cur.display = tok;
      termCounts.set(key, cur);

      const best = termSentence.get(key);
      if (!best || (DEFINITION_CUES.some((re) => re.test(s.text)) && !DEFINITION_CUES.some((re) => re.test(best.text))) || s.score > best.score) {
        termSentence.set(key, s);
      }
    }
  }

  const usedConceptSentences = new Set();
  const keyConcepts = Array.from(termCounts.entries())
    .sort((a, b) => {
      // Give a mild boost to terms we can explain in plain English via the glossary
      const scoreA = a[1].count + (a[1].hasGlossary ? 1.5 : 0);
      const scoreB = b[1].count + (b[1].hasGlossary ? 1.5 : 0);
      return scoreB - scoreA;
    })
    .slice(0, cfg.maxConcepts)
    .map(([key, info]) => {
      const glossaryDef = explainConceptSimple(key);
      const freshMatch = scored.find(
        (s) =>
          s.score > -5 &&
          !usedConceptSentences.has(s.idx) &&
          new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s.text)
      );
      const ref = freshMatch || termSentence.get(key);
      if (ref) usedConceptSentences.add(ref.idx);
      const videoContext = ref ? simplifySpokenEnglish(ref.text) : '';

      return {
        term: info.display,
        explanation: glossaryDef || videoContext || `Important concept discussed ${info.count} times in this video.`,
        contextInVideo: glossaryDef && videoContext ? videoContext : '',
      };
    });

  // 3. Why it matters (simple framing line)
  const topConceptNames = keyConcepts.slice(0, 3).map((c) => c.term);
  const whyItMatters =
    topConceptNames.length > 0
      ? `Understanding ${topConceptNames.join(', ')} helps you see how this system works under the hood and how to apply it in real projects or interviews.`
      : 'Breaking the topic into small, plain-English steps makes it easier to remember and apply in real code.';

  // 4. Commands, Code & Formulas (with plain-English explanations!)
  const codeMap = new Map();
  for (const s of sentences) {
    COMMAND_OR_CODE_PATTERN.lastIndex = 0;
    let m;
    while ((m = COMMAND_OR_CODE_PATTERN.exec(s.text)) !== null) {
      const snippet = m[0].replace(/^`|`$/g, '').trim();
      if (snippet.length >= 3 && snippet.length <= 60 && !codeMap.has(snippet)) {
        codeMap.set(snippet, {
          snippet,
          explanation: explainCodeOrCommandSimple(snippet),
        });
      }
      if (codeMap.size >= 12) break;
    }
    if (codeMap.size >= 12) break;
  }
  const codeAndCommands = Array.from(codeMap.values());

  // 5. Detailed Section-by-Section Walkthrough
  const sections = [];
  const hasUsableChapters = hasTranscript && chapters.length >= 2;
  const maxSeenTime = segments.length > 0 ? Math.max(...segments.map((s) => s.start || 0)) : Infinity;

  if (hasUsableChapters) {
    const chosenChapters = chapters.filter((ch) => ch.start <= maxSeenTime + 5).slice(0, cfg.maxSections);
    for (let i = 0; i < chosenChapters.length; i++) {
      const ch = chosenChapters[i];
      const nextStart = i + 1 < chosenChapters.length ? chosenChapters[i + 1].start : Infinity;
      const inChapter = scored.filter((s) => s.start >= ch.start && s.start < nextStart && s.score > -5);
      if (inChapter.length === 0) continue;
      const top = [...inChapter]
        .sort((a, b) => b.score - a.score)
        .slice(0, cfg.bulletsPerSection)
        .sort((a, b) => a.idx - b.idx);
      sections.push({
        title: ch.title,
        timestamp: ch.start,
        simpleSummary: buildPlainSectionSummary(top, ch.title),
        bullets: top.map((x) => simplifySpokenEnglish(x.text)).filter(Boolean),
      });
    }
  } else {
    const numBuckets = Math.min(cfg.maxSections, Math.max(1, Math.ceil(scored.length / 6)));
    const bucketSize = Math.ceil(scored.length / numBuckets);
    for (let b = 0; b < numBuckets; b++) {
      const slice = scored.slice(b * bucketSize, (b + 1) * bucketSize).filter((s) => s.score > -5);
      if (slice.length === 0) continue;
      const top = [...slice]
        .sort((a, b) => b.score - a.score)
        .slice(0, cfg.bulletsPerSection)
        .sort((a, b) => a.idx - b.idx);
      const secTitle = buildOfflineSectionTitle(slice, b, numBuckets);
      sections.push({
        title: secTitle,
        timestamp: hasTranscript ? slice[0].start : null,
        simpleSummary: buildPlainSectionSummary(top, secTitle),
        bullets: top.map((x) => simplifySpokenEnglish(x.text)).filter(Boolean),
      });
    }
  }

  // 6. Key Takeaways (distinct from TL;DR when possible)
  const tldrIndices = new Set(tldrPicked.map((x) => x.idx));
  const takeawayPool = [...scored].filter((s) => s.score > 0 && !tldrIndices.has(s.idx));
  const takeawaySource = takeawayPool.length > 0 ? takeawayPool : scored.filter((s) => s.score > -5);
  const takeaways = takeawaySource
    .sort((a, b) => b.score - a.score)
    .slice(0, cfg.maxTakeaways)
    .sort((a, b) => a.idx - b.idx)
    .map((s) => simplifySpokenEnglish(s.text))
    .filter(Boolean);

  // 7. Practice Questions (with helpful simple-English hints!)
  const reviewQuestions = keyConcepts.slice(0, cfg.maxQuestions).map((c) => ({
    question: `In your own simple words, what is **${c.term}** and how was it used in this video?`,
    hint: c.explanation.slice(0, 140) + (c.explanation.length > 140 ? '…' : ''),
  }));
  if (reviewQuestions.length === 0) {
    reviewQuestions.push({
      question: `How would you explain "${meta.title || 'this topic'}" to a beginner in 2 simple sentences?`,
      hint: tldr.slice(0, 140) + (tldr.length > 140 ? '…' : ''),
    });
  }

  // 8. Quick Revision Cheat Sheet
  const cheatSheet = [];
  if (keyConcepts.length > 0) {
    cheatSheet.push(`Main ideas covered: ${keyConcepts.slice(0, 6).map((c) => c.term).join(', ')}.`);
  }
  for (const s of sections.slice(0, 4)) {
    const ts = typeof s.timestamp === 'number' ? `[${formatTimestamp(s.timestamp)}] ` : '';
    cheatSheet.push(`${ts}**${s.title}:** ${s.simpleSummary}`);
  }
  if (takeaways.length > 0) {
    cheatSheet.push(`Remember: ${takeaways[0]}`);
  }

  return {
    tldr,
    whyItMatters,
    keyConcepts,
    sections,
    codeAndCommands,
    takeaways,
    reviewQuestions,
    cheatSheet,
    tags: keyConcepts.slice(0, 6).map((c) => c.term),
    coverage: hasTranscript ? (isLive ? 'live-transcript' : 'transcript') : 'description-only',
  };
}

function sampleTranscriptForLlm(segments, meta, maxChars = 26000) {
  if (!Array.isArray(segments) || segments.length === 0) {
    return (meta.description || '').slice(0, 6000);
  }
  const full = segmentsToPlainText(segments, true);
  if (full.length <= maxChars) return full;

  const lines = full.split('\n');
  const ratio = maxChars / full.length;
  const targetLines = Math.max(40, Math.floor(lines.length * ratio));
  const step = lines.length / targetLines;
  const sampled = [];
  for (let i = 0; i < targetLines; i++) {
    const idx = Math.min(lines.length - 1, Math.floor(i * step));
    sampled.push(lines[idx]);
  }
  return sampled.join('\n').slice(0, maxChars);
}

function buildLlmPrompts(payload, settings) {
  const meta = payload.meta || {};
  const isLive = Boolean(payload.isLive);
  const styleHints = {
    simple:
      'Write in VERY SIMPLE, FRIENDLY, EASY-TO-UNDERSTAND ENGLISH (like a great tutor teaching a beginner student). Use short clear sentences. Whenever you use a technical term, immediately explain it in plain everyday words and add a quick real-life analogy or simple example where helpful. Explain HOW it works step by step and WHY it matters. Do NOT copy messy spoken filler or leave jargon unexplained.',
    balanced:
      'Write in clear, simple English suitable for university students. Explain each concept plainly with examples and practical context while keeping terminology accurate.',
    technical:
      'Write crisp, structured technical study notes focusing on accuracy, architecture, complexity, and edge cases while keeping phrasing easy to read.',
  };
  const depthHints = {
    concise: 'Keep it compact yet crystal clear (2-sentence Big Picture, 5-6 terms, 3-5 sections with 2-3 bullets each, 4 takeaways, 3 practice questions).',
    standard: 'Provide complete, well-explained study notes (3-4 sentence Big Picture, 6-8 terms, 4-7 sections with 3 bullets each, 5-6 takeaways, 4 practice questions with hints).',
    detailed: 'Provide thorough, complete, richly explained notes covering EVERY major idea taught so far (4-sentence Big Picture, 8-12 terms with plain-English meaning + analogy/context, 6-10 sections with simpleSummary + 3-4 clear bullets each, 6-8 takeaways, 5 practice questions with hints, and a short Cheat Sheet).',
  };

  const liveNote = isLive
    ? `\nIMPORTANT: The student is CURRENTLY watching this video live (${formatTimestamp(payload.watchedSec || 0)} watched so far). Summarize everything taught SO FAR clearly and completely — do not invent later parts that are not in the transcript below.`
    : '\nSummarize the COMPLETE video thoroughly so the student does not need to rewatch it to revise.';

  const chaptersText =
    Array.isArray(meta.chapters) && meta.chapters.length > 0
      ? `\nDetected chapters:\n${meta.chapters.map((c) => `- [${formatTimestamp(c.start)}] ${c.title}`).join('\n')}`
      : '';
  const transcriptText = sampleTranscriptForLlm(payload.segments, meta);
  const custom = settings.customInstructions?.trim()
    ? `\nAdditional student instructions: ${settings.customInstructions.trim()}`
    : '';

  const systemPrompt =
    'You are a patient, crystal-clear computer science and engineering teacher. ' +
    'Your superpower is turning confusing technical videos into simple, easy-to-understand English notes that any student can read and instantly grasp. ' +
    styleHints[settings.explanationStyle || 'simple'] +
    ' Omit greetings, sponsor reads, and filler. Respond ONLY with valid JSON matching the exact requested schema.';

  const userPrompt = `Create complete, well-explained study notes for this technical video.
${depthHints[settings.noteDepth || 'detailed']}${liveNote}${custom}

Video Title: ${meta.title || 'Unknown'}
Channel / Site: ${meta.channel || meta.siteName || 'Unknown'}
Duration: ${meta.duration ? formatTimestamp(meta.duration) : 'Unknown'}
URL: ${meta.url || 'N/A'}${chaptersText}

Source transcript (${payload.segments?.length ? 'timestamped' : 'description only — note limited coverage'}):
"""
${transcriptText}
"""

Return JSON with this exact schema:
{
  "tldr": "3-4 simple-English sentences explaining what the video teaches and the big idea",
  "whyItMatters": "1-2 simple sentences explaining why this topic matters in real projects or exams",
  "keyConcepts": [
    {
      "term": "Technical word",
      "explanation": "Simple plain-English meaning + everyday analogy if helpful",
      "contextInVideo": "How the speaker actually uses or applies this term in the video"
    }
  ],
  "sections": [
    {
      "title": "Clear section heading",
      "timestamp": 0,
      "simpleSummary": "1-2 easy sentences explaining what this part teaches",
      "bullets": ["Well-explained step or point written in simple English"]
    }
  ],
  "codeAndCommands": [
    { "snippet": "exact command, API call, or Big-O expression", "explanation": "What it does in plain English" }
  ],
  "takeaways": ["Memorable simple-English takeaway rule"],
  "reviewQuestions": [
    { "question": "Clear self-check question", "hint": "Short helpful hint in simple English" }
  ],
  "cheatSheet": ["Ultra-short revision line summarizing the whole topic"],
  "tags": ["short-tag"]
}
Rules: "timestamp" must be a number in seconds (or null). Never fabricate facts missing from the transcript.`;

  return { systemPrompt, userPrompt };
}

function normalizeCodeList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string') {
        const snippet = item.trim();
        return snippet ? { snippet, explanation: explainCodeOrCommandSimple(snippet) } : null;
      }
      if (item && (item.snippet || item.code)) {
        const snippet = String(item.snippet || item.code).trim();
        return snippet
          ? { snippet, explanation: String(item.explanation || explainCodeOrCommandSimple(snippet)).trim() }
          : null;
      }
      return null;
    })
    .filter(Boolean);
}

function normalizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string') {
        const q = item.trim();
        return q ? { question: q, hint: 'Try explaining this in one or two simple sentences.' } : null;
      }
      if (item && (item.question || item.q)) {
        return {
          question: String(item.question || item.q).trim(),
          hint: String(item.hint || '').trim(),
        };
      }
      return null;
    })
    .filter(Boolean);
}

function parseLlmJson(rawText, isLive = false) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Model returned an empty response.');
  }
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) cleaned = fenceMatch[1].trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Model response was not a JSON object.');
  }

  return {
    tldr: String(parsed.tldr || '').trim(),
    whyItMatters: String(parsed.whyItMatters || '').trim(),
    keyConcepts: Array.isArray(parsed.keyConcepts)
      ? parsed.keyConcepts
          .filter((c) => c && (c.term || c.name))
          .map((c) => ({
            term: String(c.term || c.name).trim(),
            explanation: String(c.explanation || c.definition || '').trim(),
            contextInVideo: String(c.contextInVideo || '').trim(),
          }))
      : [],
    sections: Array.isArray(parsed.sections)
      ? parsed.sections
          .filter((s) => s && Array.isArray(s.bullets) && s.bullets.length > 0)
          .map((s) => ({
            title: String(s.title || 'Section').trim(),
            timestamp: typeof s.timestamp === 'number' && Number.isFinite(s.timestamp) ? s.timestamp : null,
            simpleSummary: String(s.simpleSummary || '').trim(),
            bullets: s.bullets.map((b) => String(b).trim()).filter(Boolean),
          }))
      : [],
    codeAndCommands: normalizeCodeList(parsed.codeAndCommands),
    takeaways: Array.isArray(parsed.takeaways)
      ? parsed.takeaways.map((t) => String(t).trim()).filter(Boolean)
      : [],
    reviewQuestions: normalizeQuestions(parsed.reviewQuestions),
    cheatSheet: Array.isArray(parsed.cheatSheet)
      ? parsed.cheatSheet.map((c) => String(c).trim()).filter(Boolean)
      : [],
    tags: Array.isArray(parsed.tags)
      ? parsed.tags.map((t) => String(t).trim()).filter(Boolean)
      : [],
    coverage: isLive ? 'ai-live' : 'ai-complete',
  };
}

async function fetchWithTimeout(url, options, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(prompts, settings, isLive = false) {
  const apiKey = (settings.geminiApiKey || '').trim();
  if (!apiKey) throw new Error('Gemini API key is not configured.');
  const model = encodeURIComponent((settings.geminiModel || 'gemini-2.5-flash').trim());
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: prompts.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompts.userPrompt }] }],
      generationConfig: {
        temperature: 0.25,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  const summaryData = parseLlmJson(text, isLive);
  return { summaryData, mode: 'gemini', modeLabel: `Gemini (${settings.geminiModel || 'gemini-2.5-flash'})` };
}

async function callOpenAICompatible(prompts, settings, isLive = false) {
  const baseUrl = (settings.openaiBaseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const apiKey = (settings.openaiApiKey || '').trim();
  const isLocal = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(baseUrl);
  if (!apiKey && !isLocal) throw new Error('OpenAI-compatible API key is not configured.');
  const model = (settings.openaiModel || 'gpt-4o-mini').trim();
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const endpoint = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;

  const res = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.25,
      messages: [
        { role: 'system', content: prompts.systemPrompt },
        { role: 'user', content: prompts.userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI API HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  const summaryData = parseLlmJson(text, isLive);
  return { summaryData, mode: 'openai', modeLabel: `AI API (${model})` };
}

async function callOllama(prompts, settings, isLive = false) {
  const baseUrl = (settings.ollamaBaseUrl || 'http://localhost:11434').trim().replace(/\/+$/, '');
  const model = (settings.ollamaModel || 'llama3.2').trim();

  const res = await fetchWithTimeout(
    `${baseUrl}/api/chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: prompts.systemPrompt },
          { role: 'user', content: prompts.userPrompt },
        ],
      }),
    },
    60000
  );

  if (!res.ok) {
    if (res.status === 403) {
      throw new Error('Ollama blocked extension origin (403). Start Ollama with OLLAMA_ORIGINS=chrome-extension://*');
    }
    const errText = await res.text().catch(() => '');
    throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`);
  }
  const data = await res.json();
  const text = data?.message?.content || '';
  const summaryData = parseLlmJson(text, isLive);
  return { summaryData, mode: 'ollama', modeLabel: `Ollama (${model})` };
}

async function tryChromeBuiltInSummarizer(payload) {
  if (typeof Summarizer === 'undefined') return null;
  try {
    const availability = await Promise.race([
      Summarizer.availability({
        type: 'key-points',
        format: 'markdown',
        length: 'long',
        outputLanguage: 'en',
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Chrome AI availability timeout')), 2000)),
    ]);
    // Only use when model is already ready locally; never stall waiting on a multi-GB download
    if (availability !== 'available') return null;
    const text = sampleTranscriptForLlm(payload.segments, payload.meta || {}, 16000);
    if (text.length < 120) return null;

    const summarizer = await Summarizer.create({
      type: 'key-points',
      format: 'markdown',
      length: 'long',
      expectedInputLanguages: ['en'],
      outputLanguage: 'en',
      sharedContext: `Explain the technical video "${payload.meta?.title || 'Technical Video'}" in very simple, friendly English for a student.`,
    });
    const out = await Promise.race([
      summarizer.summarize(text),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Chrome AI timeout')), 8000)),
    ]);
    if (typeof summarizer.destroy === 'function') summarizer.destroy();
    const bullets = String(out || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*[-*•\d.]+\s*/, '').trim())
      .filter((l) => l.length > 10);
    if (bullets.length === 0) return null;

    const offline = summarizeOffline(payload, { noteDepth: 'detailed' });
    return {
      summaryData: {
        ...offline,
        tldr: bullets.slice(0, 3).join(' '),
        takeaways: bullets.slice(0, 8),
        coverage: payload.isLive ? 'live-transcript' : 'transcript',
      },
      mode: 'chrome-ai',
      modeLabel: 'Chrome Built-in AI (Simple English)',
    };
  } catch {
    return null;
  }
}

export function buildStudyMarkdown(summaryData, meta = {}, modeLabel = 'Simple English Notes', fallbackReason = '', options = {}) {
  const lines = [];
  const title = meta.title || 'Technical Video Notes';
  const updatedIso = meta.completedAt || new Date().toISOString();
  const updatedDate = updatedIso.slice(0, 10);
  const isLive = Boolean(options.isLive);
  const watchedSec = Number(options.watchedSec) || 0;
  const duration = Number(meta.duration) || 0;
  const liveScope = options.liveScope || 'watched';

  lines.push(`# ${title}`);
  lines.push('');

  if (isLive) {
    if (liveScope === 'full' && duration > 0) {
      lines.push(`- **Status:** 🟢 Live preview — Full video transcript summarized (currently at ${formatTimestamp(watchedSec)} / ${formatTimestamp(duration)})`);
    } else if (duration > 0) {
      const pct = Math.min(100, Math.round((watchedSec / duration) * 100));
      lines.push(`- **Status:** 🔴 Live Updating — Covered **00:00 – ${formatTimestamp(watchedSec)}** of ${formatTimestamp(duration)} (${pct}% watched)`);
    } else {
      lines.push(`- **Status:** 🔴 Live Updating — Covered **00:00 – ${formatTimestamp(watchedSec)}**`);
    }
  } else {
    lines.push('- **Status:** ✅ Complete Study Notes');
  }

  if (meta.url) lines.push(`- **Source:** [${meta.siteName || meta.url}](${meta.url})`);
  if (meta.channel) lines.push(`- **Channel / Instructor:** ${meta.channel}`);
  if (duration > 0) lines.push(`- **Video Duration:** ${formatTimestamp(duration)}`);
  lines.push(`- **Updated:** ${updatedDate}`);
  lines.push(`- **Summarized with:** ${modeLabel}`);
  if (meta.transcriptSource) lines.push(`- **Transcript source:** ${meta.transcriptSource}`);
  if (Array.isArray(summaryData?.tags) && summaryData.tags.length > 0) {
    lines.push(`- **Key Topics:** ${summaryData.tags.map((t) => `\`${t}\``).join(', ')}`);
  }
  lines.push('');

  if (fallbackReason) {
    lines.push(`> **Note:** Generated with built-in Simple English Notes because the AI provider was unavailable (${fallbackReason}).`);
    lines.push('');
  }
  if (summaryData?.coverage === 'listening') {
    lines.push('> **Live status:** Listening for captions from this video. Keep CC captions turned on and notes will keep updating automatically while you watch.');
    lines.push('');
  } else if (summaryData?.coverage === 'metadata-only') {
    lines.push('> **Coverage notice:** No captions were detected on this video. Enable CC captions while watching or paste the transcript in StudyZip for complete simple-English explanations.');
    lines.push('');
  } else if (summaryData?.coverage === 'description-only') {
    lines.push('> **Coverage notice:** Built from the video description because spoken captions were not accessible yet.');
    lines.push('');
  }

  lines.push('## Big Picture (In Simple English)');
  lines.push(summaryData?.tldr || 'No overview generated yet.');
  if (summaryData?.whyItMatters) {
    lines.push('');
    lines.push(`**Why it matters:** ${summaryData.whyItMatters}`);
  }
  lines.push('');

  if (Array.isArray(summaryData?.keyConcepts) && summaryData.keyConcepts.length > 0) {
    lines.push('## Simple Dictionary (Technical Words Explained)');
    for (const c of summaryData.keyConcepts) {
      lines.push(`- **${c.term}** — ${c.explanation}`);
      if (c.contextInVideo) {
        lines.push(`  - *In this video:* ${c.contextInVideo}`);
      }
    }
    lines.push('');
  }

  if (Array.isArray(summaryData?.sections) && summaryData.sections.length > 0) {
    lines.push('## Step-by-Step Section Notes');
    for (const s of summaryData.sections) {
      let heading = `### ${s.title}`;
      if (typeof s.timestamp === 'number' && Number.isFinite(s.timestamp)) {
        const ts = formatTimestamp(s.timestamp);
        const link = buildTimestampUrl(meta.url, s.timestamp);
        heading = link && link !== meta.url ? `### [${ts}](${link}) — ${s.title}` : `### ${ts} — ${s.title}`;
      }
      lines.push(heading);
      if (s.simpleSummary) {
        lines.push(`*In simple words:* ${s.simpleSummary}`);
        lines.push('');
      }
      for (const b of s.bullets) {
        lines.push(`- ${b}`);
      }
      lines.push('');
    }
  }

  if (Array.isArray(summaryData?.codeAndCommands) && summaryData.codeAndCommands.length > 0) {
    lines.push('## Commands, Code & Formulas (Explained)');
    for (const item of summaryData.codeAndCommands) {
      if (typeof item === 'string') {
        lines.push(`- \`${item}\``);
      } else if (item?.snippet) {
        lines.push(`- \`${item.snippet}\` — ${item.explanation || explainCodeOrCommandSimple(item.snippet)}`);
      }
    }
    lines.push('');
  }

  if (Array.isArray(summaryData?.takeaways) && summaryData.takeaways.length > 0) {
    lines.push('## Key Takeaways to Remember');
    for (const t of summaryData.takeaways) {
      lines.push(`- ${t}`);
    }
    lines.push('');
  }

  if (Array.isArray(summaryData?.reviewQuestions) && summaryData.reviewQuestions.length > 0) {
    lines.push('## Practice Questions (with Hints)');
    summaryData.reviewQuestions.forEach((q, idx) => {
      if (typeof q === 'string') {
        lines.push(`${idx + 1}. ${q}`);
      } else if (q?.question) {
        lines.push(`${idx + 1}. ${q.question}`);
        if (q.hint) lines.push(`   - *Hint:* ${q.hint}`);
      }
    });
    lines.push('');
  }

  if (Array.isArray(summaryData?.cheatSheet) && summaryData.cheatSheet.length > 0) {
    lines.push('## Quick Revision Cheat Sheet');
    for (const line of summaryData.cheatSheet) {
      lines.push(`- ${line}`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push(
    isLive
      ? '*Live notes updating continuously with StudyZip v2.0 — Simple-English Technical Video Summarizer.*'
      : '*Complete study notes generated by StudyZip v2.0 — Simple-English Technical Video Summarizer.*'
  );
  lines.push('');

  return lines.join('\n');
}

export function buildBundleReadme(items) {
  const lines = [
    '# StudyZip — Course Notes Bundle',
    '',
    `Exported on **${new Date().toISOString().slice(0, 10)}** (${items.length} video${items.length === 1 ? '' : 's'}).`,
    '',
    '## Included Notes',
    '',
  ];
  items.forEach((item, idx) => {
    const fileName = item.zipEntryName || `${item.slug || 'video'}-notes.md`;
    const duration = item.meta?.duration ? ` (${formatTimestamp(item.meta.duration)})` : '';
    const status = item.isLive ? ' *(Live Snapshot)*' : '';
    lines.push(`${idx + 1}. [${item.meta?.title || 'Untitled Video'}](./${fileName})${duration}${status}`);
    if (item.summaryData?.tldr) {
      lines.push(`   - ${item.summaryData.tldr.slice(0, 180)}${item.summaryData.tldr.length > 180 ? '…' : ''}`);
    }
  });
  lines.push('');
  lines.push('---');
  lines.push('*Generated by StudyZip v2.0 — Live Technical Video Summarizer.*');
  return lines.join('\n');
}

export async function summarizeVideo(payload, rawSettings) {
  const settings = mergeSettings(rawSettings);
  const isLive = Boolean(payload.isLive);
  const watchedSec = Number(payload.watchedSec) || 0;
  const liveScope = payload.liveScope || settings.liveScope || 'watched';
  const meta = {
    ...(payload.meta || {}),
    completedAt: payload.meta?.completedAt || new Date().toISOString(),
  };
  const hasContent =
    (Array.isArray(payload.segments) && payload.segments.length > 0) ||
    (meta.description && meta.description.trim().length > 40);

  // Fast local-only path for frequent real-time live ticks (zero API cost / zero lag)
  const skipRemoteAi = Boolean(payload.localOnly);

  let result = null;
  let fallbackReason = '';
  const prompts = hasContent && !skipRemoteAi ? buildLlmPrompts({ ...payload, meta, isLive, watchedSec }, settings) : null;

  const tryProvider = async (name) => {
    if (name === 'gemini') return await callGemini(prompts, settings, isLive);
    if (name === 'openai') return await callOpenAICompatible(prompts, settings, isLive);
    if (name === 'ollama') return await callOllama(prompts, settings, isLive);
    return null;
  };

  if (hasContent && !skipRemoteAi && settings.provider !== 'offline') {
    if (settings.provider === 'gemini' || settings.provider === 'openai' || settings.provider === 'ollama') {
      try {
        result = await tryProvider(settings.provider);
      } catch (err) {
        fallbackReason = err?.message || String(err);
      }
    } else {
      const candidates = [];
      if (settings.geminiApiKey?.trim()) candidates.push('gemini');
      const openaiLocal = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(
        (settings.openaiBaseUrl || '').trim()
      );
      if (settings.openaiApiKey?.trim() || (openaiLocal && settings.openaiBaseUrl?.trim())) {
        candidates.push('openai');
      }
      if (settings.ollamaEnabled) candidates.push('ollama');

      for (const candidate of candidates) {
        try {
          result = await tryProvider(candidate);
          break;
        } catch (err) {
          fallbackReason = fallbackReason ? `${fallbackReason}; ${err.message}` : err.message;
        }
      }

      if (!result && candidates.length === 0) {
        result = await tryChromeBuiltInSummarizer({ ...payload, meta, isLive });
      }
    }
  }

  if (!result) {
    result = {
      summaryData: summarizeOffline({ ...payload, meta, isLive }, settings),
      mode: 'offline',
      modeLabel: isLive ? 'Simple English • Live' : 'Simple English Notes',
    };
  }

  const markdown = buildStudyMarkdown(result.summaryData, meta, result.modeLabel, fallbackReason, {
    isLive,
    watchedSec,
    liveScope,
  });

  return {
    markdown,
    summaryData: result.summaryData,
    mode: result.mode,
    modeLabel: result.modeLabel,
    fallbackReason,
    generatedAt: meta.completedAt,
    isLive,
    watchedSec,
  };
}

export async function testProviderConnection(rawSettings) {
  const settings = mergeSettings(rawSettings);
  const started = Date.now();
  const samplePrompt = {
    systemPrompt: 'Respond ONLY with valid JSON: {"tldr":"Connection successful","whyItMatters":"Ready","keyConcepts":[],"sections":[],"codeAndCommands":[],"takeaways":[],"reviewQuestions":[],"cheatSheet":[],"tags":["ok"]}',
    userPrompt: 'Return the JSON confirmation.',
  };

  let target = settings.provider;
  if (target === 'auto') {
    if (settings.geminiApiKey?.trim()) target = 'gemini';
    else if (settings.openaiApiKey?.trim()) target = 'openai';
    else if (settings.ollamaEnabled) target = 'ollama';
    else return { ok: true, message: 'No API key configured — Hybrid Auto will use Chrome Built-in AI or Simple English Offline Notes.', latencyMs: 0 };
  }
  if (target === 'offline') {
    return { ok: true, message: 'Simple English Offline mode needs no connection and is ready.', latencyMs: 0 };
  }

  try {
    let out;
    if (target === 'gemini') out = await callGemini(samplePrompt, settings, false);
    else if (target === 'openai') out = await callOpenAICompatible(samplePrompt, settings, false);
    else if (target === 'ollama') out = await callOllama(samplePrompt, settings, false);
    return {
      ok: true,
      message: `Connected to ${out.modeLabel} successfully!`,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      message: err?.message || String(err),
      latencyMs: Date.now() - started,
    };
  }
}
