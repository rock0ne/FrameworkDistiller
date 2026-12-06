// Minimal in-browser stand-in for Express, used only by the Android build.
// server.ts registers its /api routes on this object; mobile/bootstrap.ts routes
// window.fetch('/api/...') calls through dispatch() instead of the network.

type Handler = (...args: any[]) => any;
interface Layer {
  kind: 'use' | 'get' | 'post' | 'put' | 'delete';
  path: string | null;
  fns: Handler[];
}

export interface ShimRequest {
  method: string;
  path: string;
  url: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: any;
  file?: { buffer: any; originalname: string; mimetype: string; size: number };
  rawBody: unknown;
}

export class ShimResponse {
  statusCode = 200;
  headers: Record<string, string> = {};
  body: unknown = null;
  ended = false;
  onEnd: (() => void) | null = null;

  status(code: number) {
    this.statusCode = code;
    return this;
  }
  setHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = String(value);
    return this;
  }
  json(obj: unknown) {
    this.setHeader('content-type', 'application/json');
    this.body = JSON.stringify(obj);
    return this.end();
  }
  send(data: unknown) {
    if (data !== null && typeof data === 'object' && !(data instanceof Uint8Array)) {
      return this.json(data);
    }
    this.body = data;
    return this.end();
  }
  sendFile() {
    this.statusCode = 404;
    this.body = 'Not available on this device.';
    return this.end();
  }
  end() {
    if (!this.ended) {
      this.ended = true;
      this.onEnd?.();
    }
    return this;
  }
}

const layers: Layer[] = [];

function matches(layer: Layer, req: ShimRequest): boolean {
  if (layer.kind === 'use') {
    if (!layer.path) return true;
    return req.path === layer.path || req.path.startsWith(layer.path.endsWith('/') ? layer.path : layer.path + '/');
  }
  if (layer.kind.toUpperCase() !== req.method) return false;
  if (layer.path === '*') return false; // SPA fallback: not needed in the app shell
  return layer.path === req.path;
}

export function dispatch(req: ShimRequest): Promise<ShimResponse> {
  const res = new ShimResponse();
  const stack: { layer: Layer; fn: Handler }[] = [];
  for (const layer of layers) for (const fn of layer.fns) stack.push({ layer, fn });

  return new Promise((resolve) => {
    res.onEnd = () => resolve(res);
    let i = 0;
    const next = (err?: unknown): void => {
      if (res.ended) return;
      while (i < stack.length) {
        const { layer, fn } = stack[i++];
        if (!matches(layer, req)) continue;
        const isErrorHandler = fn.length === 4;
        if (Boolean(err) !== isErrorHandler) continue;
        try {
          const out = err ? fn(err, req, res, next) : fn(req, res, next);
          if (out && typeof out.then === 'function') {
            out.then(undefined, (e: unknown) => next(e ?? new Error('Request failed')));
          }
        } catch (e) {
          next(e);
        }
        return;
      }
      if (!res.ended) {
        const message = err instanceof Error ? err.message : err ? String(err) : `No handler for ${req.path}`;
        res.status(err ? 500 : 404).json({ error: message });
      }
    };
    next();
  });
}

function makeApp() {
  const add =
    (kind: Layer['kind']) =>
    (pathOrFn: string | Handler, ...fns: Handler[]) => {
      if (typeof pathOrFn === 'function') layers.push({ kind, path: null, fns: [pathOrFn, ...fns] });
      else layers.push({ kind, path: pathOrFn, fns });
      return app;
    };
  const app: any = {
    use: add('use'),
    get: add('get'),
    post: add('post'),
    put: add('put'),
    delete: add('delete'),
    listen: () => app,
    set: () => app,
  };
  return app;
}

function express() {
  return makeApp();
}

express.json = (_opts?: unknown) => (req: ShimRequest, _res: ShimResponse, next: Handler) => {
  if (req.body === undefined) {
    if (typeof req.rawBody === 'string' && req.rawBody.length > 0) {
      try {
        req.body = JSON.parse(req.rawBody);
      } catch {
        req.body = {};
      }
    } else {
      req.body = {};
    }
  }
  next();
};

express.static = (_dir?: unknown) => (_req: ShimRequest, _res: ShimResponse, next: Handler) => next();

export type Request = ShimRequest;
export type Response = ShimResponse;
export type NextFunction = Handler;
export default express;
