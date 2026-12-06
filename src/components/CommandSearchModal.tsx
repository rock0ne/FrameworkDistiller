import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Brain, FileText, HelpCircle, Network, Search, Terminal, X } from 'lucide-react';
import type { Flashcard, GraphNode, QuizQuestion, StudyDocument } from '../types';

export type SearchJumpTarget =
  | { type: 'document'; documentId: string; sectionRef?: string; tab?: 'summary' | 'commands' | 'deep' | 'source' | 'ask' }
  | { type: 'node'; nodeId: string; documentId: string }
  | { type: 'flashcard'; cardId: string; documentId: string }
  | { type: 'quiz'; quizId: string; documentId: string };

interface CommandSearchModalProps {
  open: boolean;
  onClose: () => void;
  documents: StudyDocument[];
  nodes: GraphNode[];
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
  onSelect: (target: SearchJumpTarget) => void;
}

interface SearchHit {
  id: string;
  kind: 'Document' | 'Command' | 'Key Point' | 'Section' | 'Concept' | 'Flashcard' | 'Quiz';
  title: string;
  snippet: string;
  meta: string;
  target: SearchJumpTarget;
}

export const CommandSearchModal: React.FC<CommandSearchModalProps> = ({
  open,
  onClose,
  documents,
  nodes,
  flashcards,
  quizzes,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const docMap = useMemo(() => {
    const map = new Map<string, StudyDocument>();
    for (const d of documents) map.set(d.id, d);
    return map;
  }, [documents]);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    const hits: SearchHit[] = [];

    if (!q) {
      for (const doc of documents.slice(0, 5)) {
        hits.push({
          id: `doc-${doc.id}`,
          kind: 'Document',
          title: doc.title,
          snippet: doc.summary,
          meta: `${doc.shortCode} · ${doc.sections.length} sections`,
          target: { type: 'document', documentId: doc.id },
        });
      }
      for (const node of nodes.slice(0, 4)) {
        hits.push({
          id: `node-${node.id}`,
          kind: 'Concept',
          title: node.label,
          snippet: node.summary,
          meta: `${node.type} · ${docMap.get(node.documentId)?.shortCode ?? 'Library'}`,
          target: { type: 'node', nodeId: node.id, documentId: node.documentId },
        });
      }
      return hits;
    }

    for (const doc of documents) {
      if (
        doc.title.toLowerCase().includes(q) ||
        doc.shortCode.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q)
      ) {
        hits.push({
          id: `doc-${doc.id}`,
          kind: 'Document',
          title: doc.title,
          snippet: doc.summary,
          meta: `${doc.format.toUpperCase()} · ${doc.version}`,
          target: { type: 'document', documentId: doc.id },
        });
      }

      for (const cmd of doc.commands ?? []) {
        if (
          cmd.title.toLowerCase().includes(q) ||
          cmd.command.toLowerCase().includes(q) ||
          cmd.context.toLowerCase().includes(q) ||
          cmd.shell.toLowerCase().includes(q)
        ) {
          hits.push({
            id: `cmd-${cmd.id}`,
            kind: 'Command',
            title: cmd.title,
            snippet: `${cmd.command} — ${cmd.context}`,
            meta: `${doc.shortCode} · ${cmd.shell} · ${cmd.sourceRef}`,
            target: { type: 'document', documentId: doc.id, tab: 'commands' },
          });
        }
      }

      for (const kp of doc.keyPoints) {
        if (kp.title.toLowerCase().includes(q) || kp.detail.toLowerCase().includes(q)) {
          hits.push({
            id: `kp-${kp.id}`,
            kind: 'Key Point',
            title: kp.title,
            snippet: kp.detail,
            meta: `${doc.shortCode} · ${kp.sourceRef}`,
            target: { type: 'document', documentId: doc.id, sectionRef: kp.sourceRef },
          });
        }
      }

      for (const sec of doc.sections) {
        if (
          sec.title.toLowerCase().includes(q) ||
          sec.refLabel.toLowerCase().includes(q) ||
          sec.content.toLowerCase().includes(q)
        ) {
          const idx = sec.content.toLowerCase().indexOf(q);
          const snippet =
            idx >= 0
              ? sec.content.slice(Math.max(0, idx - 50), Math.min(sec.content.length, idx + 130))
              : sec.content.slice(0, 140);
          hits.push({
            id: `sec-${sec.id}`,
            kind: 'Section',
            title: sec.title,
            snippet,
            meta: `${doc.shortCode} · ${sec.refLabel}`,
            target: { type: 'document', documentId: doc.id, sectionRef: sec.refLabel },
          });
        }
      }
    }

    for (const node of nodes) {
      if (node.label.toLowerCase().includes(q) || node.summary.toLowerCase().includes(q)) {
        hits.push({
          id: `node-${node.id}`,
          kind: 'Concept',
          title: node.label,
          snippet: node.summary,
          meta: `Knowledge Map · ${docMap.get(node.documentId)?.shortCode ?? 'Graph'}`,
          target: { type: 'node', nodeId: node.id, documentId: node.documentId },
        });
      }
    }

    for (const card of flashcards) {
      if (card.front.toLowerCase().includes(q) || card.back.toLowerCase().includes(q)) {
        hits.push({
          id: `card-${card.id}`,
          kind: 'Flashcard',
          title: card.front,
          snippet: card.back,
          meta: `${card.level} recall · ${docMap.get(card.documentId)?.shortCode ?? ''}`,
          target: { type: 'flashcard', cardId: card.id, documentId: card.documentId },
        });
      }
    }

    for (const quiz of quizzes) {
      if (quiz.question.toLowerCase().includes(q) || quiz.explanation.toLowerCase().includes(q)) {
        hits.push({
          id: `quiz-${quiz.id}`,
          kind: 'Quiz',
          title: quiz.question,
          snippet: quiz.explanation,
          meta: `Quiz · ${docMap.get(quiz.documentId)?.shortCode ?? ''}`,
          target: { type: 'quiz', quizId: quiz.id, documentId: quiz.documentId },
        });
      }
    }

    return hits.slice(0, 30);
  }, [query, documents, nodes, flashcards, quizzes, docMap]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(results.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      onSelect(results[activeIndex].target);
      onClose();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  const renderIcon = (kind: SearchHit['kind']) => {
    switch (kind) {
      case 'Document':
        return <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
      case 'Command':
        return <Terminal className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
      case 'Concept':
        return <Network className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
      case 'Flashcard':
        return <Brain className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
      case 'Quiz':
        return <HelpCircle className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />;
      default:
        return <BookOpen className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-16 sm:pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search NIST controls, protocols, concepts, flashcards, or source passages..."
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {results.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No offline matches for "{query}"
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try control IDs (AC-2, GV.SC, TLS 1.3), framework names, or concepts.
              </p>
            </div>
          ) : (
            results.map((hit, idx) => (
              <button
                key={hit.id}
                type="button"
                onClick={() => {
                  onSelect(hit.target);
                  onClose();
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                  idx === activeIndex
                    ? 'bg-slate-100/90 dark:bg-slate-800/80'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="mt-0.5">{renderIcon(hit.kind)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {hit.title}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      {hit.kind}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {hit.snippet}
                  </p>
                  <div className="mt-1 text-[11px] font-mono text-slate-400 dark:text-slate-500">
                    {hit.meta}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
          <span>Full-text local index · works 100% offline</span>
          <span className="font-mono tabular-nums">{results.length} results</span>
        </div>
      </div>
    </div>
  );
};
