// Small stand-ins for the Node built-ins server.ts touches, for the Android build only.
import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha2.js';

// ---- multer: reads the file out of the FormData the app sends ----
type Handler = (...args: any[]) => any;

function multer(_opts?: unknown) {
  return {
    single: (field: string) => async (req: any, _res: any, next: Handler) => {
      try {
        req.body = req.body ?? {};
        if (req.rawBody instanceof FormData) {
          for (const [key, value] of req.rawBody.entries()) {
            if (typeof value === 'string') {
              req.body[key] = value;
            } else if (key === field) {
              const bytes = new Uint8Array(await value.arrayBuffer());
              req.file = {
                buffer: Buffer.from(bytes),
                originalname: value.name || 'upload',
                mimetype: value.type || 'application/octet-stream',
                size: bytes.byteLength,
              };
            }
          }
        }
        next();
      } catch (e) {
        next(e);
      }
    },
  };
}
multer.memoryStorage = () => ({});
export const multerShim = multer;

// ---- crypto.createHash('sha256') ----
export const cryptoShim = {
  createHash: (_alg: string) => {
    const chunks: Uint8Array[] = [];
    const api = {
      update(data: Uint8Array | string) {
        chunks.push(typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data));
        return api;
      },
      digest(enc?: string) {
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const all = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) {
          all.set(c, off);
          off += c.length;
        }
        const out = sha256(all);
        return enc === 'hex' ? Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('') : Buffer.from(out);
      },
    };
    return api;
  },
  randomUUID: () => globalThis.crypto.randomUUID(),
};

// ---- http / fs / path / url ----
export const httpShim = {
  createServer: () => ({
    keepAliveTimeout: 0,
    headersTimeout: 0,
    requestTimeout: 0,
    listen: (..._args: unknown[]) => undefined,
  }),
};

export const fsShim = {
  existsSync: () => false,
  readFileSync: () => {
    throw new Error('File system is not available on this device.');
  },
};

const norm = (p: string) => p.replace(/\\/g, '/');
export const pathShim = {
  sep: '/',
  join: (...parts: string[]) => norm(parts.filter(Boolean).join('/')).replace(/\/+/g, '/'),
  resolve: (...parts: string[]) => '/' + norm(parts.filter(Boolean).join('/')).replace(/\/+/g, '/').replace(/^\//, ''),
  dirname: (p: string) => norm(p).replace(/\/[^/]*$/, '') || '/',
  basename: (p: string, ext?: string) => {
    const b = norm(p).split('/').pop() || '';
    return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
  },
  extname: (p: string) => {
    const b = norm(p).split('/').pop() || '';
    const i = b.lastIndexOf('.');
    return i > 0 ? b.slice(i) : '';
  },
};

export const urlShim = {
  fileURLToPath: (u: string) => {
    try {
      return new URL(u).pathname;
    } catch {
      return '/';
    }
  },
};
