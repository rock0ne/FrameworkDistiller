// A small GitHub client for cloud sync (1.1.0): one private repo, reached with a fine-grained
// token that has "Contents: read and write" on that repo only. Each sync reads the file list
// once, downloads only files that changed, and writes all changes as a single commit.
import { fromBase64 } from './crypto';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface RepoInfo {
  fullName: string;
  private: boolean;
  defaultBranch: string;
  canWrite: boolean;
}

export interface FileChange {
  path: string;
  /** New file text, or null to delete the file. */
  content: string | null;
}

export class GitHubError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const API = 'https://api.github.com';
/** Tree requests carry file text inline; keep each request well under GitHub's size limits. */
const MAX_BATCH_CHARS = 8_000_000;

export function parseRepoName(input: string): string | null {
  const s = input.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  return /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(s) ? s : null;
}

export function createGitHubClient(repo: string, token: string, fetchImpl: FetchLike = (u, i) => fetch(u, i)) {
  const call = async <T>(method: string, path: string, body?: unknown, okStatuses: number[] = []): Promise<{ status: number; data: T }> => {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok && !okStatuses.includes(res.status)) {
      const msg = (data as { message?: string })?.message || res.statusText || 'request failed';
      if (res.status === 401) throw new GitHubError('GitHub did not accept the token. Check it has not expired.', 401);
      if (res.status === 403 && /rate limit/i.test(msg)) throw new GitHubError('GitHub rate limit reached. Sync will try again later.', 403);
      if (res.status === 404) throw new GitHubError(`GitHub could not find ${repo}, or the token cannot see it.`, 404);
      throw new GitHubError(`GitHub: ${msg} (${res.status})`, res.status);
    }
    return { status: res.status, data: data as T };
  };

  const r = `/repos/${repo}`;

  return {
    async info(): Promise<RepoInfo> {
      const { data } = await call<{ full_name: string; private: boolean; default_branch: string; permissions?: { push?: boolean } }>('GET', r);
      return {
        fullName: data.full_name,
        private: data.private,
        defaultBranch: data.default_branch || 'main',
        canWrite: data.permissions?.push !== false,
      };
    },

    /** The branch's latest commit, or null when the repo has no commits yet. */
    async head(branch: string): Promise<string | null> {
      const { status, data } = await call<{ object?: { sha: string } }>('GET', `${r}/git/ref/heads/${branch}`, undefined, [404, 409]);
      return status === 200 ? data.object?.sha ?? null : null;
    },

    /** Every file in the commit: path -> blob sha. */
    async files(commitSha: string): Promise<Map<string, string>> {
      const { data: commit } = await call<{ tree: { sha: string } }>('GET', `${r}/git/commits/${commitSha}`);
      const { data } = await call<{ tree: Array<{ path: string; type: string; sha: string }>; truncated?: boolean }>(
        'GET',
        `${r}/git/trees/${commit.tree.sha}?recursive=1`,
      );
      if (data.truncated) throw new GitHubError('The sync repo has too many files to list.', 413);
      return new Map(data.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
    },

    async blob(sha: string): Promise<string> {
      const { data } = await call<{ content: string; encoding: string }>('GET', `${r}/git/blobs/${sha}`);
      if (data.encoding !== 'base64') return data.content;
      return new TextDecoder().decode(fromBase64(data.content));
    },

    /** First file in an empty repo (the Git data API needs one commit to exist). */
    async createFirstFile(path: string, content: string, message: string): Promise<string> {
      const b64 = btoa(unescape(encodeURIComponent(content)));
      const { data } = await call<{ commit: { sha: string } }>('PUT', `${r}/contents/${path}`, { message, content: b64 });
      return data.commit.sha;
    },

    /**
     * Writes all changes as one commit on top of `parent` and moves the branch to it.
     * Returns the new commit sha and each written file's blob sha. Throws a 409 GitHubError
     * if another device committed in the meantime (the caller syncs again).
     */
    async commit(branch: string, parent: string, changes: FileChange[], message: string): Promise<{ sha: string; blobs: Map<string, string> }> {
      const { data: parentCommit } = await call<{ tree: { sha: string } }>('GET', `${r}/git/commits/${parent}`);
      let tree = parentCommit.tree.sha;
      let batch: FileChange[] = [];
      let size = 0;
      const flush = async () => {
        if (!batch.length) return;
        const { data } = await call<{ sha: string }>('POST', `${r}/git/trees`, {
          base_tree: tree,
          tree: batch.map((c) =>
            c.content === null
              ? { path: c.path, mode: '100644', type: 'blob', sha: null }
              : { path: c.path, mode: '100644', type: 'blob', content: c.content },
          ),
        });
        tree = data.sha;
        batch = [];
        size = 0;
      };
      for (const c of changes) {
        const len = c.content?.length ?? 0;
        if (batch.length && size + len > MAX_BATCH_CHARS) await flush();
        batch.push(c);
        size += len;
      }
      await flush();
      const { data: commit } = await call<{ sha: string }>('POST', `${r}/git/commits`, { message, tree, parents: [parent] });
      const { status } = await call('PATCH', `${r}/git/refs/heads/${branch}`, { sha: commit.sha, force: false }, [422]);
      if (status === 422) throw new GitHubError('Another device synced at the same moment.', 409);
      const written = await this.files(commit.sha);
      const blobs = new Map<string, string>();
      for (const c of changes) if (c.content !== null && written.has(c.path)) blobs.set(c.path, written.get(c.path)!);
      return { sha: commit.sha, blobs };
    },
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
