import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Download,
  ExternalLink,
  GitBranch,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { StudyDocument } from '../types';

interface SummaryFlowchartProps {
  document: StudyDocument;
  onJumpToRef: (sourceRef: string) => void;
}

type FlowStepKind = 'start' | 'core' | 'supporting' | 'trap' | 'outcome';

interface FlowStep {
  id: string;
  kind: FlowStepKind;
  badge: string;
  title: string;
  detail: string;
  sourceRef?: string;
  edgeLabel?: string;
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (text.length > lines.join(' ').length + 2) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(4, maxChars - 1))}…`;
    }
  }
  return lines;
}

const STEP_STYLES: Record<
  FlowStepKind,
  { fill: string; stroke: string; badgeFill: string; label: string }
> = {
  start: {
    fill: '#1E3A8A',
    stroke: '#60A5FA',
    badgeFill: '#93C5FD',
    label: 'Summary Anchor',
  },
  core: {
    fill: '#0F172A',
    stroke: '#3B82F6',
    badgeFill: '#60A5FA',
    label: 'Core Principle',
  },
  supporting: {
    fill: '#0F172A',
    stroke: '#14B8A6',
    badgeFill: '#5EEAD4',
    label: 'Mechanism / Step',
  },
  trap: {
    fill: '#291509',
    stroke: '#F59E0B',
    badgeFill: '#FCD34D',
    label: 'Decision / Trap Gate',
  },
  outcome: {
    fill: '#064E3B',
    stroke: '#34D399',
    badgeFill: '#6EE7B7',
    label: 'Schema Outcome',
  },
};

export const SummaryFlowchart: React.FC<SummaryFlowchartProps> = ({
  document,
  onJumpToRef,
}) => {
  const [orientation, setOrientation] = useState<'horizontal' | 'vertical'>('horizontal');
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState<string>('flow-start');
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    setSelectedId('flow-start');
  }, [document.id]);

  const steps = useMemo<FlowStep[]>(() => {
    const list: FlowStep[] = [
      {
        id: 'flow-start',
        kind: 'start',
        badge: '00 · SUMMARY',
        title: document.shortCode,
        detail: document.summary,
        sourceRef: document.sections[0]?.refLabel,
        edgeLabel: 'establishes',
      },
    ];

    // Order key points into a logical operational sequence: core -> supporting -> trap gates
    const cores = document.keyPoints.filter((k) => k.importance === 'core');
    const supportings = document.keyPoints.filter((k) => k.importance === 'supporting');
    const traps = document.keyPoints.filter((k) => k.importance === 'trap');

    const orderedKeyPoints = [...cores, ...supportings, ...traps].slice(0, 7);

    orderedKeyPoints.forEach((kp, idx) => {
      list.push({
        id: `flow-kp-${kp.id}`,
        kind: kp.importance,
        badge:
          kp.importance === 'trap'
            ? `CHECK ${idx + 1} · TRAP`
            : kp.importance === 'core'
              ? `0${idx + 1} · CORE`
              : `0${idx + 1} · FLOW`,
        title: kp.title,
        detail: kp.detail,
        sourceRef: kp.sourceRef,
        edgeLabel:
          kp.importance === 'trap'
            ? 'verify gate'
            : kp.importance === 'core'
              ? 'drives'
              : 'enforces',
      });
    });

    // If a document has very few key points, supplement with visual takeaways
    if (orderedKeyPoints.length < 2 && document.visualTakeaways.length > 0) {
      document.visualTakeaways.slice(0, 3).forEach((vt, idx) => {
        list.push({
          id: `flow-vt-${idx}`,
          kind: 'supporting',
          badge: `0${list.length} · INSIGHT`,
          title: vt.split(':')[0]?.slice(0, 42) || `Insight ${idx + 1}`,
          detail: vt,
          edgeLabel: 'leads to',
        });
      });
    }

    list.push({
      id: 'flow-outcome',
      kind: 'outcome',
      badge: 'OUTCOME · SCHEMA',
      title: 'Big-Picture Integration',
      detail:
        document.deepProcessing.bigPictureSchema ||
        document.visualTakeaways[0] ||
        'Integrate extracted controls and principles into your cross-framework knowledge graph.',
      edgeLabel: 'integrates',
    });

    return list;
  }, [document]);

  const selectedStep = steps.find((s) => s.id === selectedId) ?? steps[0];

  // Compute clean flowchart coordinates for horizontal (wrapped 3-per-row serpentine) or vertical layout
  const layout = useMemo(() => {
    if (orientation === 'vertical') {
      const boxW = 340;
      const boxH = 88;
      const gapY = 48;
      const startX = 140;
      const startY = 36;
      const nodes = steps.map((step, i) => ({
        step,
        x: startX,
        y: startY + i * (boxH + gapY),
        w: boxW,
        h: boxH,
      }));
      const width = 620;
      const height = startY * 2 + steps.length * boxH + Math.max(0, steps.length - 1) * gapY;
      return { nodes, width, height };
    }

    // Horizontal serpentine flow (3 nodes per row so even 8-9 steps fit cleanly on desktop!)
    const cols = Math.min(3, Math.max(2, steps.length));
    const boxW = 248;
    const boxH = 96;
    const gapX = 72;
    const gapY = 66;
    const padX = 40;
    const padY = 40;

    const nodes = steps.map((step, i) => {
      const row = Math.floor(i / cols);
      const colInRow = i % cols;
      // Serpentine direction: left-to-right on even rows, right-to-left on odd rows
      const col = row % 2 === 0 ? colInRow : cols - 1 - colInRow;
      return {
        step,
        x: padX + col * (boxW + gapX),
        y: padY + row * (boxH + gapY),
        w: boxW,
        h: boxH,
      };
    });

    const rows = Math.ceil(steps.length / cols);
    const width = padX * 2 + cols * boxW + Math.max(0, cols - 1) * gapX;
    const height = padY * 2 + rows * boxH + Math.max(0, rows - 1) * gapY;
    return { nodes, width, height };
  }, [steps, orientation]);

  const handleExportSVG = () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const bg = window.document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', '#0B1120');
    clone.insertBefore(bg, clone.firstChild);
    const svgText = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${document.shortCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-flowchart.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMermaid = () => {
    const dir = orientation === 'vertical' ? 'TD' : 'LR';
    const lines = [`flowchart ${dir}`];
    steps.forEach((s, i) => {
      const id = `S${i}`;
      const cleanTitle = s.title.replace(/"/g, "'");
      if (s.kind === 'start' || s.kind === 'outcome') {
        lines.push(`  ${id}(["${cleanTitle}"])`);
      } else if (s.kind === 'trap') {
        lines.push(`  ${id}{"${cleanTitle}?"}`);
      } else {
        lines.push(`  ${id}["${cleanTitle}"]`);
      }
      if (i > 0) {
        const prev = steps[i - 1];
        lines.push(`  S${i - 1} -->|${prev.edgeLabel || 'next'}| ${id}`);
      }
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${document.shortCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-flowchart.mmd`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="summary-flowchart"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden"
    >
      {/* Header Toolbar */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Visual Process Flowchart
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Auto-generated from executive summary, core principles, supporting flows, and trap decision gates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOrientation('horizontal')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                orientation === 'horizontal'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ArrowRight className="w-3 h-3" />
              Horizontal
            </button>
            <button
              type="button"
              onClick={() => setOrientation('vertical')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                orientation === 'vertical'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ArrowDown className="w-3 h-3" />
              Vertical
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            aria-label="Zoom out flowchart"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            aria-label="Zoom in flowchart"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleExportSVG}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            SVG
          </button>
          <button
            type="button"
            onClick={handleExportMermaid}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Mermaid
          </button>
        </div>
      </div>

      {/* Interactive SVG Flowchart Canvas */}
      <div className="bg-[#0B1120] overflow-x-auto p-3 sm:p-4">
        <div
          style={{
            width: `${Math.round(layout.width * zoom)}px`,
            minWidth: '100%',
          }}
          className="mx-auto flex justify-center"
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width={Math.round(layout.width * zoom)}
            height={Math.round(layout.height * zoom)}
            className="max-w-none select-none"
            role="img"
            aria-label={`Flowchart for ${document.title}`}
          >
            <defs>
              <marker
                id="fc-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#64748B" />
              </marker>
              <marker
                id="fc-arrow-active"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#60A5FA" />
              </marker>
            </defs>

            {/* Connecting Arrows */}
            {layout.nodes.slice(0, -1).map((curr, idx) => {
              const next = layout.nodes[idx + 1];
              const isHighlighted =
                selectedStep.id === curr.step.id || selectedStep.id === next.step.id;

              let pathD = '';
              let labelX = 0;
              let labelY = 0;

              if (orientation === 'vertical') {
                const x1 = curr.x + curr.w / 2;
                const y1 = curr.y + curr.h;
                const x2 = next.x + next.w / 2;
                const y2 = next.y - 2;
                pathD = `M ${x1} ${y1} L ${x2} ${y2}`;
                labelX = x1 + 10;
                labelY = (y1 + y2) / 2 + 4;
              } else {
                const sameRow = Math.abs(curr.y - next.y) < 5;
                if (sameRow) {
                  const goingRight = next.x > curr.x;
                  const x1 = goingRight ? curr.x + curr.w : curr.x;
                  const x2 = goingRight ? next.x - 3 : next.x + next.w + 3;
                  const y = curr.y + curr.h / 2;
                  pathD = `M ${x1} ${y} L ${x2} ${y}`;
                  labelX = (x1 + x2) / 2;
                  labelY = y - 10;
                } else {
                  // Row drop connector (serpentine turn)
                  const x1 = curr.x + curr.w / 2;
                  const y1 = curr.y + curr.h;
                  const x2 = next.x + next.w / 2;
                  const y2 = next.y - 3;
                  const midY = (y1 + y2) / 2;
                  pathD = `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`;
                  labelX = (x1 + x2) / 2 + (x1 === x2 ? 44 : 0);
                  labelY = midY - 8;
                }
              }

              return (
                <g key={`edge-${curr.step.id}`}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isHighlighted ? '#60A5FA' : '#475569'}
                    strokeWidth={isHighlighted ? 2.4 : 1.7}
                    markerEnd={isHighlighted ? 'url(#fc-arrow-active)' : 'url(#fc-arrow)'}
                  />
                  {curr.step.edgeLabel && (
                    <text
                      x={labelX}
                      y={labelY}
                      textAnchor={orientation === 'vertical' ? 'start' : 'middle'}
                      fontSize="10.5"
                      fill={isHighlighted ? '#93C5FD' : '#94A3B8'}
                      style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    >
                      {curr.step.edgeLabel}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Flowchart Nodes */}
            {layout.nodes.map(({ step, x, y, w, h }) => {
              const style = STEP_STYLES[step.kind];
              const isSelected = selectedStep.id === step.id;
              const lines = wrapLines(step.title, orientation === 'vertical' ? 38 : 26, 2);
              const cx = x + w / 2;
              const cy = y + h / 2;

              return (
                <g
                  key={step.id}
                  className="cursor-pointer"
                  onClick={() => setSelectedId(step.id)}
                >
                  {step.kind === 'trap' ? (
                    // Octagonal / Chamfered Decision Gate box (high legibility for technical titles)
                    <polygon
                      points={`${x + 18},${y} ${x + w - 18},${y} ${x + w},${cy} ${x + w - 18},${y + h} ${x + 18},${y + h} ${x},${cy}`}
                      fill={style.fill}
                      stroke={isSelected ? '#FFFFFF' : style.stroke}
                      strokeWidth={isSelected ? 2.6 : 1.6}
                    />
                  ) : (
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      rx={step.kind === 'start' || step.kind === 'outcome' ? h / 2 : 12}
                      fill={style.fill}
                      stroke={isSelected ? '#FFFFFF' : style.stroke}
                      strokeWidth={isSelected ? 2.6 : 1.6}
                    />
                  )}

                  {/* Step Kicker */}
                  <text
                    x={cx}
                    y={y + 24}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight={600}
                    fill={style.badgeFill}
                    style={{ fontFamily: 'JetBrains Mono, monospace' }}
                  >
                    {step.badge}
                  </text>

                  {/* Node Title (1-2 balanced lines) */}
                  {lines.map((line, lineIdx) => (
                    <text
                      key={lineIdx}
                      x={cx}
                      y={y + (lines.length === 1 ? 54 : 46 + lineIdx * 17)}
                      textAnchor="middle"
                      fontSize="12.5"
                      fontWeight={600}
                      fill="#F8FAFC"
                      style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                    >
                      {line}
                    </text>
                  ))}

                  {/* Source Ref Footer */}
                  {step.sourceRef && (
                    <text
                      x={cx}
                      y={y + h - 10}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill="#94A3B8"
                      style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    >
                      {step.sourceRef.slice(0, 26)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Selected Step Detail Bar + Legend */}
      <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-1 max-w-3xl min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
              {STEP_STYLES[selectedStep.kind].label}
            </span>
            {selectedStep.sourceRef && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{selectedStep.sourceRef}</span>
              </>
            )}
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
            {selectedStep.title}
          </h3>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300 break-words">
            {selectedStep.detail}
          </p>
        </div>

        <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
          {selectedStep.sourceRef && (
            <button
              type="button"
              onClick={() => onJumpToRef(selectedStep.sourceRef!)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Verify in Source Reader
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
              Core
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-500 inline-block" />
              Flow
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              Trap Gate
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              Outcome
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
