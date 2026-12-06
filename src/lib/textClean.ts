/**
 * Sanitizes extracted PDF/OCR/document text by removing cover-art OCR gibberish,
 * Table-of-Contents dot/bullet leader runs, repeating page headers & footers,
 * control characters, and boilerplate front-matter so summaries, TL;DRs,
 * key insights, chapters, and AI prompts carry real explanatory context.
 */

const DOT_LEADER_REGEX = /(?:[.\u2022\u00B7\u2026\u25CF\u25AA\u2219_]\s*){4,}/g;
const LONG_SYMBOL_RUN_REGEX = /[~`^|•·…▪■□◆◇★☆]{3,}/g;
const REAL_WORD_REGEX = /\b[a-zA-Z]{3,}\b/g;

const CLI_ALLOW_REGEX =
  /\b(?:nmap|tcpdump|tshark|openssl|curl|wget|ssh|scp|netstat|iptables|chmod|chown|grep|awk|sed|find|python3?|bash|sh|powershell|pwsh|cmd|netsh|reg|wmic|sc|icacls|certutil|wevtutil|sqlmap|nikto|gobuster|ffuf|hydra|john|hashcat|msfvenom|msfconsole|metasploit|nc|ncat|socat|dig|nslookup|whois|arp|route|ip|ss|ps|kill|sudo|su|tar|zip|unzip|base64|xxd|strings|objdump|gdb|radare2|git|docker|kubectl|jq|aws|az|gcloud|osqueryi|Get-|Set-|Invoke-)\b/i;

const BOILERPLATE_PATTERNS = [
  /all rights reserved/i,
  /no part of this (?:work|book|publication|document) may be reproduced/i,
  /isbn[-\s]?(?:10|13)\s*[:]/i,
  /copyright\s*(?:©|\(c\))?\s*\d{4}/i,
  /without (?:the )?prior written permission/i,
  /library of congress cataloging/i,
  /printed in the united states/i,
  /modified without permission/i,
  /first (?:edition|printing)\s*[:,\s]*\d{4}/i,
  /reports on computer systems technology/i,
  /certain commercial entities, equipment, or materials may be identified/i,
  /national institute of standards and technology\s+special publication/i,
  /u\.s\.\s*department of commerce/i,
  /joint task force transformation initiative/i,
  /computer security division/i,
  /information technology laboratory/i,
];

const AGENCY_OR_HEADER_LINE_PATTERNS = [
  /^(?:nist\s+)?special\s+publication\s+\d+[-–]\d+/i,
  /^computer\s+security\s+division\b/i,
  /^information\s+technology\s+laboratory\b/i,
  /^national\s+institute\s+of\s+standards\b/i,
  /^u\.?\s*s\.?\s*department\s+of\s+commerce\b/i,
  /^joint\s+task\s+force\b/i,
  /^guide\s+for\s+conducting\b/i,
  /^(?:page|p\.?|pp\.?)\s*[ivxlcdm0-9]+$/i,
  /^(?:chapter|section|appendix|part)\s+[a-z0-9ivxlcdm]+\s*$/i,
  /^revision\s+\d+(?:\.\d+)?$/i,
  /^(?:table\s+of\s+contents|contents|list\s+of\s+(?:tables|figures)|acknowledgments?|errata|change\s+log|authority|foreword|preface|glossary|references|bibliography|index)\s*$/i,
];

const EXPLANATORY_VERB_REGEX =
  /\b(?:is|are|was|were|be|being|been|has|have|had|do|does|did|can|could|may|might|must|shall|should|will|would|provides?|defines?|establishes?|identifies?|determines?|enables?|disables?|requires?|helps?|allows?|describes?|consists?|includes?|focuses?|uses?|used|supports?|mitigates?|evaluates?|assesses?|produces?|results?|ensures?|applies?|represents?|contains?|involves?|addresses?|explains?|demonstrates?|maintains?|reduces?|protects?|detects?|prevents?|monitors?|manages?|guides?|specifies?|recommends?|implements?|performs?|conducts?|integrates?|connects?|links?|affects?|impacts?|depends?|enforces?|follows?|configures?|verif(?:y|ies)|checks?|avoids?|inspects?|correlates?|baselines?|rotates?|captures?|forwards?|isolates?|documents?|watches?|runs?|keeps?|sets?|validates?|restricts?|blocks?|logs?|tracks?|alerts?|audits?|encrypts?|signs?|scans?|tests?|reviews?|limits?|segments?|turns?|stands?)\b/i;

const TITLE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'onto', 'upon',
  'about', 'over', 'under', 'between', 'through', 'during', 'before', 'after',
  'such', 'than', 'then', 'when', 'where', 'which', 'while', 'their', 'there',
  'these', 'those', 'have', 'been', 'will', 'would', 'should', 'could', 'must',
  'shall', 'using', 'used', 'based', 'special', 'publication', 'revision', 'guide',
  'nist', 'page', 'chapter', 'section', 'document', 'report',
]);

export function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[–—-]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenJaccard(a: string, b: string): number {
  const tokA = new Set(
    normalizeForComparison(a)
      .split(' ')
      .filter((t) => t.length >= 3)
  );
  const tokB = new Set(
    normalizeForComparison(b)
      .split(' ')
      .filter((t) => t.length >= 3)
  );
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let inter = 0;
  for (const t of tokA) {
    if (tokB.has(t)) inter += 1;
  }
  const union = tokA.size + tokB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function normalizeHeaderKey(line: string): string {
  return line
    .toLowerCase()
    .replace(/\b(?:page|p\.?|pp\.?)\s*[ivxlcdm0-9]+\b/gi, 'page #')
    .replace(/\b\d+(?:\.\d+)*\b/g, '#')
    .replace(/[–—\-|:•·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if a single line looks like Tesseract/PDF cover-art OCR gibberish
 * (e.g. ":E j '- 9rz1 H ~ 0:: <r: C) >-1 u ,..., E- J':q !") rather than real prose or CLI syntax.
 */
export function isOcrNoiseLine(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line) return true;
  if (CLI_ALLOW_REGEX.test(line)) return false;

  const realWords = line.match(REAL_WORD_REGEX) ?? [];
  const compact = line.replace(/\s+/g, '');
  if (!compact) return true;

  const alphaNumCount = (compact.match(/[a-zA-Z0-9]/g) ?? []).length;
  if (alphaNumCount === 0) return true;

  const symbolCount = compact.length - alphaNumCount;
  const symbolRatio = symbolCount / compact.length;

  if (symbolRatio > 0.34 && realWords.length < 2) {
    return true;
  }

  const tokens = line.split(/\s+/).filter(Boolean);
  if (tokens.length >= 4) {
    const noisyTokens = tokens.filter((tok) => {
      if (/^[a-zA-Z]{3,}[.,;:!?]?$/.test(tok)) return false;
      if (/^\d+(?:\.\d+)*$/.test(tok)) return false;
      if (tok.length <= 2) return true;
      if (/[^a-zA-Z0-9\-_/.()]/.test(tok)) return true;
      if (/[0-9][a-zA-Z]+[0-9]|[a-zA-Z][0-9]+[a-zA-Z]/.test(tok) && tok.length <= 5) return true;
      return false;
    });
    if (noisyTokens.length / tokens.length >= 0.6 && realWords.length < 2) {
      return true;
    }
  }

  if (tokens.length <= 3 && realWords.length === 0 && symbolCount >= 2) {
    return true;
  }

  return false;
}

/**
 * Returns true if a candidate line/snippet is just a heading, running header,
 * agency banner, document title echo, caption, or non-explanatory fragment.
 */
export function isHeadingOrTitleFragment(raw: string, docTitle?: string): boolean {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return true;
  if (isOcrNoiseLine(s)) return true;

  for (const rx of AGENCY_OR_HEADER_LINE_PATTERNS) {
    if (rx.test(s) && s.length < 130 && !/[.!?]$/.test(s)) {
      return true;
    }
  }

  // Matches figure/table/box captions
  if (/^(?:table|figure|fig\.?|box|exhibit|appendix)\s+[a-z0-9.\-]+[:\s]/i.test(s) && s.length < 130) {
    return true;
  }

  // Strongly overlaps with the document title itself
  if (docTitle && docTitle.length >= 8) {
    const overlap = tokenJaccard(s, docTitle);
    if (overlap >= 0.68 && s.length < docTitle.length * 1.9) {
      return true;
    }
  }

  const words = s.split(/\s+/).filter(Boolean);
  const alphaWords = words.filter((w) => /[a-zA-Z]{2,}/.test(w));
  if (alphaWords.length < 6) {
    return true;
  }

  const endsWithSentencePunct = /[.!?]["”’)\]]?$/.test(s);
  const hasVerb = EXPLANATORY_VERB_REGEX.test(s);

  // Title-Case or ALL-CAPS headings without real prose structure
  const capitalizedCount = alphaWords.filter((w) => /^[A-Z]/.test(w)).length;
  const capRatio = capitalizedCount / Math.max(1, alphaWords.length);
  if (capRatio >= 0.65 && (!endsWithSentencePunct || !hasVerb)) {
    return true;
  }

  // No verb and no sentence punctuation -> fragment/heading
  if (!hasVerb && !endsWithSentencePunct) {
    return true;
  }

  return false;
}

/**
 * Cleans raw extracted PDF/OCR text: strips control chars, normalizes ligatures,
 * replaces dot/bullet TOC leaders with clean spacing, and removes OCR gibberish lines.
 */
export function sanitizeExtractedText(raw: string): string {
  if (!raw) return '';

  const normalized = raw
    .replace(/\uFFFD/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/ﬀ/g, 'ff')
    .replace(/ﬃ/g, 'ffi')
    .replace(/ﬄ/g, 'ffl')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const cleanedLines: string[] = [];

  for (const originalLine of normalized.split('\n')) {
    let line = originalLine
      .replace(DOT_LEADER_REGEX, ' — ')
      .replace(LONG_SYMBOL_RUN_REGEX, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s*—\s*(?:—\s*)+/g, ' — ')
      .replace(/^[\s—.\u2022\u00B7]+$/, '')
      .trim();

    if (!line) {
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== '') {
        cleanedLines.push('');
      }
      continue;
    }

    if (isOcrNoiseLine(line)) {
      continue;
    }

    cleanedLines.push(line);
  }

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Detects and removes repeating running headers and footers across multi-page PDFs
 * (e.g. "Special Publication 800-30 Guide for Conducting Risk Assessments",
 * "Computer Security Division", "PAGE 15") — handles BOTH newline-separated text
 * and single-line `unpdf` page strings!
 */
export function stripRepeatingHeadersFooters<
  T extends { title: string; content: string; refLabel: string },
>(sections: T[], docTitle?: string): T[] {
  if (sections.length < 3) return sections;

  const threshold = Math.max(3, Math.floor(sections.length * 0.16));

  // Pass 1: Line-level repeating top/bottom lines across pages
  const edgeLineCounts = new Map<string, number>();
  for (const sec of sections) {
    const lines = sec.content
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    const edgeLines = new Set<string>();
    for (const l of [...lines.slice(0, 3), ...lines.slice(-3)]) {
      if (l.length >= 5 && l.length <= 140) {
        const key = normalizeHeaderKey(l);
        if (key.length >= 4) edgeLines.add(key);
      }
    }
    for (const key of edgeLines) {
      edgeLineCounts.set(key, (edgeLineCounts.get(key) ?? 0) + 1);
    }
  }

  const repeatedEdgeLines = new Set<string>();
  for (const [key, count] of edgeLineCounts.entries()) {
    if (count >= threshold) {
      repeatedEdgeLines.add(key);
    }
  }

  // Pass 2: Inline leading-prefix & trailing-suffix repetition (crucial when unpdf joins a page into 1 line!)
  const prefixCounts = new Map<string, { count: number; wordLen: number }>();
  const suffixCounts = new Map<string, { count: number; wordLen: number }>();

  for (const sec of sections) {
    const flat = sec.content.replace(/\s+/g, ' ').trim();
    const words = flat.split(' ').filter(Boolean);
    if (words.length < 8) continue;

    const seenPrefix = new Set<string>();
    const maxLead = Math.min(14, words.length - 4);
    for (let len = 3; len <= maxLead; len++) {
      const lastWord = words[len - 1];
      // Never swallow a real section number (e.g. "2.2", "3.4") or section intro cue at the end of a running header
      if (
        /^\d+(?:\.\d+)+$/.test(lastWord) ||
        /^(?:abstract|introduction|overview|purpose|chapter|section|appendix|table|figure)$/i.test(
          lastWord
        )
      ) {
        break;
      }
      const slice = words.slice(0, len).join(' ');
      if (slice.length > 130) break;
      const key = normalizeHeaderKey(slice);
      if (key.length >= 14 && !seenPrefix.has(key)) {
        seenPrefix.add(key);
        const cur = prefixCounts.get(key);
        prefixCounts.set(key, { count: (cur?.count ?? 0) + 1, wordLen: len });
      }
    }

    const seenSuffix = new Set<string>();
    const maxTrail = Math.min(12, words.length - 4);
    for (let len = 2; len <= maxTrail; len++) {
      const slice = words.slice(-len).join(' ');
      if (slice.length > 120) break;
      const key = normalizeHeaderKey(slice);
      if (key.length >= 10 && !seenSuffix.has(key)) {
        seenSuffix.add(key);
        const cur = suffixCounts.get(key);
        suffixCounts.set(key, { count: (cur?.count ?? 0) + 1, wordLen: len });
      }
    }
  }

  // Sort candidate repeated prefixes/suffixes longest-first so we strip the full running header cleanly
  const repeatedPrefixes = [...prefixCounts.entries()]
    .filter(([, meta]) => meta.count >= threshold)
    .sort((a, b) => b[1].wordLen - a[1].wordLen || b[0].length - a[0].length)
    .slice(0, 12);

  const repeatedSuffixes = [...suffixCounts.entries()]
    .filter(([, meta]) => meta.count >= threshold)
    .sort((a, b) => b[1].wordLen - a[1].wordLen || b[0].length - a[0].length)
    .slice(0, 12);

  return sections.map((sec) => {
    let lines = sec.content.split('\n');

    // Trim repeated edge lines from top
    let trimmedTop = 0;
    while (lines.length > 1 && trimmedTop < 4) {
      const first = lines[0].trim();
      if (!first) {
        lines.shift();
        continue;
      }
      const key = normalizeHeaderKey(first);
      const isPageNumOnly = /^(?:page\s+)?(?:[ivxlcdm]+|\d{1,4})(?:\s+of\s+\d+)?$/i.test(first);
      if (repeatedEdgeLines.has(key) || isPageNumOnly) {
        lines.shift();
        trimmedTop += 1;
      } else {
        break;
      }
    }

    // Trim repeated edge lines from bottom
    let trimmedBot = 0;
    while (lines.length > 1 && trimmedBot < 4) {
      const last = lines[lines.length - 1].trim();
      if (!last) {
        lines.pop();
        continue;
      }
      const key = normalizeHeaderKey(last);
      const isPageNumOnly = /^(?:page\s+)?(?:[ivxlcdm]+|\d{1,4})(?:\s+of\s+\d+)?$/i.test(last);
      if (repeatedEdgeLines.has(key) || isPageNumOnly) {
        lines.pop();
        trimmedBot += 1;
      } else {
        break;
      }
    }

    let content = lines.join('\n').trim();

    // Strip repeated inline leading prefixes (handles single-line unpdf pages & double headers)
    if (repeatedPrefixes.length > 0 && content.length > 40) {
      for (let pass = 0; pass < 2; pass++) {
        const leadingMatch = content.match(/^(\S+(?:\s+\S+){0,15})/);
        if (!leadingMatch) break;
        const headWords = content.split(/\s+/);
        let stripped = false;
        for (const [prefKey, meta] of repeatedPrefixes) {
          if (headWords.length <= meta.wordLen + 3) continue;
          const candidateSlice = headWords.slice(0, meta.wordLen).join(' ');
          if (normalizeHeaderKey(candidateSlice) === prefKey) {
            // Remove exact leading words while preserving newlines in remainder
            const rx = new RegExp(
              '^\\s*' +
                headWords
                  .slice(0, meta.wordLen)
                  .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                  .join('\\s+') +
                '\\s*(?:[—–\\-|:]\\s*)?'
            );
            const next = content.replace(rx, '').trim();
            if (next.length >= 25) {
              content = next;
              stripped = true;
              break;
            }
          }
        }
        if (!stripped) break;
      }
    }

    // Strip repeated inline trailing suffixes
    if (repeatedSuffixes.length > 0 && content.length > 40) {
      const tailWords = content.split(/\s+/);
      for (const [sufKey, meta] of repeatedSuffixes) {
        if (tailWords.length <= meta.wordLen + 3) continue;
        const candidateSlice = tailWords.slice(-meta.wordLen).join(' ');
        if (normalizeHeaderKey(candidateSlice) === sufKey) {
          const rx = new RegExp(
            '\\s*' +
              tailWords
                .slice(-meta.wordLen)
                .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                .join('\\s+') +
              '\\s*$'
          );
          const next = content.replace(rx, '').trim();
          if (next.length >= 25) {
            content = next;
            break;
          }
        }
      }
    }

    // Strip stray leading/trailing bare page numbers like "PAGE 15" or "15 "
    content = content
      .replace(/^(?:PAGE\s+\d{1,4}|[ivxlcdm]{1,5})\s+(?=[A-Z])/i, '')
      .replace(/\s+(?:PAGE\s+\d{1,4}|\d{1,4})\s*$/i, '')
      .trim();

    const finalContent = content || sec.content;
    const rawTitleKey = normalizeHeaderKey(sec.title);
    const titleIsRunningHeader =
      repeatedEdgeLines.has(rawTitleKey) ||
      repeatedPrefixes.some(([k]) => k === rawTitleKey) ||
      AGENCY_OR_HEADER_LINE_PATTERNS.some((rx) => rx.test(sec.title.trim()));

    const cleanTitle = titleIsRunningHeader
      ? pickCleanSectionTitle(finalContent, sec.refLabel, docTitle)
      : sec.title;

    return {
      ...sec,
      title: cleanTitle,
      content: finalContent,
    };
  });
}

/**
 * Picks a clean, meaningful topic title from sanitized section text,
 * avoiding repeating running headers, agency banners, and document-title echoes.
 */
export function pickCleanSectionTitle(
  content: string,
  fallbackRef: string,
  docTitle?: string
): string {
  const lines = content
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').replace(DOT_LEADER_REGEX, ' ').trim())
    .filter((l) => l.length >= 4);

  const isBadHeading = (line: string): boolean => {
    if (isOcrNoiseLine(line)) return true;
    if (AGENCY_OR_HEADER_LINE_PATTERNS.some((rx) => rx.test(line))) return true;
    if (/^(?:page\s+)?\d{1,4}$/i.test(line)) return true;
    if (docTitle && tokenJaccard(line, docTitle) >= 0.72 && line.length < 110) return true;
    return false;
  };

  const formatHeadingCase = (raw: string): string => {
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    const letters = trimmed.match(/[A-Za-z]/g) ?? [];
    const uppers = trimmed.match(/[A-Z]/g) ?? [];
    // Convert shouting ALL-CAPS PDF headings ("2.2 RISK FACTORS AND THREAT MODELING") to clean Title Case
    if (letters.length >= 8 && uppers.length / letters.length >= 0.85) {
      const small = new Set(['and', 'or', 'of', 'the', 'for', 'in', 'to', 'on', 'at', 'by', 'with', 'a', 'an']);
      const acronyms = new Set(['NIST', 'FISMA', 'SP', 'RMF', 'CIA', 'TLS', 'SSH', 'HTTP', 'HTTPS', 'DNS', 'TCP', 'UDP', 'IP', 'IAM', 'SIEM', 'SOC', 'GRC', 'CSF', 'API', 'OS', 'PKI', 'PDF', 'OCR', 'SQL']);
      return trimmed
        .split(' ')
        .map((w, idx) => {
          const bare = w.replace(/[^A-Za-z0-9]/g, '');
          if (acronyms.has(bare.toUpperCase())) return w.toUpperCase();
          const lower = w.toLowerCase();
          if (idx > 0 && small.has(lower)) return lower;
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ');
    }
    return trimmed;
  };

  // 1. Prefer an explicit numbered/named section heading near the top (e.g. "2.3 Risk Assessment Process", "CHAPTER TWO: THE FUNDAMENTALS")
  for (const line of lines.slice(0, 8)) {
    if (isBadHeading(line)) continue;
    const cleaned = line.replace(/\s+—\s*\d+\s*$/, '').trim();
    if (
      cleaned.length >= 6 &&
      cleaned.length <= 88 &&
      (/^(?:chapter|section|step|task|appendix|part)\s+[a-z0-9.\-]+[:.\s—–-]/i.test(cleaned) ||
        /^\d+(?:\.\d+){0,3}\s+[A-Z]/.test(cleaned) ||
        /^(?:abstract|executive\s+summary|introduction|purpose|overview|scope|applicability|methodology|background|conclusion|summary)\b/i.test(
          cleaned
        ))
    ) {
      return formatHeadingCase(cleaned).slice(0, 84);
    }
  }

  // 2. Also detect inline numbered or ALL-CAPS headings inside single-line unpdf text (e.g. "2.2 RISK FACTORS AND THREAT MODELING Threat events...")
  const inlineNumbered = content.match(
    /^\s*(\d+(?:\.\d+){1,3}\s+[A-Z][A-Z0-9\s,&/\-]{4,64}?)(?=\s+[A-Z][a-z]+|\n|\.)/
  );
  if (inlineNumbered?.[1]) {
    const candidate = inlineNumbered[1].replace(/\s+/g, ' ').trim();
    if (!isBadHeading(candidate) && candidate.length >= 8 && candidate.length <= 76) {
      return formatHeadingCase(candidate);
    }
  }
  const inlineLabel = content.match(
    /^\s*(Abstract|Executive\s+Summary|Introduction|Purpose\s+and\s+Applicability|Overview)\b(?=\s+[A-Z][a-z]+)/i
  );
  if (inlineLabel?.[1]) {
    return formatHeadingCase(inlineLabel[1]);
  }
  const inlineCaps = content.match(
    /^\s*([A-Z]{2,}(?:\s+[A-Z0-9,&/\-]{2,}){1,7})(?=\s+[A-Z][a-z]+)/
  );
  if (inlineCaps?.[1]) {
    const candidate = inlineCaps[1].replace(/\s+/g, ' ').trim();
    if (!isBadHeading(candidate) && candidate.length >= 8 && candidate.length <= 72) {
      return formatHeadingCase(candidate);
    }
  }

  // 3. Otherwise look for a short clean heading line (not a long body sentence)
  for (const line of lines.slice(0, 6)) {
    if (isBadHeading(line)) continue;
    const cleaned = line.replace(/\s+—\s*\d+\s*$/, '').trim();
    const realWords = cleaned.match(REAL_WORD_REGEX) ?? [];
    if (realWords.length >= 2 && cleaned.length >= 8 && cleaned.length <= 78 && !/[.!?]$/.test(cleaned)) {
      return cleaned;
    }
  }

  // 4. Synthesize a crisp topic phrase from the dominant meaningful words in the first real sentence
  const prose = content.replace(/\s+/g, ' ').trim();
  const sentences = prose.split(/(?<=[.!?])\s+/).filter((s) => s.length >= 40 && !isBadHeading(s));
  const lead = sentences[0] || prose.slice(0, 140);
  if (lead) {
    const clause = lead
      .split(/[,;:.(—–]/)[0]
      .replace(/^(?:in\s+addition|however|therefore|furthermore|for\s+example|specifically|note\s+that|this\s+section|this\s+chapter|the\s+following)\s*,?\s*/i, '')
      .trim();
    const words = clause.split(/\s+/).filter(Boolean);
    if (words.length >= 3 && words.length <= 11 && clause.length <= 72 && !isBadHeading(clause)) {
      return clause.charAt(0).toUpperCase() + clause.slice(1);
    }
    if (words.length > 3) {
      const compact = words.slice(0, 8).join(' ').replace(/[,;:\-]+$/, '');
      if (compact.length >= 12 && !isBadHeading(compact)) {
        return compact.charAt(0).toUpperCase() + compact.slice(1);
      }
    }
  }

  return fallbackRef;
}

/**
 * Counts how many genuine, explanatory prose sentences appear in a section.
 */
export function countExplanatoryProseSentences(content: string, docTitle?: string): number {
  const flat = content.replace(/\s+/g, ' ').trim();
  if (!flat) return 0;
  const parts = flat.split(/(?<=[.!?])\s+/);
  let count = 0;
  for (const p of parts) {
    const s = p.trim();
    if (s.length < 48) continue;
    if (!/[.!?]["”’)\]]?$/.test(s)) continue;
    if (isHeadingOrTitleFragment(s, docTitle)) continue;
    if (EXPLANATORY_VERB_REGEX.test(s)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Detects whether a section is front-matter (cover page, agency title sheet,
 * copyright/ISBN/authority notice, table of contents, list of tables/figures,
 * acknowledgments, or low-signal OCR stub) that should be skipped when building
 * summaries, TL;DRs, key insights, chapters, and AI sampling windows.
 */
export function isFrontMatterOrBoilerplate(
  section: {
    title: string;
    content: string;
    refLabel?: string;
  },
  docTitle?: string
): boolean {
  const text = `${section.title}\n${section.content}`.trim();
  if (!text) return true;

  const realWords = text.match(REAL_WORD_REGEX) ?? [];
  if (realWords.length < 12) {
    return true;
  }

  const lower = text.toLowerCase();
  const titleLower = section.title.trim().toLowerCase();

  // Explicit non-content front/back-matter headings
  if (
    /^(?:table of contents|contents|list of tables|list of figures|acknowledgments?|errata|change log|authority|cautionary note|trademark|copyright|colophon)\b/i.test(
      titleLower
    )
  ) {
    return true;
  }

  if (/\btable of contents\b/i.test(lower) && text.length < 4500) {
    return true;
  }

  // Copyright / ISBN / NIST authority / legal notice pages
  let boilerplateHits = 0;
  for (const rx of BOILERPLATE_PATTERNS) {
    if (rx.test(text)) boilerplateHits += 1;
  }
  const proseSentenceCount = countExplanatoryProseSentences(section.content, docTitle);

  if (boilerplateHits >= 2 && proseSentenceCount < 3) {
    return true;
  }
  if (boilerplateHits >= 1 && realWords.length < 95 && proseSentenceCount < 2) {
    return true;
  }

  // Cover / Title pages: short or medium pages full of Title-Case agency/title lines with zero real prose sentences
  if (proseSentenceCount === 0 && realWords.length < 110 && !CLI_ALLOW_REGEX.test(text)) {
    return true;
  }

  // Heuristic TOC / Index detector: many lines ending in page numbers
  const lines = section.content
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length >= 5) {
    const tocLikeLines = lines.filter(
      (l) => /(?:—|\.{2,}|\s)\s*(?:[ivxlcdm]+|\d{1,4})\s*$/i.test(l) && l.length < 105
    ).length;
    if (tocLikeLines / lines.length >= 0.5) {
      return true;
    }
  }

  // Inline TOC detector for single-line unpdf TOC pages (lots of "SectionName ... 14" patterns)
  const inlinePageRefs = (section.content.match(/(?:—|\.{3,})\s*(?:[ivxlcdm]+|\d{1,4})\b/gi) ?? [])
    .length;
  if (inlinePageRefs >= 5 && proseSentenceCount < 2) {
    return true;
  }

  return false;
}

/**
 * Returns substantive content sections (excluding cover, agency title page,
 * copyright, TOC, and OCR stubs). Falls back gracefully on very short documents.
 */
export function pickSubstantiveSections<
  T extends { title: string; content: string; refLabel?: string },
>(sections: T[], docTitle?: string): T[] {
  if (!sections.length) return [];
  const substantive = sections.filter((s) => !isFrontMatterOrBoilerplate(s, docTitle));
  if (substantive.length > 0) return substantive;
  const withProse = sections.filter((s) => countExplanatoryProseSentences(s.content, docTitle) > 0);
  if (withProse.length > 0) return withProse;
  const readable = sections.filter((s) => (s.content.match(REAL_WORD_REGEX) ?? []).length >= 4);
  return readable.length > 0 ? readable : sections;
}

/**
 * Detects whether a previously saved local-extracted document contains garbled OCR noise,
 * dot-leader overflow, front-matter pollution, OR heading-only/duplicate TL;DR & Key Insights
 * (like "Computer Security Division — Computer Security Division") so we auto-heal it on load.
 */
export function needsLocalDocumentCleanup(doc: {
  title?: string;
  distilledWith?: string;
  summary?: string;
  tldr?: { oneLiner?: string; keyBullets?: string[] };
  keyPoints?: Array<{ title?: string; detail?: string }>;
  chapters?: Array<{ title?: string; coreIdea?: string }>;
}): boolean {
  if (doc.distilledWith !== 'local') return false;
  const sample = [
    doc.summary || '',
    doc.tldr?.oneLiner || '',
    ...(doc.tldr?.keyBullets || []),
    ...(doc.chapters?.slice(0, 3).map((c) => `${c.title || ''} ${c.coreIdea || ''}`) || []),
  ].join('\n');

  if (!sample.trim()) return false;
  if (DOT_LEADER_REGEX.test(sample)) return true;
  if (/\btable of contents\b/i.test(sample)) return true;
  if (/copyright\s*©?\s*\d{4}.*all rights reserved/i.test(sample)) return true;
  if (isOcrNoiseLine(doc.tldr?.oneLiner || '') && (doc.tldr?.oneLiner || '').length > 4) return true;
  if (doc.chapters?.[0]?.title && isOcrNoiseLine(doc.chapters[0].title)) return true;

  // Catch heading-only TL;DR one-liners (e.g. "Computer Security Division")
  const oneLiner = (doc.tldr?.oneLiner || '').trim();
  if (oneLiner && (oneLiner.length < 50 || isHeadingOrTitleFragment(oneLiner, doc.title))) {
    return true;
  }

  // Catch self-echoing TL;DR bullets ("X — X")
  for (const b of doc.tldr?.keyBullets || []) {
    const parts = b.split(/\s+[—–:]\s+/);
    if (parts.length >= 2 && tokenJaccard(parts[0], parts.slice(1).join(' ')) >= 0.72) {
      return true;
    }
  }

  // Catch Key Insights where title === detail OR multiple insights share the exact same running-header title
  const kps = doc.keyPoints || [];
  if (kps.length > 0) {
    const seenTitles = new Map<string, number>();
    let echoCount = 0;
    for (const kp of kps) {
      const t = normalizeForComparison(kp.title || '');
      const d = normalizeForComparison(kp.detail || '');
      if (t && d && (t === d || tokenJaccard(kp.title || '', kp.detail || '') >= 0.75)) {
        echoCount += 1;
      }
      if (t) {
        seenTitles.set(t, (seenTitles.get(t) ?? 0) + 1);
      }
    }
    if (echoCount >= 1) return true;
    for (const count of seenTitles.values()) {
      if (count >= 2) return true;
    }
  }

  return false;
}

export { TITLE_STOPWORDS, EXPLANATORY_VERB_REGEX };
