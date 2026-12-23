// Safe Markdown DOM renderer (zero innerHTML for untrusted text) + optional HTML & CSV exporters.

function isSafeHref(url) {
  if (!url) return false;
  const trimmed = String(url).trim();
  if (trimmed.startsWith('#')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function appendInline(parent, text) {
  const source = String(text || '');
  // Matches: [label](url with optional balanced parens), `code`, **bold**, *italic*
  const tokenRegex = /\[([^\]]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\n]+)\*/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(source.slice(lastIndex, match.index)));
    }
    if (match[1] !== undefined && match[2] !== undefined) {
      if (isSafeHref(match[2])) {
        const a = document.createElement('a');
        a.textContent = match[1];
        a.href = match[2];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        parent.appendChild(a);
      } else {
        parent.appendChild(document.createTextNode(match[1]));
      }
    } else if (match[3] !== undefined) {
      const code = document.createElement('code');
      code.textContent = match[3];
      parent.appendChild(code);
    } else if (match[4] !== undefined) {
      const strong = document.createElement('strong');
      appendInline(strong, match[4]);
      parent.appendChild(strong);
    } else if (match[5] !== undefined) {
      const em = document.createElement('em');
      appendInline(em, match[5]);
      parent.appendChild(em);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < source.length) {
    parent.appendChild(document.createTextNode(source.slice(lastIndex)));
  }
}

export function renderMarkdownInto(container, markdown) {
  container.textContent = '';
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');

  let i = 0;
  let currentList = null;
  let currentListTag = '';

  const closeList = () => {
    currentList = null;
    currentListTag = '';
  };

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      closeList();
      i += 1;
      continue;
    }

    // Fenced code block
    if (line.startsWith('```')) {
      closeList();
      const lang = line.slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      if (lang) code.dataset.lang = lang;
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      container.appendChild(pre);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
      closeList();
      container.appendChild(document.createElement('hr'));
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = Math.min(4, headingMatch[1].length);
      const h = document.createElement(`h${level}`);
      appendInline(h, headingMatch[2]);
      container.appendChild(h);
      i += 1;
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      closeList();
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const bq = document.createElement('blockquote');
      appendInline(bq, quoteLines.join(' '));
      container.appendChild(bq);
      continue;
    }

    // Unordered list item
    const ulMatch = rawLine.match(/^\s*[-*+]\s+(.+)$/);
    if (ulMatch) {
      if (currentListTag !== 'ul') {
        currentList = document.createElement('ul');
        currentListTag = 'ul';
        container.appendChild(currentList);
      }
      const li = document.createElement('li');
      appendInline(li, ulMatch[1]);
      currentList.appendChild(li);
      i += 1;
      continue;
    }

    // Ordered list item
    const olMatch = rawLine.match(/^\s*\d+\.\s+(.+)$/);
    if (olMatch) {
      if (currentListTag !== 'ol') {
        currentList = document.createElement('ol');
        currentListTag = 'ol';
        container.appendChild(currentList);
      }
      const li = document.createElement('li');
      appendInline(li, olMatch[1]);
      currentList.appendChild(li);
      i += 1;
      continue;
    }

    // Paragraph
    closeList();
    const paraLines = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith('#') ||
        next.startsWith('```') ||
        next.startsWith('>') ||
        /^\s*[-*+]\s+/.test(lines[i]) ||
        /^\s*\d+\.\s+/.test(lines[i]) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(next)
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    const p = document.createElement('p');
    appendInline(p, paraLines.join(' '));
    container.appendChild(p);
  }
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineMarkdownToEscapedHtml(text) {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

export function buildPrintableHtml(markdown, meta = {}) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const htmlParts = [];
  let inList = null;
  let inCode = false;
  let codeBuf = [];

  const closeList = () => {
    if (inList) {
      htmlParts.push(`</${inList}>`);
      inList = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('```')) {
      closeList();
      if (inCode) {
        htmlParts.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(raw);
      continue;
    }
    if (!line) {
      closeList();
      continue;
    }
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
      closeList();
      htmlParts.push('<hr>');
      continue;
    }
    const hm = line.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      closeList();
      const lvl = hm[1].length;
      htmlParts.push(`<h${lvl}>${inlineMarkdownToEscapedHtml(hm[2])}</h${lvl}>`);
      continue;
    }
    if (line.startsWith('>')) {
      closeList();
      htmlParts.push(`<blockquote>${inlineMarkdownToEscapedHtml(line.replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }
    const ul = raw.match(/^\s*[-*+]\s+(.+)$/);
    if (ul) {
      if (inList !== 'ul') {
        closeList();
        inList = 'ul';
        htmlParts.push('<ul>');
      }
      htmlParts.push(`<li>${inlineMarkdownToEscapedHtml(ul[1])}</li>`);
      continue;
    }
    const ol = raw.match(/^\s*\d+\.\s+(.+)$/);
    if (ol) {
      if (inList !== 'ol') {
        closeList();
        inList = 'ol';
        htmlParts.push('<ol>');
      }
      htmlParts.push(`<li>${inlineMarkdownToEscapedHtml(ol[1])}</li>`);
      continue;
    }
    closeList();
    htmlParts.push(`<p>${inlineMarkdownToEscapedHtml(line)}</p>`);
  }
  closeList();
  if (inCode) {
    htmlParts.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
  }

  const title = escapeHtml(meta.title || 'Study Notes');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} — StudyZip Notes</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 820px; margin: 2rem auto; padding: 0 1.5rem; line-height: 1.65; }
  h1 { font-size: 1.85rem; margin-bottom: 0.5rem; color: #1e1b4b; border-bottom: 2px solid #6366f1; padding-bottom: 0.45rem; }
  h2 { font-size: 1.25rem; margin-top: 1.75rem; color: #312e81; }
  h3 { font-size: 1.05rem; margin-top: 1.2rem; color: #0f172a; }
  a { color: #4f46e5; text-decoration: none; }
  a:hover { text-decoration: underline; }
  blockquote { margin: 1rem 0; padding: 0.75rem 1rem; border-left: 4px solid #6366f1; background: #eef2ff; border-radius: 0 8px 8px 0; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #f1f5f9; padding: 0.12rem 0.35rem; border-radius: 4px; font-size: 0.9em; }
  pre { background: #0f172a; color: #e2e8f0; padding: 1rem; border-radius: 8px; overflow-x: auto; }
  pre code { background: transparent; color: inherit; padding: 0; }
  li { margin: 0.3rem 0; }
  hr { border: none; border-top: 1px solid #e2e8f0; margin: 1.5rem 0; }
  @media print { body { margin: 0; max-width: none; } }
</style>
</head>
<body>
${htmlParts.join('\n')}
</body>
</html>`;
}

function escapeCsvCell(value) {
  let s = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  // Prevent CSV formula injection when opened in spreadsheet tools
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export function buildFlashcardsCsv(summaryData, meta = {}) {
  const rows = [['Question', 'Answer', 'Source']];
  const source = meta.title || meta.url || 'Video';

  if (Array.isArray(summaryData?.keyConcepts)) {
    for (const c of summaryData.keyConcepts) {
      if (!c?.term || !c?.explanation) continue;
      rows.push([`What is ${c.term}?`, c.explanation, source]);
    }
  }

  if (Array.isArray(summaryData?.reviewQuestions)) {
    for (const q of summaryData.reviewQuestions) {
      if (!q) continue;
      if (typeof q === 'string') {
        rows.push([q, summaryData?.tldr || 'Review the section notes for this video.', source]);
      } else if (q.question) {
        rows.push([q.question, q.hint || summaryData?.tldr || 'Review the section notes for this video.', source]);
      }
    }
  }

  return rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n');
}
