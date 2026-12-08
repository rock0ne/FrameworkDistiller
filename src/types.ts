export type StudyLens = 'general' | 'audit' | 'blue' | 'builder';

export const LENS_META: Record<
  StudyLens,
  { label: string; shortLabel: string; focus: string }
> = {
  general: {
    label: 'General Study',
    shortLabel: 'General',
    focus: 'Core concepts, schema links, analogies, and clear mental models.',
  },
  audit: {
    label: 'IT Audit / GRC',
    shortLabel: 'Audit / GRC',
    focus: 'Control intent, governance accountability, evidence, IPE, and auditee traps.',
  },
  blue: {
    label: 'Security Ops / Blue Team',
    shortLabel: 'Blue Team',
    focus: 'Telemetry signals, detection engineering, threat mitigation, and response flow.',
  },
  builder: {
    label: 'Engineering / Builder',
    shortLabel: 'Builder',
    focus: 'Protocol mechanics, cryptographic state machines, dependencies, and failure modes.',
  },
};

export interface DocumentSection {
  id: string;
  index: number;
  title: string;
  refLabel: string; // e.g., "Page 4", "GV.OC-01", "Section 2.3"
  content: string;
  pageNumber?: number; // 1-based PDF/book page index
  ocrPoor?: boolean; // true when Stage 0 real-word quality score falls below threshold
}

export interface KeyPoint {
  id: string;
  title: string;
  detail: string;
  sourceRef: string;
  importance: 'core' | 'supporting' | 'trap';
}

export interface ComparisonItem {
  id: string;
  conceptA: string;
  conceptB: string;
  similarity: string;
  criticalDifference: string;
  whenToApply: string;
}

export interface AnalogyItem {
  id: string;
  concept: string;
  analogy: string;
  breakdownLimit: string;
}

export interface DeepChallenge {
  id: string;
  prompt: string;
  targetSchemaLinks: string[];
  sourceRef: string;
  userAnswer?: string;
  selfRadar?: 'isolated' | 'transitional' | 'integrated';
  evaluation?: AnswerEvaluation;
  updatedAt?: number;
}

export interface AnswerEvaluation {
  processingDepth: 'isolated' | 'transitional' | 'integrated';
  strengths: string;
  gaps: string;
  growthReframe: string;
  nextAdjustment: string;
  evaluatedAt: number;
}

export interface VerticalTranslation {
  cisaAssurance: string;
  cisspArchitecture: string;
  cysaDetection: string;
  btl2Telemetry: string;
  teacherExtraction: string;
}

export interface DeepProcessingData {
  bigPictureSchema: string;
  verticalTranslation?: VerticalTranslation;
  comparisons: ComparisonItem[];
  analogies: AnalogyItem[];
  challenges: DeepChallenge[];
}

export interface DocumentQA {
  id: string;
  question: string;
  answer: string;
  citations: string[];
  lens: StudyLens;
  createdAt: number;
}

export interface ChapterBreakdown {
  id: string;
  index: number;
  title: string;
  refLabel: string;
  coreIdea: string;
  keyTakeaways: string[];
}

export interface LearningOutcome {
  id: string;
  statement: string;
  verificationPrompt: string;
  sourceRef: string;
  attained: boolean;
  attainedAt?: number;
}

export interface HandsOnCommand {
  id: string;
  title: string;
  command: string;
  shell: string;
  context: string;
  expectedOutput: string;
  sourceRef: string;
  origin?: 'extracted' | 'lab-verification';
  caution?: string;
  practiced?: boolean;
  practicedAt?: number;
}

export interface TldrSummary {
  oneLiner: string;
  keyBullets: string[];
  bottomLineAction: string;
}

export type DigestBookType =
  | 'reference'
  | 'practitioner'
  | 'standard'
  | 'tutorial'
  | 'argument'
  | 'mixed';

export type DigestChapterType = Exclude<DigestBookType, 'mixed'>;
export type DigestDepth = 'brief' | 'core' | 'full';

export const BOOK_TYPE_META: Record<
  DigestBookType,
  { label: string; coreFocus: string }
> = {
  reference: {
    label: 'Reference / Field Manual',
    coreFocus: 'Task lookups, exact commands & syntax',
  },
  practitioner: {
    label: 'Practitioner Handbook',
    coreFocus: 'Operational use cases, signals, thresholds & false positives',
  },
  standard: {
    label: 'Standard / Framework',
    coreFocus: 'Numbered process steps, inputs, outputs, roles & requirements',
  },
  tutorial: {
    label: 'Technical Tutorial',
    coreFocus: 'Build-order concepts, minimal exact syntax & common errors',
  },
  argument: {
    label: 'Argument / Concept Book',
    coreFocus: 'Central thesis, reasoning, models, application & counterpoints',
  },
  mixed: {
    label: 'Mixed Book',
    coreFocus: 'Chapter-specific templates across multiple book types',
  },
};

export interface DigestChapterDef {
  title: string;
  start_page: number;
  end_page: number;
  type: DigestChapterType;
  pages_estimated?: boolean;
}

export interface DigestCrossBookLink {
  bookId: string;
  bookTitle: string;
  page: number;
  difference: string;
}

export interface DigestPoint {
  text: string;
  pages: number[];
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestCoreIdea {
  id: string;
  claim: string;
  reasoning: string;
  pages: number[];
  depth: 'brief' | 'core';
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
  alsoIn?: DigestCrossBookLink[];
}

export interface DigestDetail {
  id: string;
  text: string;
  exact: string | null;
  pages: number[];
  depth: 'core' | 'full';
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestAction {
  id: string;
  action: string;
  when: string;
  pages: number[];
  depth: 'core' | 'full';
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestWatchOut {
  id: string;
  text: string;
  pages: number[];
  depth: 'core' | 'full';
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestChapterMapEntry {
  chapter: string;
  pages: [number, number];
  line: string;
  type?: DigestChapterType;
  chapter_summary?: string; // Optional 3-5 sentence per-chapter summary opened from chapter map
  /** Page check of the description line and chapter summary together (AI-built digests, 1.0.3+). */
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
  /** The check rejected the description and summary, so they were removed; title and pages stay. */
  textRemoved?: boolean;
}

export interface DigestBeyondBook {
  text: string;
}

export interface DigestTldrLine {
  text: string;
  pages: number[];
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestTldr {
  lines: DigestTldrLine[]; // Line 1: what book gives you; Lines 2-4: 3 concrete takeaways
  start_with: DigestTldrLine; // Last line: "Start with:" single thing to do/read first + page
}

export interface DigestSummaryApproachPart {
  part: string;
  text: string;
  pages: number[];
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestSummaryLimit {
  text: string;
  /** true = the digest's own observation, not stated in the book. */
  beyond_the_book: boolean;
  /** Pages for a limit the book states itself (1.0.3+). */
  pages?: number[];
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestSummary {
  purpose: {
    text: string;
    pages: number[];
    ocrWarning?: boolean;
    verificationStatus?: 'supported' | 'fixed' | 'unverified';
  };
  approach: DigestSummaryApproachPart[];
  after_reading: string;
  limits: DigestSummaryLimit[];
  wordCount: number;
}

export interface DigestKeyInsight {
  id: string;
  insight: string;
  why_it_matters: string;
  apply_it: string;
  pages: number[];
  rank: number;
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

export interface DigestCoverageQuestion {
  question: string;
  answer_from_book: string;
  page: number;
  digest_answers_it: boolean;
}

export interface DigestVerificationSummary {
  /** 'model' = items checked by an AI verifier against page text; 'deterministic' = offline
   *  build, where items were only matched to their source sentences (no model check).
   *  Absent on digests built before v1.0.1. */
  method?: 'model' | 'deterministic';
  deterministicDropped: number;
  modelChecked: number;
  supportedCount: number;
  fixedCount: number;
  removedCount: number;
  /** Items shown without confirmation: not checked (no page, failed batch) or rejected but kept. */
  unverifiedCount?: number;
  /** Of unverifiedCount: items the check rejected that are still shown, marked (1.0.3+). */
  rejectedKeptCount?: number;
}

export interface DigestCoverageSummary {
  scorePct: number;
  answered: number;
  total: number;
  refinedOnce: boolean;
  questions: DigestCoverageQuestion[];
  /** false when no test questions were produced; scorePct is then meaningless. */
  assessed?: boolean;
  chaptersSampled?: number;
  chaptersTotal?: number;
}

/** What reached whole-book synthesis when chapter notes had to be condensed to fit. */
export interface DigestSynthesisInputReport {
  chaptersTotal: number;
  chaptersRepresented: number;
  notesTotal: number;
  notesIncluded: number;
  condensed: boolean;
  /** Chapters whose notes all had to be left out (1.0.3+). */
  omittedChapters?: string[];
}

export interface BookDigest {
  version: 2;
  builtAt: number;
  modelUsed: string;
  statusLabel: 'fast_overview';
  book_type: DigestBookType;
  audience: string;
  purpose: string;
  totalPages: number;
  totalBookWords: number;
  targetWords: number;
  actualWords: number;
  ocrPoorPages: number[];
  chapters: DigestChapterDef[];
  tldr: DigestTldr;
  summary: DigestSummary;
  key_insights: DigestKeyInsight[];
  point: DigestPoint;
  core_ideas: DigestCoreIdea[];
  details: DigestDetail[];
  do: DigestAction[];
  watch_out: DigestWatchOut[];
  chapter_map: DigestChapterMapEntry[];
  beyond_the_book: DigestBeyondBook[];
  verification: DigestVerificationSummary;
  coverage: DigestCoverageSummary;
  /** Absent on digests built before v1.0.2. */
  synthesisInput?: DigestSynthesisInputReport;
}

export type ReaderFlagStatus = 'open' | 'fixed' | 'dismissed';

export interface ReaderFlag {
  id: string;
  sentenceId: string;
  blockId: string;
  sectionIndex: number;
  sectionTitle: string;
  refLabel: string;
  paragraphInSection: number;
  quote: string;
  contextBefore: string;
  contextAfter: string;
  note: string;
  fixedText: string;
  status: ReaderFlagStatus;
  createdAt: number;
  updatedAt: number;
}

export interface ReaderNote {
  id: string;
  sentenceId: string;
  blockId: string;
  sectionIndex: number;
  sectionTitle: string;
  refLabel: string;
  paragraphInSection: number;
  quote: string;
  text: string;
  sketch?: string; // PNG data URL from InkPad
  source: 'me' | 'ai';
  createdAt: number;
  updatedAt: number;
}

export interface ReaderPosition {
  sentenceId: string;
  ordinal: number;
  totalSentences: number;
  updatedAt: number;
}

export type ReaderFontChoice = 'serif' | 'sans' | 'wide' | 'mono';
export type ReaderToneChoice = 'system' | 'paper' | 'sepia' | 'night';
export type ReaderLayoutChoice = 'scroll' | 'single' | 'spread';
export type ReaderRangeChoice = 'book' | 'chapter' | 'page';
export type ReaderEngineChoice = 'studio' | 'browser';

export interface ReaderPreferences {
  engine: ReaderEngineChoice;
  /** A Gemini studio voice name (e.g. 'Kore') or a ChatGPT voice as 'openai:<voice>'. */
  studioVoice: string;
  studioStyle: 'clear' | 'calm' | 'crisp' | 'lecture';
  browserVoiceId: string;
  rate: number; // 0.7..2.5
  tone: ReaderToneChoice;
  font: ReaderFontChoice;
  layout: ReaderLayoutChoice;
  fontSizePx: number; // 14..28
  lineSpacing: number; // 1.3..2.2
  skipCodeBlocks: boolean;
  announceHeadings: boolean;
  pauseOnFlag: boolean;
  pauseBetweenParagraphsMs: number;
  pronunciationEnabled: boolean;
  techAcronymsEnabled: boolean;
  pronunciationList: string;
}

/** What the parser kept from the source file (absent on documents imported before v1.0.1). */
export interface ExtractionManifest {
  unit: 'page' | 'section';
  totalUnits: number;
  extractedUnits: number;
  /** PDF pages with no usable text (image-only, blank, or emptied by cleaning). */
  unreadablePages: number[];
  builtAt: number;
}

export interface StudyDocument {
  id: string;
  extraction?: ExtractionManifest;
  title: string;
  shortCode: string; // e.g., "CSF 2.0", "SP 800-53"
  category: string; // e.g., "NIST Framework", "Protocol Spec", "Custom PDF"
  format: string; // "pdf", "docx", "oscal-json", "md", "txt", "html"
  version: string;
  publicationDate: string;
  sourceUrl?: string;
  sha256: string;
  createdAt: number;
  updatedAt: number;
  lens: StudyLens;
  distilledWith: 'ai' | 'local' | 'curated';
  charCount: number;
  sampledCharCount?: number;
  tldr?: TldrSummary;
  digest?: BookDigest;
  hook?: string;
  summary: string;
  visualTakeaways: string[];
  chapters?: ChapterBreakdown[];
  keyOutcomes?: LearningOutcome[];
  commands?: HandsOnCommand[];
  keyPoints: KeyPoint[];
  deepProcessing: DeepProcessingData;
  sections: DocumentSection[];
  qaHistory: DocumentQA[];
  readerFlags?: ReaderFlag[];
  readerNotes?: ReaderNote[];
  readerPosition?: ReaderPosition;
}

export type GraphNodeType =
  | 'framework'
  | 'domain'
  | 'control'
  | 'protocol'
  | 'principle'
  | 'threat';

export type GraphEdgeRelation =
  | 'part_of'
  | 'implements'
  | 'mitigates'
  | 'depends_on'
  | 'contrasts_with'
  | 'maps_to';

export interface GraphNode {
  id: string;
  label: string;
  type: GraphNodeType;
  documentId: string;
  sourceRef: string;
  summary: string;
  x?: number;
  y?: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: GraphEdgeRelation;
  note?: string;
}

export type RetrievalLevel = 'isolated' | 'integrated' | 'scenario';

export interface Flashcard {
  id: string;
  documentId: string;
  sourceRef: string;
  lens: StudyLens;
  level: RetrievalLevel;
  front: string;
  back: string;
  schemaLink: string;
  sourceExcerpt: string;
  // SM-2 spaced repetition fields
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueAt: number;
  lastReviewedAt?: number;
  createdAt: number;
}

export interface QuizQuestion {
  id: string;
  documentId: string;
  sourceRef: string;
  level: RetrievalLevel;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  schemaTakeaway: string;
}

export interface MistakeRecord {
  id: string;
  documentId: string;
  questionId: string;
  question: string;
  chosenAnswer: string;
  correctAnswer: string;
  schemaRepairNote: string;
  convertedToCard: boolean;
  createdAt: number;
}

export type LearningDimension =
  | 'processing'
  | 'self_regulation'
  | 'mindset'
  | 'retrieval'
  | 'self_management';

export interface SelfRegLog {
  id: string;
  cue: string;
  monitoringNote: string;
  adjustment: string;
  createdAt: number;
}

export interface DistractionChain {
  id: string;
  triggerChain: string;
  intervention: string;
  commitment: string;
  active: boolean;
  createdAt: number;
}

export interface ParkingLotItem {
  id: string;
  term: string;
  note?: string;
  resolved: boolean;
  createdAt: number;
}

export type AlertTriggerCondition =
  | 'due_cards_threshold'
  | 'lapsed_cards_threshold'
  | 'retention_below'
  | 'unrepaired_mistakes'
  | 'unattained_outcomes'
  | 'daily_study_time';

export type AlertChannel = 'in_app' | 'browser' | 'both';

export interface AlertTriggerRule {
  id: string;
  name: string;
  condition: AlertTriggerCondition;
  threshold: number;
  timeOfDay?: string; // "HH:MM" for daily_study_time
  channel: AlertChannel;
  enabled: boolean;
  lastFiredAt?: number;
  createdAt: number;
}

export interface AppNotification {
  id: string;
  ruleId?: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  actionLabel?: string;
  actionView?: 'dashboard' | 'documents' | 'graph' | 'recall' | 'quizzes';
  actionDocId?: string;
  read: boolean;
  createdAt: number;
}

export interface DailyGoalConfig {
  retrievalDrillsTarget: number;
  activeSessionsTarget: number;
  readingMinutesTarget: number;
}

export interface DailyStudyLog {
  dateKey: string; // Local YYYY-MM-DD
  retrievalDrills: number;
  activeSessions: number;
  readingMinutes: number;
  documentsTouched: string[];
  updatedAt: number;
}

export interface FeynmanRecord {
  id: string;
  topic: string;
  documentId?: string;
  durationSeconds: number;
  transcript: string;
  summary: string;
  keyConceptsCovered: string[];
  clarityGaps: string[];
  analogyHighlight?: string;
  nextReviewPrompt: string;
  createdAt: number;
}

export interface DiagnosticState {
  scores: Record<LearningDimension, number>; // 1..5
  primaryLimiter: LearningDimension;
  completedAt: number;
}

export interface AppDatabaseSnapshot {
  version: number;
  exportedAt: number;
  documents: StudyDocument[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
  mistakes: MistakeRecord[];
  selfRegLogs: SelfRegLog[];
  distractionChains: DistractionChain[];
  parkingLot?: ParkingLotItem[];
  alertRules?: AlertTriggerRule[];
  notifications?: AppNotification[];
  dailyGoal?: DailyGoalConfig;
  dailyStudyLogs?: DailyStudyLog[];
  feynmanLogs?: FeynmanRecord[];
  /** Saved CVE solutions, one per CVE (1.1.1). */
  cveSolutions?: import('./lib/cveSolution').CveSolution[];
  diagnostic: DiagnosticState | null;
}
