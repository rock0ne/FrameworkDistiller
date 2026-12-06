// AI provider selection for Framework Distiller.
// The server was written against the Gemini SDK (`ai.models.generateContent(...)` and
// `response.text`). For Claude and ChatGPT, getCompatClient() returns an object with the
// same shape, so every existing feature works unchanged whichever provider is picked.
//
// Settings come from environment variables (desktop: set by the Electron shell from the
// key window; Android: getters over localStorage set by mobile/bootstrap.ts):
//   AI_PROVIDER          gemini | anthropic | openai     (default gemini)
//   GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY
//   ANTHROPIC_MODEL      default claude-opus-5-5
//   OPENAI_MODEL         default gpt-5
import { generateWithClaude } from './anthropicAdapter.ts';
import { generateWithOpenAI } from './openaiAdapter.ts';

export type ProviderId = 'gemini' | 'anthropic' | 'openai';

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  gemini: 'Gemini',
  anthropic: 'Claude',
  openai: 'ChatGPT',
};

export const DEFAULT_MODELS = {
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-5',
};

// Bracket access on purpose: bundlers rewrite the literal `process.env` to `{}` in browser
// builds, which would hide the keys the Android/web build exposes from localStorage.
const env = (): Record<string, string | undefined> => {
  const proc = (globalThis as Record<string, unknown>)['process'] as
    | Record<string, Record<string, string | undefined> | undefined>
    | undefined;
  return proc?.['env'] ?? {};
};

/** Reads a setting at call time (works in Node and in the Android/web build, where keys live in localStorage). */
export const readEnv = (name: string): string => env()[name] || '';

export function activeProvider(): ProviderId {
  const p = (env().AI_PROVIDER || '').toLowerCase();
  return p === 'anthropic' || p === 'openai' ? p : 'gemini';
}

export function activeProviderLabel(): string {
  return PROVIDER_LABELS[activeProvider()];
}

// ---------- normalised request, built from Gemini-style params ----------
export interface NormalPart {
  kind: 'text' | 'image' | 'document' | 'audio' | 'other';
  text?: string;
  mimeType?: string;
  base64?: string;
}

export interface NormalRequest {
  system: string;
  parts: NormalPart[];
  wantsJson: boolean;
  jsonSchemaText: string;
  effort: 'low' | 'medium' | 'high';
  maxOutputTokens?: number;
  wantsAudioOutput: boolean;
}

function lowerTypes(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(lowerTypes);
  if (schema && typeof schema === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
      if (k === 'propertyOrdering') continue;
      out[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : lowerTypes(v);
    }
    return out;
  }
  return schema;
}

function partToNormal(part: any): NormalPart {
  if (typeof part === 'string') return { kind: 'text', text: part };
  if (part?.text !== undefined) return { kind: 'text', text: String(part.text) };
  const inline = part?.inlineData;
  if (inline?.data) {
    const mime = String(inline.mimeType || 'application/octet-stream');
    const kind = mime.startsWith('image/')
      ? 'image'
      : mime === 'application/pdf'
        ? 'document'
        : mime.startsWith('audio/')
          ? 'audio'
          : 'other';
    return { kind, mimeType: mime, base64: String(inline.data) };
  }
  return { kind: 'text', text: JSON.stringify(part) };
}

function contentsToParts(contents: unknown): NormalPart[] {
  if (typeof contents === 'string') return [{ kind: 'text', text: contents }];
  if (Array.isArray(contents)) {
    return contents.flatMap((c: any) =>
      typeof c === 'string' ? [{ kind: 'text' as const, text: c }] : Array.isArray(c?.parts) ? c.parts.map(partToNormal) : [partToNormal(c)]
    );
  }
  const c = contents as any;
  if (Array.isArray(c?.parts)) return c.parts.map(partToNormal);
  return [partToNormal(c)];
}

function systemToText(sys: unknown): string {
  if (!sys) return '';
  if (typeof sys === 'string') return sys;
  const s = sys as any;
  if (Array.isArray(s?.parts)) return s.parts.map((p: any) => p?.text ?? '').join('\n');
  if (Array.isArray(s)) return s.map((p: any) => (typeof p === 'string' ? p : p?.text ?? '')).join('\n');
  return String(s?.text ?? '');
}

export function normaliseRequest(params: { contents?: unknown; config?: Record<string, any> }): NormalRequest {
  const config = params.config ?? {};
  const level = String(config.thinkingConfig?.thinkingLevel ?? '').toUpperCase();
  const effort: NormalRequest['effort'] = level.includes('HIGH') ? 'high' : level.includes('MEDIUM') ? 'medium' : level.includes('LOW') || level.includes('MINIMAL') ? 'low' : 'medium';
  const wantsJson = String(config.responseMimeType || '').includes('json') || Boolean(config.responseSchema);
  return {
    system: systemToText(config.systemInstruction),
    parts: contentsToParts(params.contents ?? ''),
    wantsJson,
    jsonSchemaText: config.responseSchema ? JSON.stringify(lowerTypes(config.responseSchema)) : '',
    effort,
    maxOutputTokens: typeof config.maxOutputTokens === 'number' ? config.maxOutputTokens : undefined,
    wantsAudioOutput: Array.isArray(config.responseModalities) && config.responseModalities.includes('AUDIO'),
  };
}

export function jsonInstruction(req: NormalRequest): string {
  if (!req.wantsJson) return '';
  return (
    '\n\nOutput format: reply with one JSON object only. No markdown code fences, no text before or after it.' +
    (req.jsonSchemaText ? ` It must match this JSON schema: ${req.jsonSchemaText}` : '')
  );
}

/** Error text the server already maps to "API key missing or invalid" (formatApiError). */
export function keyError(label: string, detail: string): Error {
  return new Error(`API_KEY_INVALID: ${label} API key ${detail}`);
}

// ---------- Gemini-compatible client ----------
export interface CompatResponse {
  text: string;
  candidates: unknown[];
}

export function getCompatClient(provider: Exclude<ProviderId, 'gemini'>) {
  const e = env();
  return {
    models: {
      generateContent: async (params: { model?: string; contents?: unknown; config?: Record<string, any> }): Promise<CompatResponse> => {
        const req = normaliseRequest(params);
        if (req.wantsAudioOutput) {
          throw new Error(`Read-aloud voices need a Gemini key; ${PROVIDER_LABELS[provider]} does not produce speech here.`);
        }
        if (req.parts.some((p) => p.kind === 'audio')) {
          throw new Error(`Voice transcription needs a Gemini key; ${PROVIDER_LABELS[provider]} cannot transcribe audio here.`);
        }
        const text =
          provider === 'anthropic'
            ? await generateWithClaude(req, e.ANTHROPIC_API_KEY || '', e.ANTHROPIC_MODEL || DEFAULT_MODELS.anthropic)
            : await generateWithOpenAI(req, e.OPENAI_API_KEY || '', e.OPENAI_MODEL || DEFAULT_MODELS.openai);
        return { text, candidates: [] };
      },
    },
  };
}
