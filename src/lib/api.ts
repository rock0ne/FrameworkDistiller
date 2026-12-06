import { pickSubstantiveSections, sanitizeExtractedText } from './textClean';

export interface SectionPayload {
  refLabel: string;
  title: string;
  content: string;
}

/**
 * Evenly samples sections across beginning, middle, and end so API JSON payloads
 * stay compact (~25-30 KB) even for 150-page books, while full sections remain stored locally.
 */
export function sampleSectionsForApi(
  sections: SectionPayload[],
  maxChars = 24000,
  maxSections = 16,
  query?: string
): SectionPayload[] {
  if (!sections.length) return [];

  const sanitized = sections
    .map((sec) => ({
      refLabel: sec.refLabel,
      title: sanitizeExtractedText(sec.title) || sec.refLabel,
      content: sanitizeExtractedText(sec.content),
    }))
    .filter((sec) => sec.content.length > 20);

  let candidates = pickSubstantiveSections(sanitized.length > 0 ? sanitized : sections);
  if (query && query.trim().length > 0) {
    const terms = query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
      .slice(0, 12);

    if (terms.length > 0) {
      const scored = sections.map((sec, idx) => {
        const hay = `${sec.title} ${sec.content}`.toLowerCase();
        const score = terms.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
        return { sec, score, idx };
      });
      scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
      const top = scored.slice(0, maxSections);
      top.sort((a, b) => a.idx - b.idx);
      candidates = top.map((s) => s.sec);
    }
  }

  const picked: SectionPayload[] = [];
  if (candidates.length <= maxSections) {
    picked.push(...candidates);
  } else {
    for (let i = 0; i < maxSections; i++) {
      const idx = Math.round((i * (candidates.length - 1)) / (maxSections - 1));
      picked.push(candidates[idx]);
    }
  }

  const perSectionCap = Math.max(700, Math.floor(maxChars / Math.max(1, picked.length)));
  const result: SectionPayload[] = [];
  let running = 0;

  for (const sec of picked) {
    const clipped = sec.content.slice(0, perSectionCap);
    if (running + clipped.length > maxChars && result.length > 0) break;
    result.push({
      refLabel: sec.refLabel,
      title: sec.title,
      content: clipped,
    });
    running += clipped.length;
  }

  return result;
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  retries?: number;
}

function formatHttpHtmlError(status: number): string {
  if (status === 413) {
    return 'The request payload exceeded the server proxy limit. Try uploading the file again so it parses locally in your browser.';
  }
  if (status === 404) {
    return 'API endpoint was not found. Reload the page to sync with the latest server build.';
  }
  if (status === 502 || status === 503) {
    return 'The server was temporarily restarting or busy (HTTP ' + status + '). Please retry in a moment or use Offline Local Extract.';
  }
  if (status === 504) {
    return 'AI distillation timed out on the server gateway (HTTP 504). Retry once or save with Offline Local Extract first.';
  }
  if (status === 200) {
    return 'The preview proxy returned an HTML page instead of API JSON (the session or container may have refreshed). Reload the page and retry, or save immediately with Offline Local Extract.';
  }
  return `Server returned an unexpected HTML response (HTTP ${status}) instead of JSON. Please retry or use Offline Local Extract.`;
}

async function pingApiHealth(): Promise<void> {
  try {
    await fetch('/api/health', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } catch {
    // ignore wake-up probe failures
  }
}

/**
 * Fetch JSON safely from local Express /api/* endpoints:
 * - Never throws raw `Unexpected token '<', "<!doctype "...`
 * - Retries automatically with /api/health warm-up on transient network resets, 502/503, or HTTP 200 proxy HTML interstitials
 * - Enforces an AbortController timeout so requests never hang indefinitely
 */
export async function safeFetchJson<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {},
  options: SafeFetchOptions = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 95_000;
  const maxRetries = options.retries ?? 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers = new Headers(init.headers);
      if (!headers.has('Accept')) {
        headers.set('Accept', 'application/json');
      }

      const res = await fetch(url, {
        ...init,
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      const rawText = await res.text();
      const trimmed = rawText.trim();
      const looksLikeHtml =
        trimmed.startsWith('<!') ||
        trimmed.startsWith('<html') ||
        trimmed.startsWith('<HTML') ||
        (res.headers.get('content-type') || '').toLowerCase().includes('text/html');

      if (looksLikeHtml) {
        const retryableHtml = res.status === 200 || res.status === 502 || res.status === 503 || res.status === 504;
        if (retryableHtml && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          await pingApiHealth();
          continue;
        }
        throw new Error(formatHttpHtmlError(res.status));
      }

      let parsed: Record<string, unknown> = {};
      if (trimmed.length > 0) {
        try {
          parsed = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          throw new Error(
            res.ok
              ? 'Received malformed JSON from server. Please retry.'
              : `Server error (HTTP ${res.status}): ${trimmed.slice(0, 180)}`
          );
        }
      }

      if (!res.ok) {
        const errMsg =
          typeof parsed.error === 'string' && parsed.error.trim()
            ? parsed.error
            : `Request failed with HTTP ${res.status}.`;
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          continue;
        }
        throw new Error(errMsg);
      }

      return parsed as T;
    } catch (err) {
      window.clearTimeout(timer);

      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = new Error(
          'Request timed out waiting for the server. Please retry or use Offline Local Extract.'
        );
        break;
      }

      const rawMsg = err instanceof Error ? err.message : String(err);
      const isNetworkFailure =
        err instanceof TypeError ||
        rawMsg.toLowerCase().includes('failed to fetch') ||
        rawMsg.toLowerCase().includes('networkerror') ||
        rawMsg.toLowerCase().includes('load failed');

      if (isNetworkFailure && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        await pingApiHealth();
        continue;
      }

      if (isNetworkFailure) {
        lastError = new Error(
          'Could not reach the local distillation server (network connection reset or offline). Check your connection or save immediately with Offline Local Extract.'
        );
        break;
      }

      lastError = err instanceof Error ? err : new Error(rawMsg);
      break;
    }
  }

  throw lastError ?? new Error('Unexpected API request error.');
}
