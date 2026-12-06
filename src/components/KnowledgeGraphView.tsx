import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Link2,
  Maximize2,
  Plus,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  GraphEdge,
  GraphEdgeRelation,
  GraphNode,
  GraphNodeType,
  StudyDocument,
} from '../types';

interface KnowledgeGraphViewProps {
  documents: StudyDocument[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  initialDocumentId?: string | 'all';
  initialSelectedNodeId?: string;
  onAddNode: (node: GraphNode) => void;
  onAddEdge: (edge: GraphEdge) => void;
  onJumpToSource: (documentId: string, sectionRef?: string) => void;
}

const NODE_COLORS: Record<GraphNodeType, { fill: string; stroke: string; label: string }> = {
  framework: { fill: '#1D4ED8', stroke: '#93C5FD', label: 'Framework' },
  domain: { fill: '#0F766E', stroke: '#5EEAD4', label: 'Domain' },
  control: { fill: '#0369A1', stroke: '#7DD3FC', label: 'Control' },
  protocol: { fill: '#4338CA', stroke: '#A5B4FC', label: 'Protocol' },
  principle: { fill: '#475569', stroke: '#CBD5E1', label: 'Principle' },
  threat: { fill: '#B91C1C', stroke: '#FCA5A5', label: 'Threat / Trap' },
};

const RELATION_LABELS: Record<GraphEdgeRelation, string> = {
  part_of: 'part of',
  implements: 'implements',
  mitigates: 'mitigates',
  depends_on: 'depends on',
  contrasts_with: 'contrasts',
  maps_to: 'maps to',
};

interface Pos {
  x: number;
  y: number;
}

function computeInitialPositions(
  visibleNodes: GraphNode[],
  visibleEdges: GraphEdge[],
  mode: 'global' | 'mindmap'
): Record<string, Pos> {
  const positions: Record<string, Pos> = {};
  if (visibleNodes.length === 0) return positions;

  if (mode === 'mindmap') {
    // Hierarchical left-to-right mind map centered around framework/root node
    const root =
      visibleNodes.find((n) => n.type === 'framework') || visibleNodes[0];
    positions[root.id] = { x: 180, y: 310 };
    const others = visibleNodes.filter((n) => n.id !== root.id);
    const total = others.length;
    const spacingY = Math.max(72, Math.min(115, 560 / Math.max(1, total)));
    const startY = 310 - ((total - 1) * spacingY) / 2;

    others.forEach((node, idx) => {
      const col = idx % 2 === 0 ? 500 : 770;
      positions[node.id] = {
        x: total <= 6 ? 520 : col,
        y: startY + idx * spacingY,
      };
    });
    return positions;
  }

  // Global Knowledge Graph: group by document around a clean circle, then run light deterministic spring relaxation
  const byDoc = new Map<string, GraphNode[]>();
  for (const n of visibleNodes) {
    const arr = byDoc.get(n.documentId) ?? [];
    arr.push(n);
    byDoc.set(n.documentId, arr);
  }

  const docIds = Array.from(byDoc.keys());
  const centerX = 520;
  const centerY = 320;
  const clusterRadius = Math.max(180, Math.min(260, 140 + docIds.length * 24));

  docIds.forEach((docId, dIdx) => {
    const angle = (dIdx / Math.max(1, docIds.length)) * Math.PI * 2 - Math.PI / 2;
    const cx = centerX + Math.cos(angle) * clusterRadius;
    const cy = centerY + Math.sin(angle) * clusterRadius;
    const group = byDoc.get(docId) ?? [];
    group.forEach((node, nIdx) => {
      if (nIdx === 0) {
        positions[node.id] = { x: cx, y: cy };
      } else {
        const subAngle = angle + ((nIdx - 0.5) / Math.max(1, group.length - 1) - 0.5) * 1.9;
        const r = 98 + (nIdx % 2) * 32;
        positions[node.id] = {
          x: cx + Math.cos(subAngle) * r,
          y: cy + Math.sin(subAngle) * r,
        };
      }
    });
  });

  // 45 iterations of simple repulsion + edge spring so labels never overlap
  for (let iter = 0; iter < 45; iter++) {
    for (let i = 0; i < visibleNodes.length; i++) {
      for (let j = i + 1; j < visibleNodes.length; j++) {
        const a = visibleNodes[i].id;
        const b = visibleNodes[j].id;
        const pa = positions[a];
        const pb = positions[b];
        const dx = pb.x - pa.x || 0.5;
        const dy = pb.y - pa.y || 0.5;
        const dist = Math.hypot(dx, dy) || 1;
        const minDist = 148;
        if (dist < minDist) {
          const push = ((minDist - dist) / dist) * 0.28;
          pa.x -= dx * push;
          pa.y -= dy * push;
          pb.x += dx * push;
          pb.y += dy * push;
        }
      }
    }
    for (const edge of visibleEdges) {
      const pa = positions[edge.source];
      const pb = positions[edge.target];
      if (!pa || !pb) continue;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ideal = 175;
      if (dist > ideal) {
        const pull = ((dist - ideal) / dist) * 0.04;
        pa.x += dx * pull;
        pa.y += dy * pull;
        pb.x -= dx * pull;
        pb.y -= dy * pull;
      }
    }
  }

  return positions;
}

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  documents,
  nodes,
  edges,
  initialDocumentId = 'all',
  initialSelectedNodeId,
  onAddNode,
  onAddEdge,
  onJumpToSource,
}) => {
  const [scopeDocId, setScopeDocId] = useState<string>(initialDocumentId);
  const [typeFilter, setTypeFilter] = useState<GraphNodeType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialSelectedNodeId ?? nodes[0]?.id ?? null
  );
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Pos>({ x: 0, y: 0 });
  const [positions, setPositions] = useState<Record<string, Pos>>({});
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  // Manual link & add concept state
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkRelation, setLinkRelation] = useState<GraphEdgeRelation>('maps_to');
  const [linkNote, setLinkNote] = useState('');
  const [showAddNode, setShowAddNode] = useState(false);
  const [newNodeLabel, setNewNodeLabel] = useState('');
  const [newNodeType, setNewNodeType] = useState<GraphNodeType>('principle');
  const [newNodeSummary, setNewNodeSummary] = useState('');

  useEffect(() => {
    setScopeDocId(initialDocumentId);
  }, [initialDocumentId]);

  useEffect(() => {
    if (initialSelectedNodeId) {
      setSelectedNodeId(initialSelectedNodeId);
    }
  }, [initialSelectedNodeId]);

  const docMap = useMemo(() => {
    const m = new Map<string, StudyDocument>();
    for (const d of documents) m.set(d.id, d);
    return m;
  }, [documents]);

  const visibleNodes = useMemo(() => {
    return nodes.filter((n) => {
      if (scopeDocId !== 'all' && n.documentId !== scopeDocId) return false;
      if (typeFilter !== 'all' && n.type !== typeFilter) return false;
      return true;
    });
  }, [nodes, scopeDocId, typeFilter]);

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () => edges.filter((e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)),
    [edges, visibleNodeIds]
  );

  const layoutMode: 'global' | 'mindmap' = scopeDocId === 'all' ? 'global' : 'mindmap';

  useEffect(() => {
    const next = computeInitialPositions(visibleNodes, visibleEdges, layoutMode);
    setPositions(next);
    setPan({ x: 0, y: 0 });
    setZoom(1);
    if (selectedNodeId && !visibleNodeIds.has(selectedNodeId)) {
      setSelectedNodeId(visibleNodes[0]?.id ?? null);
    }
  }, [scopeDocId, typeFilter, nodes.length, edges.length]);

  const searchLower = search.trim().toLowerCase();
  const matchedNodeIds = useMemo(() => {
    if (!searchLower) return new Set<string>();
    return new Set(
      visibleNodes
        .filter(
          (n) =>
            n.label.toLowerCase().includes(searchLower) ||
            n.summary.toLowerCase().includes(searchLower)
        )
        .map((n) => n.id)
    );
  }, [visibleNodes, searchLower]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id);
  }, [edges, selectedNode]);

  const connectedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNode) return set;
    set.add(selectedNode.id);
    for (const e of connectedEdges) {
      set.add(e.source);
      set.add(e.target);
    }
    return set;
  }, [selectedNode, connectedEdges]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingNodeId && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const scaleX = 1040 / rect.width;
      const scaleY = 640 / rect.height;
      const svgX = ((e.clientX - rect.left) * scaleX - pan.x) / zoom;
      const svgY = ((e.clientY - rect.top) * scaleY - pan.y) / zoom;
      setPositions((prev) => ({
        ...prev,
        [draggingNodeId]: { x: svgX, y: svgY },
      }));
    } else if (panning && panStartRef.current && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const scaleX = 1040 / rect.width;
      const scaleY = 640 / rect.height;
      const dx = (e.clientX - panStartRef.current.x) * scaleX;
      const dy = (e.clientY - panStartRef.current.y) * scaleY;
      setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
    }
  };

  const handleSvgPointerUp = () => {
    setDraggingNodeId(null);
    setPanning(false);
    panStartRef.current = null;
  };

  const handleCreateLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode || !linkTargetId || linkTargetId === selectedNode.id) return;
    onAddEdge({
      id: `edge-manual-${Date.now()}`,
      source: selectedNode.id,
      target: linkTargetId,
      relation: linkRelation,
      note: linkNote.trim() || undefined,
    });
    setLinkTargetId('');
    setLinkNote('');
  };

  const handleCreateNode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNodeLabel.trim()) return;
    const targetDocId =
      scopeDocId !== 'all' ? scopeDocId : selectedNode?.documentId || documents[0]?.id || 'doc-custom';
    const created: GraphNode = {
      id: `node-manual-${Date.now()}`,
      label: newNodeLabel.trim(),
      type: newNodeType,
      documentId: targetDocId,
      sourceRef: 'Learner Schema Note',
      summary: newNodeSummary.trim() || 'Custom concept added during deep processing.',
    };
    onAddNode(created);
    if (selectedNode) {
      onAddEdge({
        id: `edge-manual-auto-${Date.now()}`,
        source: created.id,
        target: selectedNode.id,
        relation: 'maps_to',
        note: 'Linked by learner',
      });
    }
    setSelectedNodeId(created.id);
    setNewNodeLabel('');
    setNewNodeSummary('');
    setShowAddNode(false);
  };

  const handleExportSVG = () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const bg = window.document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', '#0F172A');
    clone.insertBefore(bg, clone.firstChild);
    const svgString = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `knowledge-map-${scopeDocId === 'all' ? 'global' : scopeDocId}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMermaid = () => {
    const lines = ['graph LR'];
    for (const n of visibleNodes) {
      const safeId = n.id.replace(/[^a-zA-Z0-9_]/g, '_');
      const safeLabel = n.label.replace(/"/g, "'");
      lines.push(`  ${safeId}["${safeLabel}"]`);
    }
    for (const e of visibleEdges) {
      const s = e.source.replace(/[^a-zA-Z0-9_]/g, '_');
      const t = e.target.replace(/[^a-zA-Z0-9_]/g, '_');
      lines.push(`  ${s} -->|${RELATION_LABELS[e.relation]}| ${t}`);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `knowledge-map-${scopeDocId === 'all' ? 'global' : scopeDocId}.mmd`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Automated Knowledge Graph & Mind Map
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Auto-updates as you distill documents · Drag nodes, explore cross-framework links, or forge new schema connections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddNode((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Concept
          </button>
          <button
            type="button"
            onClick={handleExportSVG}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export SVG
          </button>
          <button
            type="button"
            onClick={handleExportMermaid}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Mermaid
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={scopeDocId}
          onChange={(e) => setScopeDocId(e.target.value)}
          aria-label="Filter graph scope"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
        >
          <option value="all">Global Knowledge Graph ({nodes.length} concepts)</option>
          {documents.map((doc) => (
            <option key={doc.id} value={doc.id}>
              Mind Map: {doc.shortCode} ({nodes.filter((n) => n.documentId === doc.id).length})
            </option>
          ))}
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as GraphNodeType | 'all')}
          aria-label="Filter node type"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
        >
          <option value="all">All Node Types</option>
          {(Object.keys(NODE_COLORS) as GraphNodeType[]).map((t) => (
            <option key={t} value={t}>
              {NODE_COLORS[t].label}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Highlight concept..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            aria-label="Reset zoom"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.15).toFixed(2))))}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showAddNode && (
        <form
          onSubmit={handleCreateNode}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs text-slate-500 mb-1">Concept Label</label>
            <input
              type="text"
              required
              value={newNodeLabel}
              onChange={(e) => setNewNodeLabel(e.target.value)}
              placeholder="e.g., OAuth 2.1 PKCE"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Type</label>
            <select
              value={newNodeType}
              onChange={(e) => setNewNodeType(e.target.value as GraphNodeType)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              {(Object.keys(NODE_COLORS) as GraphNodeType[]).map((t) => (
                <option key={t} value={t}>
                  {NODE_COLORS[t].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Summary</label>
            <input
              type="text"
              value={newNodeSummary}
              onChange={(e) => setNewNodeSummary(e.target.value)}
              placeholder="How it fits your schema..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Add Node
            </button>
            <button
              type="button"
              onClick={() => setShowAddNode(false)}
              className="px-3 py-2 text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Two-Zone Interactive Canvas + Node Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* SVG Canvas */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#0F172A] overflow-hidden relative min-h-[440px] lg:min-h-[560px]">
          <svg
            ref={svgRef}
            viewBox="0 0 1040 640"
            className="w-full h-full touch-none select-none cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => {
              if (e.target === svgRef.current) {
                setPanning(true);
                panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
              }
            }}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerLeave={handleSvgPointerUp}
          >
            <defs>
              <marker
                id="arrow-edge"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#64748B" />
              </marker>
              <marker
                id="arrow-edge-active"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#60A5FA" />
              </marker>
            </defs>

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Edges */}
              {visibleEdges.map((edge) => {
                const p1 = positions[edge.source];
                const p2 = positions[edge.target];
                if (!p1 || !p2) return null;

                const isHighlighted =
                  selectedNode && (edge.source === selectedNode.id || edge.target === selectedNode.id);
                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                const dist = Math.hypot(dx, dy) || 1;
                const pad = 26;
                const x1 = p1.x + (dx / dist) * pad;
                const y1 = p1.y + (dy / dist) * pad;
                const x2 = p2.x - (dx / dist) * pad;
                const y2 = p2.y - (dy / dist) * pad;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;

                return (
                  <g key={edge.id} opacity={selectedNode && !isHighlighted ? 0.25 : 0.92}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={isHighlighted ? '#60A5FA' : '#475569'}
                      strokeWidth={isHighlighted ? 2.2 : 1.3}
                      strokeDasharray={edge.relation === 'contrasts_with' ? '5 4' : undefined}
                      markerEnd={isHighlighted ? 'url(#arrow-edge-active)' : 'url(#arrow-edge)'}
                    />
                    <text
                      x={mx}
                      y={my - 5}
                      textAnchor="middle"
                      fontSize="10"
                      fill={isHighlighted ? '#BFDBFE' : '#94A3B8'}
                      style={{ fontFamily: 'JetBrains Mono, monospace', pointerEvents: 'none' }}
                    >
                      {RELATION_LABELS[edge.relation]}
                    </text>
                  </g>
                );
              })}

              {/* Nodes */}
              {visibleNodes.map((node) => {
                const pos = positions[node.id];
                if (!pos) return null;
                const palette = NODE_COLORS[node.type] || NODE_COLORS.principle;
                const isSelected = selectedNode?.id === node.id;
                const isMatched = matchedNodeIds.has(node.id);
                const isNeighbor = connectedNodeIds.has(node.id);
                const dimmed =
                  (searchLower && !isMatched) || (selectedNode && !searchLower && !isNeighbor);
                const r = node.type === 'framework' ? 22 : 16;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={dimmed ? 0.28 : 1}
                    className="cursor-pointer"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      setDraggingNodeId(node.id);
                    }}
                  >
                    {(isSelected || isMatched) && (
                      <circle
                        r={r + 7}
                        fill="none"
                        stroke={isMatched ? '#FBBF24' : '#60A5FA'}
                        strokeWidth={2}
                        opacity={0.9}
                      />
                    )}
                    <circle
                      r={r}
                      fill={palette.fill}
                      stroke={isSelected ? '#FFFFFF' : palette.stroke}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                    />
                    <text
                      y={r + 16}
                      textAnchor="middle"
                      fontSize="11.5"
                      fontWeight={isSelected || node.type === 'framework' ? 600 : 500}
                      fill="#F1F5F9"
                      style={{ fontFamily: 'Plus Jakarta Sans, sans-serif', pointerEvents: 'none' }}
                    >
                      {node.label.length > 26 ? `${node.label.slice(0, 25)}…` : node.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Compact Legend Bar */}
          <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-950/85 border border-slate-800 px-3 py-1.5 text-[11px] text-slate-300">
              {(Object.keys(NODE_COLORS) as GraphNodeType[]).map((t) => (
                <span key={t} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block"
                    style={{ backgroundColor: NODE_COLORS[t].fill }}
                  />
                  {NODE_COLORS[t].label}
                </span>
              ))}
            </div>
            <div className="rounded-lg bg-slate-950/85 border border-slate-800 px-2.5 py-1.5 text-[11px] font-mono text-slate-400 tabular-nums">
              {visibleNodes.length} nodes · {visibleEdges.length} links
            </div>
          </div>
        </div>

        {/* Node Inspector Panel */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 flex flex-col justify-between gap-5">
          {selectedNode ? (
            <div className="space-y-5">
              <div className="space-y-1.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{NODE_COLORS[selectedNode.type].label}</span>
                  <span className="font-mono">{docMap.get(selectedNode.documentId)?.shortCode ?? 'Library'}</span>
                </div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {selectedNode.label}
                </h2>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 pt-1">
                  {selectedNode.summary}
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onJumpToSource(selectedNode.documentId, selectedNode.sourceRef)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Open pinned source ({selectedNode.sourceRef})
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Connected Schema Links */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Connected Concepts ({connectedEdges.length})
                </h3>
                {connectedEdges.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Isolated node — forge a link below to integrate this concept into your schema.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {connectedEdges.map((e) => {
                      const isOutgoing = e.source === selectedNode.id;
                      const otherId = isOutgoing ? e.target : e.source;
                      const other = nodes.find((n) => n.id === otherId);
                      if (!other) return null;
                      return (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => setSelectedNodeId(other.id)}
                          className="w-full text-left rounded-lg border border-slate-200/80 dark:border-slate-800 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {other.label}
                            </span>
                            <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
                              {isOutgoing ? `→ ${RELATION_LABELS[e.relation]}` : `← ${RELATION_LABELS[e.relation]}`}
                            </span>
                          </div>
                          {e.note && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {e.note}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Forge New Schema Link */}
              <form
                onSubmit={handleCreateLink}
                className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Link2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  Forge Schema Link
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={linkRelation}
                    onChange={(e) => setLinkRelation(e.target.value as GraphEdgeRelation)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                  >
                    {(Object.keys(RELATION_LABELS) as GraphEdgeRelation[]).map((rel) => (
                      <option key={rel} value={rel}>
                        {RELATION_LABELS[rel]}
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={linkTargetId}
                    onChange={(e) => setLinkTargetId(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                  >
                    <option value="">Target concept...</option>
                    {nodes
                      .filter((n) => n.id !== selectedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                        </option>
                      ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={linkNote}
                  onChange={(e) => setLinkNote(e.target.value)}
                  placeholder="Why do these connect? (optional)"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!linkTargetId}
                  className="w-full rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-40"
                >
                  Connect Concepts
                </button>
              </form>
            </div>
          ) : (
            <div className="my-auto text-center py-12">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Select any node on the canvas
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Inspect pinned source citations and trace cross-framework dependencies.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
