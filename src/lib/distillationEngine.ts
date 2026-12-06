import type {
  BookDigest,
  DocumentSection,
  Flashcard,
  GraphEdge,
  GraphNode,
  QuizQuestion,
  StudyDocument,
  StudyLens,
} from '../types';
import { safeFetchJson, sampleSectionsForApi } from './api';
import { buildBookDigestPipeline } from './digestRunner';
import type { DigestBuildProgress } from './digestRunner';
import { buildLocalOfflineDistillation } from './localExtract';
import { buildOfflineBookDigest } from './offlineDigest';

export interface DistillApiResponseItem {
  shortCode: string;
  category: string;
  tldr?: {
    oneLiner: string;
    keyBullets: string[];
    bottomLineAction: string;
  };
  hook?: string;
  summary: string;
  visualTakeaways: string[];
  chapters?: Array<{
    title: string;
    refLabel: string;
    coreIdea: string;
    keyTakeaways: string[];
  }>;
  keyOutcomes?: Array<{
    statement: string;
    verificationPrompt: string;
    sourceRef: string;
  }>;
  commands?: Array<{
    title: string;
    command: string;
    shell: string;
    context: string;
    expectedOutput: string;
    sourceRef: string;
    origin?: 'extracted' | 'lab-verification';
    caution?: string;
  }>;
  keyPoints: Array<{
    title: string;
    detail: string;
    sourceRef: string;
    importance: 'core' | 'supporting' | 'trap';
  }>;
  deepProcessing: {
    bigPictureSchema: string;
    verticalTranslation?: {
      cisaAssurance: string;
      cisspArchitecture: string;
      cysaDetection: string;
      btl2Telemetry: string;
      teacherExtraction: string;
    };
    comparisons: Array<{
      conceptA: string;
      conceptB: string;
      similarity: string;
      criticalDifference: string;
      whenToApply: string;
    }>;
    analogies: Array<{
      concept: string;
      analogy: string;
      breakdownLimit: string;
    }>;
    challenges: Array<{
      prompt: string;
      targetSchemaLinks: string[];
      sourceRef: string;
    }>;
  };
  mindMapNodes: Array<{
    key: string;
    label: string;
    type: GraphNode['type'];
    sourceRef: string;
    summary: string;
  }>;
  mindMapEdges: Array<{
    sourceKey: string;
    targetKeyOrExistingLabel: string;
    relation: GraphEdge['relation'];
    note?: string;
  }>;
  flashcards: Array<{
    level: Flashcard['level'];
    front: string;
    back: string;
    schemaLink: string;
    sourceRef: string;
    sourceExcerpt: string;
  }>;
  quizQuestions: Array<{
    level: QuizQuestion['level'];
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    schemaTakeaway: string;
    sourceRef: string;
  }>;
}

export interface DistillationResult {
  document: StudyDocument;
  nodes: GraphNode[];
  edges: GraphEdge[];
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
}

function formatPageRef(pages: number[] | undefined, fallback = 'Page 1'): string {
  if (!pages || pages.length === 0) return fallback;
  const uniq = Array.from(new Set(pages)).sort((a, b) => a - b);
  return uniq.length === 1 ? `Page ${uniq[0]}` : `Pages ${uniq[0]}–${uniq[uniq.length - 1]}`;
}

function compactTitleFromClaim(claim: string, maxLen = 68): string {
  const clean = claim.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean.replace(/[.!?]+$/, '');
  const clause = clean.split(/[:;—–]/)[0]?.trim() || clean;
  if (clause.length >= 16 && clause.length <= maxLen) return clause;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 24 ? slice.slice(0, lastSpace) : slice).replace(/[,;:\-]+$/, '').trim();
}

/**
 * Synchronizes a StudyDocument's top-level digest-aligned summary fields
 * (tldr, summary, visualTakeaways, chapters, keyPoints) directly from a verified
 * chapter-synthesized BookDigest so there is one non-extractive source of truth.
 */
export function syncDocumentFieldsFromDigest(
  doc: StudyDocument,
  digest: BookDigest
): StudyDocument {
  const now = Date.now();

  const tldrOneLiner = digest.tldr?.lines?.[0]?.text || digest.point.text;
  const tldrBullets = (digest.tldr?.lines?.slice(1, 4) ?? []).map((l) => l.text);
  const fallbackBullets = digest.core_ideas.slice(0, 3).map((c) => c.claim);
  const bottomLineAction =
    digest.tldr?.start_with?.text ||
    digest.do?.[0]?.action ||
    'Review the Core Ideas and apply the first operational check in your environment.';

  const digestChapters = digest.chapter_map.map((cm, idx) => {
    const start = cm.pages[0] ?? 1;
    const end = cm.pages[1] ?? start;
    const chapterIdeas = digest.core_ideas
      .filter((ci) => ci.pages.some((p) => p >= start && p <= end))
      .slice(0, 3)
      .map((ci) => ci.claim);
    return {
      id: `${doc.id}-ch-${idx + 1}`,
      index: idx + 1,
      title: cm.chapter,
      refLabel: start === end ? `Page ${start}` : `Pages ${start}–${end}`,
      coreIdea: cm.chapter_summary || cm.line,
      keyTakeaways: chapterIdeas.length > 0 ? chapterIdeas : [cm.line],
    };
  });

  const syncedKeyPoints: StudyDocument['keyPoints'] = [
    ...digest.core_ideas.slice(0, 6).map((ci, idx) => ({
      id: `${doc.id}-kp-core-${idx + 1}`,
      title: compactTitleFromClaim(ci.claim),
      detail: ci.reasoning || ci.claim,
      sourceRef: formatPageRef(ci.pages),
      importance: (ci.depth === 'brief' ? 'core' : 'supporting') as 'core' | 'supporting',
    })),
    ...digest.watch_out.slice(0, 3).map((wo, idx) => ({
      id: `${doc.id}-kp-trap-${idx + 1}`,
      title: compactTitleFromClaim(wo.text, 64),
      detail: wo.text,
      sourceRef: formatPageRef(wo.pages),
      importance: 'trap' as const,
    })),
  ];

  const visualTakeaways =
    digest.key_insights.length >= 3
      ? digest.key_insights.slice(0, 4).map((ki) => ki.insight)
      : digest.core_ideas.slice(0, 4).map((ci) => ci.claim);

  return {
    ...doc,
    updatedAt: now,
    digest,
    tldr: {
      oneLiner: tldrOneLiner,
      keyBullets: tldrBullets.length > 0 ? tldrBullets : fallbackBullets,
      bottomLineAction,
    },
    summary: digest.point.text || doc.summary,
    visualTakeaways: visualTakeaways.length > 0 ? visualTakeaways : doc.visualTakeaways,
    chapters: digestChapters.length > 0 ? digestChapters : doc.chapters,
    keyPoints: syncedKeyPoints.length > 0 ? syncedKeyPoints : doc.keyPoints,
  };
}

function assembleFromApiDistill(params: {
  docId: string;
  createdAt: number;
  docTitle: string;
  versionStr: string;
  publicationDate: string;
  sourceUrl?: string;
  format: string;
  sha256: string;
  charCount: number;
  sampledCharCount: number;
  lens: StudyLens;
  sections: DocumentSection[];
  existingNodes: GraphNode[];
  distilled: DistillApiResponseItem;
  digest: BookDigest;
  preserveQaHistory?: StudyDocument['qaHistory'];
}): DistillationResult {
  const now = Date.now();
  const { docId, lens, distilled, digest } = params;

  const baseDocument: StudyDocument = {
    id: docId,
    title: params.docTitle,
    shortCode: distilled.shortCode || params.docTitle.slice(0, 16),
    category: distilled.category || 'Technical Document',
    format: params.format,
    version: params.versionStr,
    publicationDate: params.publicationDate,
    sourceUrl: params.sourceUrl,
    sha256: params.sha256,
    createdAt: params.createdAt,
    updatedAt: now,
    lens,
    distilledWith: 'ai',
    charCount: params.charCount,
    sampledCharCount: params.sampledCharCount,
    digest,
    tldr: distilled.tldr,
    hook: distilled.hook || digest.point.text,
    summary: distilled.summary || digest.point.text,
    visualTakeaways: distilled.visualTakeaways || [],
    chapters: (distilled.chapters || []).map((ch, i) => ({
      id: `${docId}-ch-${now}-${i + 1}`,
      index: i + 1,
      title: ch.title,
      refLabel: ch.refLabel,
      coreIdea: ch.coreIdea,
      keyTakeaways: ch.keyTakeaways || [],
    })),
    keyOutcomes: (distilled.keyOutcomes || []).map((out, i) => ({
      id: `${docId}-out-${now}-${i + 1}`,
      statement: out.statement,
      verificationPrompt: out.verificationPrompt,
      sourceRef: out.sourceRef,
      attained: false,
    })),
    commands: (distilled.commands || []).map((cmd, i) => ({
      id: `${docId}-cmd-${now}-${i + 1}`,
      title: cmd.title,
      command: cmd.command,
      shell: cmd.shell || 'cli',
      context: cmd.context,
      expectedOutput: cmd.expectedOutput,
      sourceRef: cmd.sourceRef,
      origin: cmd.origin || 'extracted',
      caution: cmd.caution,
      practiced: false,
    })),
    keyPoints: (distilled.keyPoints || []).map((kp, i) => ({
      ...kp,
      id: `${docId}-kp-${now}-${i + 1}`,
    })),
    deepProcessing: {
      bigPictureSchema: distilled.deepProcessing?.bigPictureSchema || digest.point.text,
      verticalTranslation: distilled.deepProcessing?.verticalTranslation,
      comparisons: (distilled.deepProcessing?.comparisons || []).map((c, i) => ({
        ...c,
        id: `${docId}-cmp-${now}-${i + 1}`,
      })),
      analogies: (distilled.deepProcessing?.analogies || []).map((a, i) => ({
        ...a,
        id: `${docId}-an-${now}-${i + 1}`,
      })),
      challenges: (distilled.deepProcessing?.challenges || []).map((ch, i) => ({
        ...ch,
        id: `${docId}-chal-${now}-${i + 1}`,
      })),
    },
    sections: params.sections,
    qaHistory: params.preserveQaHistory ?? [],
  };

  // Always keep the chapter-synthesized BookDigest as the single source of truth for Digest/TL;DR/Summary/Chapters/KeyPoints
  const document = syncDocumentFieldsFromDigest(baseDocument, digest);

  const keyToNodeId = new Map<string, string>();
  const existingByLabel = new Map<string, string>();
  for (const n of params.existingNodes) {
    if (n.documentId !== docId) {
      existingByLabel.set(n.label.toLowerCase(), n.id);
    }
  }

  const nodes: GraphNode[] = (distilled.mindMapNodes || []).map((mn, i) => {
    const id = `node-${docId}-${now}-${i + 1}`;
    keyToNodeId.set(mn.key, id);
    keyToNodeId.set(mn.label.toLowerCase(), id);
    return {
      id,
      label: mn.label,
      type: mn.type,
      documentId: docId,
      sourceRef: mn.sourceRef,
      summary: mn.summary,
    };
  });

  const edges: GraphEdge[] = [];
  const seenEdges = new Set<string>();
  (distilled.mindMapEdges || []).forEach((me, i) => {
    const sourceId = keyToNodeId.get(me.sourceKey) || keyToNodeId.get(me.sourceKey.toLowerCase());
    const targetId =
      keyToNodeId.get(me.targetKeyOrExistingLabel) ||
      keyToNodeId.get(me.targetKeyOrExistingLabel.toLowerCase()) ||
      existingByLabel.get(me.targetKeyOrExistingLabel.toLowerCase());

    if (sourceId && targetId && sourceId !== targetId) {
      const edgeSig = `${sourceId}->${targetId}:${me.relation}`;
      if (!seenEdges.has(edgeSig)) {
        seenEdges.add(edgeSig);
        edges.push({
          id: `edge-${docId}-${now}-${i + 1}`,
          source: sourceId,
          target: targetId,
          relation: me.relation,
          note: me.note,
        });
      }
    }
  });

  const flashcards: Flashcard[] = (distilled.flashcards || []).map((fc, i) => ({
    id: `fc-${docId}-${now}-${i + 1}`,
    documentId: docId,
    sourceRef: fc.sourceRef,
    lens,
    level: fc.level,
    front: fc.front,
    back: fc.back,
    schemaLink: fc.schemaLink,
    sourceExcerpt: fc.sourceExcerpt,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    dueAt: now,
    createdAt: now,
  }));

  const quizzes: QuizQuestion[] = (distilled.quizQuestions || []).map((q, i) => ({
    id: `qz-${docId}-${now}-${i + 1}`,
    documentId: docId,
    sourceRef: q.sourceRef,
    level: q.level,
    question: q.question,
    options: q.options.slice(0, 4),
    correctIndex: Math.max(0, Math.min(q.correctIndex, q.options.length - 1)),
    explanation: q.explanation,
    schemaTakeaway: q.schemaTakeaway,
  }));

  return { document, nodes, edges, flashcards, quizzes };
}

/**
 * Digest-First AI Distillation Engine:
 * 1. Prioritizes building the chapter-by-chapter Book Digest v2 (Point, Core Ideas,
 *    Details, Actions, Watch Outs, Chapter Map, TL;DR, Summary, Key Insights) by
 *    processing each chapter as a distinct unit of context (Stages 0–4).
 * 2. Feeds that verified chapter-synthesized Digest into /api/distill to derive the
 *    Knowledge Graph, Deep Processing schemas, Hands-On Commands, Flashcards & Quizzes
 *    with zero extractive sentence-picking.
 */
export async function runDigestFirstDistillation(params: {
  existingDocument?: StudyDocument;
  docTitle: string;
  versionStr: string;
  publicationDate: string;
  sourceUrl?: string;
  format: string;
  sha256: string;
  charCount: number;
  lens: StudyLens;
  sections: DocumentSection[];
  existingNodes: GraphNode[];
  otherDocuments: StudyDocument[];
  onProgress?: (statusText: string, progress?: DigestBuildProgress) => void;
}): Promise<DistillationResult> {
  const now = Date.now();
  const docId =
    params.existingDocument?.id ?? `doc-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = params.existingDocument?.createdAt ?? now;

  // Build temporary StudyDocument shell for the chapter-by-chapter Book Digest pipeline
  const shellDoc: StudyDocument = params.existingDocument
    ? {
        ...params.existingDocument,
        title: params.docTitle,
        lens: params.lens,
        sections: params.sections,
      }
    : {
        id: docId,
        title: params.docTitle,
        shortCode: params.docTitle.slice(0, 16),
        category: 'Technical Document',
        format: params.format,
        version: params.versionStr,
        publicationDate: params.publicationDate,
        sourceUrl: params.sourceUrl,
        sha256: params.sha256,
        createdAt,
        updatedAt: now,
        lens: params.lens,
        distilledWith: 'ai',
        charCount: params.charCount,
        sampledCharCount: params.charCount,
        summary: '',
        visualTakeaways: [],
        keyPoints: [],
        deepProcessing: { bigPictureSchema: '', comparisons: [], analogies: [], challenges: [] },
        sections: params.sections,
        qaHistory: [],
      };

  // --- PRIORITY STEP 1: Chapter-by-Chapter Book Digest (Stages 0 -> 4) ---
  params.onProgress?.(
    'Stage 0 · Preparing chapters as distinct context units for Book Digest synthesis…'
  );
  const digest = await buildBookDigestPipeline({
    document: shellDoc,
    otherDocuments: params.otherDocuments,
    onProgress: (p) => {
      params.onProgress?.(`${p.label} — ${p.detail}`, p);
    },
  });

  // --- STEP 2: Derive Graph, Deep Processing, Commands, Flashcards & Quiz from Verified Digest ---
  params.onProgress?.(
    'Building Knowledge Graph, Deep Processing schemas, Hands-On Commands, Flashcards & Quiz from Book Digest…',
    {
      stage: 5,
      label: 'Finalizing study artifacts from Digest',
      detail: 'Deriving graph links, active recall cards, and quiz questions from verified Digest…',
      percent: 96,
    }
  );

  const compactExcerpts = sampleSectionsForApi(
    params.sections.map((s) => ({
      refLabel: s.refLabel,
      title: s.title,
      content: s.content,
    })),
    10000,
    8
  );

  const otherNodes = params.existingNodes.filter((n) => n.documentId !== docId);

  try {
    const distillJson = await safeFetchJson<{
      distilled: DistillApiResponseItem;
      coverage?: { sampledChars?: number };
    }>(
      '/api/distill',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: params.docTitle,
          lens: params.lens,
          sections: compactExcerpts,
          existingNodeLabels: otherNodes.map((n) => n.label),
          digest: {
            book_type: digest.book_type,
            audience: digest.audience,
            purpose: digest.purpose,
            point: digest.point,
            tldr: digest.tldr,
            summary: digest.summary,
            key_insights: digest.key_insights,
            core_ideas: digest.core_ideas,
            details: digest.details,
            do: digest.do,
            watch_out: digest.watch_out,
            chapter_map: digest.chapter_map,
          },
        }),
      },
      { timeoutMs: 110_000, retries: 1 }
    );

    return assembleFromApiDistill({
      docId,
      createdAt,
      docTitle: params.docTitle,
      versionStr: params.versionStr,
      publicationDate: params.publicationDate,
      sourceUrl: params.sourceUrl,
      format: params.format,
      sha256: params.sha256,
      charCount: params.charCount,
      sampledCharCount: params.charCount,
      lens: params.lens,
      sections: params.sections,
      existingNodes: params.existingNodes,
      distilled: distillJson.distilled,
      digest,
      preserveQaHistory: params.existingDocument?.qaHistory,
    });
  } catch {
    // Never discard the verified chapter-by-chapter Book Digest if study-graph enrichment blips:
    // synthesize local graph/cards/quizzes around the verified AI Digest cleanly.
    const combined = params.sections.map((s) => `${s.title}\n${s.content}`).join('\n\n');
    const localFallback = await buildLocalOfflineDistillation({
      title: params.docTitle,
      rawText: combined,
      sections: params.sections,
      format: params.format,
      version: params.versionStr,
      publicationDate: params.publicationDate,
      sourceUrl: params.sourceUrl,
      lens: params.lens,
      existingNodes: otherNodes,
    });
    const syncedDoc = syncDocumentFieldsFromDigest(
      {
        ...localFallback.document,
        id: docId,
        createdAt,
        sha256: params.sha256 || localFallback.document.sha256,
        distilledWith: 'ai',
        qaHistory: params.existingDocument?.qaHistory ?? [],
      },
      digest
    );
    return {
      document: syncedDoc,
      nodes: localFallback.nodes.map((n) => ({ ...n, documentId: docId })),
      edges: localFallback.edges,
      flashcards: localFallback.flashcards.map((f) => ({ ...f, documentId: docId })),
      quizzes: localFallback.quizzes.map((q) => ({ ...q, documentId: docId })),
    };
  }
}

/**
 * Digest-First Offline Distillation Engine:
 * Builds the chapter-by-chapter offline Book Digest first (Point, Core Ideas, Details,
 * Actions, Watch Outs, Chapter Map, TL;DR, Summary, Key Insights), then synchronizes
 * all document summary fields from that Digest so offline ingestion also avoids raw
 * extractive sentence-picking.
 */
export async function runOfflineDigestFirstDistillation(params: {
  existingDocument?: StudyDocument;
  docTitle: string;
  versionStr: string;
  publicationDate: string;
  sourceUrl?: string;
  format: string;
  sha256: string;
  lens: StudyLens;
  sections: DocumentSection[];
  existingNodes: GraphNode[];
  otherDocuments: StudyDocument[];
  onProgress?: (statusText: string) => void;
}): Promise<DistillationResult> {
  params.onProgress?.('Preparing local study index & knowledge graph…');
  const combined = params.sections.map((s) => `${s.title}\n${s.content}`).join('\n\n');
  const localRes = await buildLocalOfflineDistillation({
    title: params.docTitle,
    rawText: combined,
    sections: params.sections,
    format: params.format,
    version: params.versionStr,
    publicationDate: params.publicationDate,
    sourceUrl: params.sourceUrl,
    lens: params.lens,
    existingNodes: params.existingNodes,
  });

  const docId = params.existingDocument?.id ?? localRes.document.id;
  localRes.document.id = docId;
  localRes.document.sha256 = params.sha256 || localRes.document.sha256;
  if (params.existingDocument) {
    localRes.document.createdAt = params.existingDocument.createdAt;
    localRes.document.qaHistory = params.existingDocument.qaHistory;
  }

  params.onProgress?.(
    'Building chapter-by-chapter offline Book Digest (Point, Core Ideas, Details, Actions & Watch Outs)…'
  );
  const digest = await buildOfflineBookDigest({
    document: localRes.document,
    otherDocuments: params.otherDocuments,
    onProgress: (p) => params.onProgress?.(`${p.label} — ${p.detail}`),
  });

  const syncedDoc = syncDocumentFieldsFromDigest(localRes.document, digest);
  return {
    document: syncedDoc,
    nodes: localRes.nodes.map((n) => ({ ...n, documentId: docId })),
    edges: localRes.edges,
    flashcards: localRes.flashcards.map((f) => ({ ...f, documentId: docId })),
    quizzes: localRes.quizzes.map((q) => ({ ...q, documentId: docId })),
  };
}
