// Claude provider for Framework Distiller, via the official Anthropic SDK.
import Anthropic from '@anthropic-ai/sdk';
import { jsonInstruction, keyError, type NormalRequest } from './providers.ts';

const clients = new Map<string, Anthropic>();

function client(apiKey: string): Anthropic {
  let c = clients.get(apiKey);
  if (!c) {
    // dangerouslyAllowBrowser: the Android build calls Claude from the phone itself with the
    // user's own key, which is stored only on that device.
    c = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    clients.set(apiKey, c);
  }
  return c;
}

function buildContent(req: NormalRequest): Anthropic.Beta.BetaContentBlockParam[] {
  const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
  // Images and PDFs go before the text that refers to them.
  for (const p of req.parts) {
    if (p.kind === 'image' && p.base64) {
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: p.mimeType as 'image/png', data: p.base64 },
      });
    } else if (p.kind === 'document' && p.base64) {
      blocks.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: p.base64 },
      });
    }
  }
  const text = req.parts
    .filter((p) => p.kind === 'text' && p.text)
    .map((p) => p.text)
    .join('\n\n');
  blocks.push({ type: 'text', text: text || '(no text)' });
  return blocks;
}

export async function generateWithClaude(req: NormalRequest, apiKey: string, model: string): Promise<string> {
  if (!apiKey) throw keyError('Claude', 'is not set. Add it in the AI provider settings.');

  try {
    // Streaming + finalMessage(): book-length prompts and long JSON outputs can exceed
    // non-streaming HTTP timeouts. Server-side fallbacks re-run a declined request on a
    // fallback model chosen by the API (security books can trip safety classifiers).
    const stream = client(apiKey).beta.messages.stream({
      model,
      max_tokens: req.maxOutputTokens ?? 32000,
      system: (req.system || 'You are a precise technical study assistant.') + jsonInstruction(req),
      messages: [{ role: 'user', content: buildContent(req) }],
      output_config: { effort: req.effort },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    const message = await stream.finalMessage();

    if (message.stop_reason === 'refusal') {
      throw new Error('Claude declined this request. Try again, or switch provider for this book.');
    }
    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    if (message.stop_reason === 'max_tokens' && req.wantsJson) {
      throw new Error('Claude ran out of output space before finishing. Try a smaller section.');
    }
    return text;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw keyError('Claude', 'was rejected. Check the key in the AI provider settings.');
    } else if (err instanceof Anthropic.RateLimitError) {
      throw new Error('RESOURCE_EXHAUSTED: Claude rate limit reached (429). Retry shortly.');
    } else if (err instanceof Anthropic.InternalServerError) {
      throw new Error(`UNAVAILABLE: Claude is busy (${err.status}). Retry in a few seconds.`);
    } else if (err instanceof Anthropic.APIError) {
      throw new Error(`Claude API error ${err.status ?? ''}: ${err.message}`);
    }
    throw err;
  }
}
