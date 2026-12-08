// CVE solutions (1.1.1). The Solution button on a CVE feed item gathers the official facts
// (the CISA KEV entry and NVD's record: affected versions, weaknesses, patch and advisory
// links), then:
//   - with an AI key and a connection, the AI writes the remediation from those facts only;
//   - otherwise the note is built from the facts on this device.
// Reference links always come from NVD/CISA, never from the AI, so no link is made up.
// Solutions are saved with the library and sync to the private repo with everything else.
import { NVD_CVE_API_URL, fetchFeedText, type FeedItem } from './feeds';

export interface CveReference {
  url: string;
  label: string;
}

export interface CveFacts {
  cveId: string;
  title: string;
  description: string;
  exploited: boolean;
  /** CISA's required action and due date, when the CVE is in KEV. */
  kevAction?: string;
  ransomware?: boolean;
  cvss?: { score: number; severity: string; vector?: string };
  weaknesses: string[];
  /** "vendor product: fixed in 2.4.1" style lines from NVD's affected-version data. */
  affected: string[];
  references: CveReference[];
}

export interface CveSolution {
  /** The CVE ID; one saved solution per CVE. */
  id: string;
  cveId: string;
  title: string;
  by: 'ai' | 'offline';
  createdAt: number;
  summary: string;
  actions: string[];
  fixedVersions: string[];
  workarounds: string[];
  detection: string[];
  references: CveReference[];
  /** Why the AI was not used, when it was asked for. */
  note?: string;
  feedItemId?: string;
}

const CVE_RE = /CVE-\d{4}-\d{4,}/i;

export function cveIdOf(item: Pick<FeedItem, 'cveIds' | 'title'>): string | null {
  const id = item.cveIds?.[0] ?? item.title.match(CVE_RE)?.[0];
  return id ? id.toUpperCase() : null;
}

/** "Action: ... (Due 2026-12-01)" as written into KEV feed items. */
export function kevActionOf(summary: string): string | undefined {
  const action = summary.match(/Action:\s*(.+?)(?=\s+Known ransomware|$)/s)?.[1]?.trim();
  if (!action) return undefined;
  if (/[.)]$/.test(action)) return action;
  // The feed item keeps 600 characters, so a long action can be cut mid-word: end it at the
  // last full sentence and point to the full text.
  const end = Math.max(action.lastIndexOf('. '), action.lastIndexOf(') '));
  return `${end > 0 ? action.slice(0, end + 1) : action}… (full text in the CISA KEV entry)`;
}

function cpeName(criteria: string): string {
  const p = criteria.split(':');
  const nice = (s?: string) => (s && s !== '*' && s !== '-' ? s.replace(/_/g, ' ') : '');
  return [nice(p[3]), nice(p[4])].filter(Boolean).join(' ') || criteria;
}

const REF_TAG_ORDER = ['Patch', 'Vendor Advisory', 'Mitigation', 'Release Notes', 'US Government Resource', 'Third Party Advisory'];

/** Reads NVD CVE API 2.0 JSON for one CVE. Missing parts are left empty. */
export function parseNvdDetail(jsonText: string): Omit<CveFacts, 'cveId' | 'title' | 'exploited' | 'kevAction' | 'ransomware'> & { cveId?: string } {
  const data = JSON.parse(jsonText) as { vulnerabilities?: Array<{ cve?: Record<string, unknown> }> };
  const cve = (data.vulnerabilities?.[0]?.cve ?? {}) as {
    id?: string;
    descriptions?: Array<{ lang: string; value: string }>;
    weaknesses?: Array<{ description?: Array<{ lang: string; value: string }> }>;
    metrics?: Record<string, Array<{ cvssData?: { baseScore?: number; baseSeverity?: string; vectorString?: string } }>>;
    references?: Array<{ url: string; tags?: string[] }>;
    configurations?: Array<{ nodes?: Array<{ cpeMatch?: Array<Record<string, unknown>> }> }>;
  };
  const description = cve.descriptions?.find((d) => d.lang === 'en')?.value?.trim() ?? '';
  const weaknesses = [
    ...new Set(
      (cve.weaknesses ?? [])
        .flatMap((w) => w.description ?? [])
        .map((d) => d.value)
        .filter((v) => /^CWE-\d+$/.test(v)),
    ),
  ];
  const metric = ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30', 'cvssMetricV2']
    .map((k) => cve.metrics?.[k]?.[0]?.cvssData)
    .find((m) => typeof m?.baseScore === 'number');
  const affected: string[] = [];
  for (const conf of cve.configurations ?? []) {
    for (const node of conf.nodes ?? []) {
      for (const m of node.cpeMatch ?? []) {
        if (m.vulnerable === false || typeof m.criteria !== 'string') continue;
        const name = cpeName(m.criteria);
        const from = m.versionStartIncluding ?? m.versionStartExcluding;
        const fromText = from ? ` from ${from}` : '';
        let line: string | null = null;
        if (typeof m.versionEndExcluding === 'string') line = `${name}: affected${fromText} before ${m.versionEndExcluding}; fixed in ${m.versionEndExcluding}`;
        else if (typeof m.versionEndIncluding === 'string') line = `${name}: affected${fromText} up to and including ${m.versionEndIncluding}; update to a later version`;
        else {
          const ver = m.criteria.split(':')[5];
          if (ver && ver !== '*' && ver !== '-') line = `${name} ${ver}: affected`;
        }
        if (line && !affected.includes(line)) affected.push(line);
      }
    }
  }
  const refs = (cve.references ?? [])
    .filter((r) => /^https:\/\//i.test(r.url))
    .map((r) => {
      const tag = REF_TAG_ORDER.find((t) => r.tags?.includes(t));
      return { url: r.url, label: tag ?? 'Reference', rank: tag ? REF_TAG_ORDER.indexOf(tag) : REF_TAG_ORDER.length };
    })
    .sort((a, b) => a.rank - b.rank)
    .filter((r, i, a) => a.findIndex((x) => x.url === r.url) === i)
    .slice(0, 12)
    .map(({ url, label }) => ({ url, label }));
  return {
    cveId: cve.id,
    description,
    weaknesses,
    cvss: metric ? { score: metric.baseScore!, severity: metric.baseSeverity ?? '', vector: metric.vectorString } : undefined,
    affected: affected.slice(0, 15),
    references: refs,
  };
}

/** The facts for one feed item: what the item says, plus NVD's record when it can be fetched. */
export async function gatherCveFacts(
  item: Pick<FeedItem, 'title' | 'summary' | 'link' | 'cveIds' | 'exploited' | 'cvssScore'>,
  deps: { online: boolean; fetchText?: (url: string) => Promise<string> },
): Promise<CveFacts> {
  const cveId = cveIdOf(item);
  if (!cveId) throw new Error('This item has no CVE ID.');
  const kevAction = kevActionOf(item.summary || '');
  const facts: CveFacts = {
    cveId,
    title: item.title,
    description: (item.summary || '').replace(/\s*Action:.*$/s, '').trim(),
    exploited: !!item.exploited,
    kevAction,
    ransomware: /Known ransomware campaign use/i.test(item.summary || ''),
    cvss: item.cvssScore !== undefined ? { score: item.cvssScore, severity: '' } : undefined,
    weaknesses: [],
    affected: [],
    references: [],
  };
  if (deps.online) {
    try {
      const nvd = parseNvdDetail(await (deps.fetchText ?? fetchFeedText)(`${NVD_CVE_API_URL}?cveId=${encodeURIComponent(cveId)}`));
      if (nvd.description) facts.description = nvd.description;
      facts.weaknesses = nvd.weaknesses;
      facts.cvss = nvd.cvss ?? facts.cvss;
      facts.affected = nvd.affected;
      facts.references = nvd.references;
    } catch {
      // NVD unreachable or rate-limited: use what the feed item has.
    }
  }
  const nvdPage = { url: `https://nvd.nist.gov/vuln/detail/${cveId}`, label: 'NVD record' };
  if (!facts.references.some((r) => r.url === nvdPage.url)) facts.references.push(nvdPage);
  if (facts.exploited || facts.kevAction) {
    const kev = { url: `https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search_api_fulltext=${cveId}`, label: 'CISA KEV entry' };
    facts.references.push(kev);
  }
  if (/^https:\/\//i.test(item.link) && !facts.references.some((r) => r.url === item.link)) facts.references.push({ url: item.link, label: 'Feed item' });
  return facts;
}

/** A solution built from the facts alone, on this device. */
export function offlineSolution(facts: CveFacts, now = Date.now()): CveSolution {
  const actions: string[] = [];
  if (facts.kevAction) actions.push(`CISA required action: ${facts.kevAction}`);
  const fixed = facts.affected.filter((a) => /fixed in|update to/.test(a));
  if (fixed.length) actions.push('Update the affected products to a fixed version (see Fixed versions).');
  if (facts.references.some((r) => r.label === 'Patch' || r.label === 'Vendor Advisory')) {
    actions.push("Follow the vendor's patch or advisory linked below.");
  }
  if (facts.exploited) actions.push('This is known to be exploited: treat it as urgent and check exposed systems for signs of compromise.');
  if (!actions.length) actions.push("Check the NVD record and the vendor's advisory for a fix; apply it once available.");
  const sev = facts.cvss ? ` CVSS ${facts.cvss.score.toFixed(1)}${facts.cvss.severity ? ` (${facts.cvss.severity})` : ''}.` : '';
  const cwe = facts.weaknesses.length ? ` Weakness: ${facts.weaknesses.join(', ')}.` : '';
  return {
    id: facts.cveId,
    cveId: facts.cveId,
    title: facts.title,
    by: 'offline',
    createdAt: now,
    summary: `${facts.description || facts.title}${sev}${cwe}${facts.exploited ? ' Known exploited (CISA KEV).' : ''}${facts.ransomware ? ' Used in ransomware campaigns.' : ''}`.trim(),
    actions,
    fixedVersions: facts.affected,
    workarounds: [],
    detection: [],
    references: facts.references,
  };
}

const list = (v: unknown, max = 8): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()).slice(0, max) : [];

/**
 * Makes the solution: AI from the facts when asked and possible, otherwise on this device.
 * The AI never supplies links; the references are always the gathered ones.
 */
export async function buildCveSolution(
  item: Pick<FeedItem, 'id' | 'title' | 'summary' | 'link' | 'cveIds' | 'exploited' | 'cvssScore'>,
  deps: { online: boolean; useAi: boolean; fetchText?: (url: string) => Promise<string>; fetchImpl?: typeof fetch; now?: number },
): Promise<CveSolution> {
  const now = deps.now ?? Date.now();
  const facts = await gatherCveFacts(item, deps);
  const base = { ...offlineSolution(facts, now), feedItemId: item.id };
  if (!deps.useAi) return base;
  if (!deps.online) return { ...base, note: 'Offline: solution built from the CVE record on this device.' };
  try {
    const res = await (deps.fetchImpl ?? fetch)('/api/cve/solution', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facts: { ...facts, references: facts.references.map((r) => `${r.label}: ${r.url}`) } }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
    const actions = list(body.actions);
    if (!res.ok || !actions.length) {
      return { ...base, note: body.error ? `AI unavailable: ${body.error} Built from the CVE record instead.` : 'AI unavailable. Built from the CVE record instead.' };
    }
    return {
      ...base,
      by: 'ai',
      summary: typeof body.summary === 'string' && body.summary.trim() ? body.summary.trim() : base.summary,
      actions,
      fixedVersions: list(body.fixed_versions, 15).length ? list(body.fixed_versions, 15) : base.fixedVersions,
      workarounds: list(body.workarounds),
      detection: list(body.detection),
      note: 'Written by AI from the CVE record. Check the vendor advisory before acting.',
    };
  } catch {
    return { ...base, note: 'AI unavailable. Built from the CVE record instead.' };
  }
}

/** Plain text for notes, Listen and copying. */
export function solutionText(s: CveSolution): string {
  const sec = (h: string, items: string[]) => (items.length ? `\n${h}:\n${items.map((i) => `- ${i}`).join('\n')}` : '');
  return `${s.cveId}: ${s.title}\n\n${s.summary}${sec('What to do', s.actions)}${sec('Fixed versions', s.fixedVersions)}${sec('Workarounds', s.workarounds)}${sec('How to spot exploitation', s.detection)}${sec('References', s.references.map((r) => `${r.label}: ${r.url}`))}`;
}
