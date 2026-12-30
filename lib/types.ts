export type BookScope = 'subject' | 'unit' | 'lesson';

export type AnnotationTool = 'pan' | 'pen' | 'highlighter' | 'eraser' | 'text';

export type EraserMode = 'stroke' | 'partial' | 'region';

export interface EraserFilter {
  pen: boolean;
  highlighter: boolean;
  text: boolean;
}

export interface Point2D {
  x: number; // normalized 0..1 relative to page width
  y: number; // normalized 0..1 relative to page height
  p?: number; // optional stylus pressure 0..1
}

export type PenStyle = 'ballpoint' | 'fountain' | 'pencil' | 'dashed' | 'dotted' | 'laser';
export type SavedPenStyle = Exclude<PenStyle, 'laser'>;
export type PenShape = 'free' | 'line' | 'arrow' | 'doubleArrow' | 'rect' | 'ellipse';
export type SavedPenShape = Exclude<PenShape, 'free'>;

export type MarkupStyle =
  | 'highlight'
  | 'underline'
  | 'doubleUnderline'
  | 'squiggly'
  | 'strikethrough'
  | 'area';

export type HighlightTag = 'key' | 'exam' | 'question' | 'quote' | 'review';

export interface HighlightRect {
  x: number; // normalized 0..1 canonical unrotated page coords
  y: number;
  w: number;
  h: number;
}

export interface StrokeAnnotation {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number; // normalized relative to a 1000px base width (e.g., 2.5 for pen, 18 for highlighter)
  opacity: number;
  points: Point2D[];
  penStyle?: SavedPenStyle;
  shape?: SavedPenShape;
  markupStyle?: MarkupStyle;
  highlightTag?: HighlightTag;
  comment?: string;
  quote?: string;
  rects?: HighlightRect[];
  createdAt: number;
}

export type PaperStyle = 'blank' | 'lined' | 'dotted' | 'grid';
export type PaperColor = 'white' | 'cream' | 'sepia' | 'sage' | 'mist' | 'slate';
export type PaperSpacing = 'compact' | 'normal' | 'wide';
export type SheetOrientation = 'portrait' | 'landscape';
export type BookKind = 'pdf' | 'notebook';
export type CloudSyncBadgeStatus =
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'local-only'
  | 'error';
export type TextFontFamily = 'serif' | 'sans' | 'mono';
export type TextAlignMode = 'left' | 'center' | 'right';
export type TextBackgroundStyle = 'none' | 'paper' | 'tint' | 'callout';

export interface TextAnnotation {
  id: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height?: number; // optional normalized 0..1 height when resized
  text: string;
  color: string;
  fontSize: number; // px relative to 1000px base width
  background?: TextBackgroundStyle;
  cardColor?: string; // optional sticky card tint color
  fontFamily?: TextFontFamily;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  underline?: boolean;
  textAlign?: TextAlignMode;
  zIndex?: number;
  createdAt: number;
  updatedAt: number;
}

export interface StickySheetAnnotation {
  id: string;
  x: number; // normalized 0..1 pin anchor
  y: number; // normalized 0..1 pin anchor
  label: string;
  color: string; // pin accent hex
  paperStyle: PaperStyle;
  width: number; // expanded panel width px
  height: number; // expanded panel height px
  collapsed: boolean;
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  createdAt: number;
  updatedAt: number;
}

export interface MarginSheetData {
  enabled: boolean;
  width: number; // px
  paperStyle: PaperStyle;
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
}

export interface PageMarginsData {
  left?: MarginSheetData;
  right?: MarginSheetData;
}

export interface CalloutLink {
  id: string;
  x: number; // normalized 0..1 anchor on PDF page
  y: number; // normalized 0..1 anchor on PDF page
  side: 'left' | 'right';
  label: string;
  color: string;
  createdAt: number;
}

export interface ScratchpadSheet {
  id: string;
  title: string;
  paperStyle: PaperStyle;
  heightScale?: number; // 1x..4x sheet height multiplier for long multi-step solutions
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  createdAt: number;
  updatedAt: number;
}

export interface ScratchpadData {
  paperStyle: PaperStyle;
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  sheets?: ScratchpadSheet[];
  activeSheetId?: string;
  heightScale?: number;
  updatedAt: number;
}

export interface ExtraStudyPage {
  id: string;
  title: string;
  paperStyle: PaperStyle;
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  createdAt: number;
  updatedAt: number;
}

export interface PageAnnotationDoc {
  id: string; // `${bookId}__p${pageNumber}` locally, `p${pageNumber}` in Firestore subcollection
  bookId: string;
  pageNumber: number; // 1-indexed
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  pageNote: string;
  stickySheets?: StickySheetAnnotation[];
  margins?: PageMarginsData;
  callouts?: CalloutLink[];
  scratchpad?: ScratchpadData;
  extraPages?: ExtraStudyPage[];
  ownerId?: string;
  updatedAt: number;
}

export type SolvingSheetSourceKind = 'scratchpad' | 'extra-page' | 'unified' | 'notebook';

export interface SolvingSheetRecord {
  id: string; // unique sheet ID (safe for Firestore path segment)
  bookId: string;
  pageNumber: number; // 1-indexed book page this sheet belongs to (notebooks use p1)
  title: string;
  order: number; // 0-indexed display order within the book page or notebook
  paperStyle: PaperStyle;
  heightScale: number; // 1..4 height multiplier for long multi-step solutions
  paperColor?: PaperColor;
  lineSpacing?: PaperSpacing;
  orientation?: SheetOrientation;
  showMarginLine?: boolean;
  sourceKind: SolvingSheetSourceKind;
  strokes: StrokeAnnotation[];
  textNotes: TextAnnotation[];
  archived?: boolean; // soft-delete flag for safe one-tap recovery
  ownerId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SubjectRecord {
  id: string;
  title: string;
  color: string;
  description?: string;
  order: number;
  ownerId?: string;
  updatedAt: number;
}

export interface UnitRecord {
  id: string;
  subjectId: string;
  title: string;
  description?: string;
  order: number;
  ownerId?: string;
  updatedAt: number;
}

export interface LessonRecord {
  id: string;
  subjectId: string;
  unitId: string;
  title: string;
  summary?: string;
  order: number;
  ownerId?: string;
  updatedAt: number;
}

export type PageRotation = 0 | 90 | 180 | 270;

export interface NotebookMeta {
  defaultPaperStyle: PaperStyle;
  defaultPaperColor: PaperColor;
  defaultLineSpacing: PaperSpacing;
  defaultOrientation: SheetOrientation;
  defaultShowMarginLine?: boolean;
  coverColor?: string;
}

export interface BookMetaRecord {
  id: string;
  title: string;
  kind?: BookKind;
  notebookMeta?: NotebookMeta;
  fileName: string;
  fileSize: number;
  pageCount: number;
  scope: BookScope;
  subjectId: string;
  unitId?: string;
  lessonId?: string;
  lastPage: number;
  bookmarks: number[];
  pdfFingerprint?: string;
  isSample?: boolean;
  globalRotation?: PageRotation;
  pageRotations?: Record<number, PageRotation>;
  driveFileId?: string;
  driveSyncedAt?: number;
  ownerId?: string;
  updatedAt: number;
}

export interface StudyWorkspaceSnapshot {
  version: number;
  exportedAt: number;
  subjects: SubjectRecord[];
  units: UnitRecord[];
  lessons: LessonRecord[];
  books: BookMetaRecord[];
  pages: PageAnnotationDoc[];
  sheets?: SolvingSheetRecord[];
}

export interface StorageStats {
  usageBytes: number;
  quotaBytes: number;
  persisted: boolean;
  localPdfCount: number;
}

export interface TrashEntry {
  id: string;
  kind: 'book' | 'subject';
  title: string;
  deletedAt: number;
  ownerId?: string;
  subjects: SubjectRecord[];
  units: UnitRecord[];
  lessons: LessonRecord[];
  books: BookMetaRecord[];
  pages: PageAnnotationDoc[];
  sheets?: SolvingSheetRecord[];
}

export type SyncState = 'local' | 'syncing' | 'synced' | 'error';

export const SUBJECT_COLORS = [
  '#1B3A32', // Archival Forest
  '#6E2B2A', // Oxblood Burgundy
  '#1E2D45', // Midnight Navy
  '#8C6D3F', // Antique Brass
  '#4A443C', // Warm Umber
  '#3F3147', // Muted Plum
  '#525E49', // Sage Olive
] as const;

export const PEN_COLORS = [
  '#1B1917', // Espresso Ink
  '#1B3A32', // Forest Ink
  '#6E2B2A', // Oxblood Red
  '#1E3A5F', // Fountain Blue
  '#8C6D3F', // Brass Sepia
  '#4A2D54', // Royal Plum
  '#55524C', // Slate Graphite
  '#FAF8F4', // Chalk White
] as const;

export const PEN_SIZE_PRESETS = [
  { label: 'F', width: 2 },
  { label: 'M', width: 3.5 },
  { label: 'B', width: 6 },
  { label: 'XL', width: 10 },
] as const;

export const HIGHLIGHT_COLORS = [
  '#EED27C', // Archival Gold
  '#B8DEC2', // Botanical Sage
  '#B9D8EC', // Mist Blue
  '#F0B8B8', // Dusty Rose
  '#F0C79C', // Warm Apricot
  '#D8CCF0', // Lavender Mist
  '#BEE3DE', // Seafoam Teal
  '#E6DFCF', // Parchment Sand
] as const;

export const HIGHLIGHT_SIZE_PRESETS = [
  { label: 'S', width: 14 },
  { label: 'M', width: 22 },
  { label: 'L', width: 30 },
  { label: 'XL', width: 40 },
] as const;

export const HIGHLIGHT_TAG_META: ReadonlyArray<{
  id: HighlightTag;
  label: string;
  short: string;
}> = [
  { id: 'key', label: 'Key Idea', short: 'Key' },
  { id: 'exam', label: 'Exam', short: 'Exam' },
  { id: 'question', label: 'Question', short: 'Q?' },
  { id: 'quote', label: 'Quote', short: 'Quote' },
  { id: 'review', label: 'Review', short: 'Review' },
] as const;

export const ERASER_SIZE_PRESETS = [
  { label: 'S', size: 12 },
  { label: 'M', size: 22 },
  { label: 'L', size: 36 },
  { label: 'XL', size: 52 },
] as const;

export type SavedExportLayoutMode = 'interleaved' | 'separate' | 'notes-only' | 'appendix';

export interface SavedExportContentToggles {
  includeInkAndHighlights: boolean;
  includeTextCards: boolean;
  includeMargins: boolean;
  includeStickyPins: boolean;
  includeSolvingSheets: boolean;
  includePageNotes: boolean;
  includeHighlightDigest: boolean;
}

export interface SavedExportStats {
  totalOutputPages: number;
  companionOutputPages: number;
  annotatedSourcePages: number;
  solvingSheetsAdded: number;
  totalStrokes: number;
  totalNotes: number;
  totalHighlightsWithText: number;
  byteSize: number;
}

export interface SavedExportPreviousVersion {
  filename: string;
  companionFilename?: string;
  exportMode: SavedExportLayoutMode;
  scopeSummary: string;
  stats: SavedExportStats;
  blob: Blob;
  companionBlob?: Blob;
  savedAt: number;
}

export interface SavedExportRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  filename: string;
  exportMode: SavedExportLayoutMode;
  scopeSummary: string;
  toggles: SavedExportContentToggles;
  createdAt: number;
  updatedAt: number;
  versionNumber: number;
  stats: SavedExportStats;
  blob: Blob;
  companionBlob?: Blob;
  companionFilename?: string;
  previousVersion?: SavedExportPreviousVersion;
  driveFileId?: string;
  companionDriveFileId?: string;
  driveSyncedAt?: number;
  driveWebViewLink?: string;
}

