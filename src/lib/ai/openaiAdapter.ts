// ChatGPT (OpenAI API) provider for Framework Distiller, via the official OpenAI SDK.
import OpenAI from 'openai';
import { jsonInstruction, keyError, type NormalRequest } from './providers.ts';

const clients = new Map<string, OpenAI>();

function client(apiKey: string): OpenAI {
  let c = clients.get(apiKey);
  if (!c) {
    // dangerouslyAllowBrowser: the Android build calls OpenAI from the phone with the
    // user's own key, stored only on that device.
    c = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });
    clients.set(apiKey, c);
  }
  return c;
}

/** Read-aloud with a ChatGPT voice. Returns MP3 bytes. */
export async function speakWithOpenAI(
  text: string,
  voice: string,
  instructions: string,
  apiKey: string
): Promise<Uint8Array> {
  if (!apiKey) throw keyError('ChatGPT', 'is not set. ChatGPT voices need a ChatGPT API key.');
  try {
    const res = await client(apiKey).audio.speech.create({
      model: 'gpt-4o-mini-tts',
      voice,
      input: text,
      instructions,
      response_format: 'mp3',
    });
    return new Uint8Array(await res.arrayBuffer());
  } catch (err) {
    if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) {
      throw keyError('ChatGPT', 'was rejected. Check the key in the AI provider settings.');
    } else if (err instanceof OpenAI.RateLimitError) {
      throw new Error('RESOURCE_EXHAUSTED: ChatGPT rate limit or quota reached (429). Retry shortly or check billing.');
    } else if (err instanceof OpenAI.APIError) {
      throw new Error(`ChatGPT voice error ${err.status ?? ''}: ${err.message}`);
    }
    throw err;
  }
}

export async function generateWithOpenAI(req: NormalRequest, apiKey: string, model: string): Promise<string> {
  if (!apiKey) throw keyError('ChatGPT', 'is not set. Add it in the AI provider settings.');

  const content: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [];
  for (const p of req.parts) {
    if (p.kind === 'image' && p.base64) {
      content.push({ type: 'image_url', image_url: { url: `data:${p.mimeType};base64,${p.base64}` } });
    } else if (p.kind === 'document' && p.base64) {
      content.push({
        type: 'file',
        file: { filename: 'page.pdf', file_data: `data:application/pdf;base64,${p.base64}` },
      });
    }
  }
  const text = req.parts
    .filter((p) => p.kind === 'text' && p.text)
    .map((p) => p.text)
    .join('\n\n');
  content.push({ type: 'text', text: text || '(no text)' });

  try {
    const res = await client(apiKey).chat.completions.create({
      model,
      messages: [
        { role: 'system', content: (req.system || 'You are a precise technical study assistant.') + jsonInstruction(req) },
        { role: 'user', content },
      ],
      ...(req.wantsJson ? { response_format: { type: 'json_object' as const } } : {}),
      ...(req.maxOutputTokens ? { max_completion_tokens: req.maxOutputTokens } : {}),
    });
    return res.choices[0]?.message?.content ?? '';
  } catch (err) {
    if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) {
      throw keyError('ChatGPT', 'was rejected. Check the key in the AI provider settings.');
    } else if (err instanceof OpenAI.RateLimitError) {
      throw new Error('RESOURCE_EXHAUSTED: ChatGPT rate limit or quota reached (429). Retry shortly or check billing.');
    } else if (err instanceof OpenAI.InternalServerError) {
      throw new Error(`UNAVAILABLE: ChatGPT is busy (${err.status}). Retry in a few seconds.`);
    } else if (err instanceof OpenAI.APIError) {
      throw new Error(`ChatGPT API error ${err.status ?? ''}: ${err.message}`);
    }
    throw err;
  }
}
