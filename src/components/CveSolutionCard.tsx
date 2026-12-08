// One saved CVE solution (1.1.1), shown under its feed item and in Feeds > Saved solutions.
import React from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import type { CveSolution } from '../lib/cveSolution';

function Section({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</div>
      <ul className="list-disc pl-5 space-y-0.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

export function CveSolutionCard({
  solution,
  onOpenLink,
  onDelete,
}: {
  solution: CveSolution;
  onOpenLink: (url: string) => void;
  onDelete?: () => void;
}) {
  return (
    <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 space-y-2">
      <div data-no-speak className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
        <span>
          Solution · {solution.cveId} · {solution.by === 'ai' ? 'written by AI' : 'from the CVE record'} ·{' '}
          {new Date(solution.createdAt).toLocaleDateString()}
        </span>
        {onDelete && (
          <button type="button" onClick={onDelete} className="ml-auto inline-flex items-center gap-1 text-slate-500 hover:text-red-600" title="Delete this saved solution">
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        )}
      </div>
      <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{solution.summary}</p>
      <Section title="What to do" items={solution.actions} />
      <Section title="Fixed versions" items={solution.fixedVersions} />
      <Section title="Workarounds until patched" items={solution.workarounds} />
      <Section title="How to spot exploitation" items={solution.detection} />
      {solution.references.length > 0 && (
        <div data-no-speak>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">References</div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {solution.references.map((r) => (
              <button
                key={r.url}
                type="button"
                onClick={() => onOpenLink(r.url)}
                title={r.url}
                className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[11px] text-blue-700 dark:text-blue-400 hover:border-blue-500"
              >
                <ExternalLink className="w-3 h-3" />
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {solution.note && <div data-no-speak className="text-[11px] text-slate-500 dark:text-slate-400">{solution.note}</div>}
    </div>
  );
}
