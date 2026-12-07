// A fake AI server for digest tests. Each route can be overridden; every call is recorded.
import type { StudyDocument } from '../../src/types.ts';
import { pageText } from './makePdf.ts';

(globalThis as any).window ??= globalThis;

export type Handler = (body: any, callIndex: number) => unknown;
export interface FakeCall {
  path: string;
  body: any;
}

export function makeDocument(pageCount: number, extra: (n: number) => string = () => ''): StudyDocument {
  const sections = Array.from({ length: pageCount }, (_, i) => {
    const n = i + 1;
    return {
      id: `s${n}`,
      index: n,
      title: `Page ${n}`,
      refLabel: `Page ${n}`,
      content: `${pageText(n)}\nOperators should review access logs weekly on page ${n}.\n${extra(n)}`,
      pageNumber: n,
    };
  });
  return { id: 'doc-test', title: 'Test Handbook', sections } as unknown as StudyDocument;
}

export const defaultRoutes: Record<string, Handler> = {
  '/api/digest/classify': () => ({
    book_type: 'practitioner',
    audience: 'SOC analysts',
    purpose: 'p',
    chapters: [{ title: 'Only chapter', start_page: 1, end_page: 4 }],
  }),
  '/api/digest/chapter-notes': () => ({ chapter: 'Only chapter', items: [], droppedCount: 0 }),
  '/api/digest/synthesize': () => ({
    modelUsed: 'fake-model',
    digest: {
      point: { text: 'Logs must be reviewed on a schedule.', pages: [1] },
      core_ideas: [{ claim: 'Review access logs every week', reasoning: 'Weekly review catches misuse early.', pages: [1] }],
      details: [],
      do: [],
      watch_out: [],
      chapter_map: [{ chapter: 'Only chapter', pages: [1, 4], line: 'Logging.' }],
      beyond_the_book: [],
    },
  }),
  '/api/digest/verify': (body) => ({
    results: body.items.map((it: any) => ({ id: it.id, verdict: 'supported', fixedFields: null })),
  }),
  '/api/digest/brief-pack': () => ({
    tldr: { lines: [{ text: 'Review access logs weekly.', pages: [1] }], start_with: { text: 'Start with the weekly review.', pages: [1] } },
    summary: { purpose: { text: 'A logging handbook.', pages: [1] }, approach: [], after_reading: 'You can run a log review.', limits: [] },
    key_insights: [],
  }),
  '/api/digest/coverage': () => ({ questions: [] }),
};

export async function withFakeServer<T>(
  routes: Partial<Record<string, Handler>>,
  run: (calls: FakeCall[]) => Promise<T>
): Promise<T> {
  const calls: FakeCall[] = [];
  const counters = new Map<string, number>();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const path = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, body });
    const handler = routes[path] ?? defaultRoutes[path];
    if (!handler) throw new Error(`unexpected ${path}`);
    const n = counters.get(path) ?? 0;
    counters.set(path, n + 1);
    const out = handler(body, n);
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = realFetch;
  }
}
