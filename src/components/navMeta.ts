// Names and icons for every page that can sit on the bottom bar or open from "More" (1.0.4).
import type React from 'react';
import { BookOpen, Brain, CircleHelp, HelpCircle, LayoutDashboard, Network, Rss, Settings } from 'lucide-react';
import type { PageId } from '../lib/navPins';

export interface PageMeta {
  id: PageId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const PAGE_META: ReadonlyArray<PageMeta> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dash', icon: LayoutDashboard },
  { id: 'documents', label: 'Documents', shortLabel: 'Docs', icon: BookOpen },
  { id: 'graph', label: 'Knowledge Map', shortLabel: 'Map', icon: Network },
  { id: 'recall', label: 'Recall', shortLabel: 'Recall', icon: Brain },
  { id: 'quizzes', label: 'Quizzes', shortLabel: 'Quiz', icon: HelpCircle },
  { id: 'feeds', label: 'Feeds', shortLabel: 'Feeds', icon: Rss },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
  { id: 'faq', label: 'FAQ', shortLabel: 'FAQ', icon: CircleHelp },
];

export function pageMeta(id: PageId): PageMeta {
  return PAGE_META.find((p) => p.id === id) ?? PAGE_META[0];
}
