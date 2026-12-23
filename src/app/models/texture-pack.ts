export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlistFrame {
  name: string;
  /** Logical sprite rect in the atlas XML (unrotated dimensions w, h). */
  rect: Rect;
  /** Actual pixel footprint on the atlas PNG (swapped w/h if rotated). */
  atlasRect: Rect;
  rotated: boolean;
  offsetX: number;
  offsetY: number;
  sourceWidth: number;
  sourceHeight: number;
}

export interface PlistData {
  format: number;
  textureFileName: string;
  sizeWidth: number;
  sizeHeight: number;
  frames: PlistFrame[];
}

export type PackFileKind = 'sheet-png' | 'plist' | 'image' | 'other';

export interface PackFileEntry {
  path: string;
  fileName: string;
  folder: string;
  kind: PackFileKind;
  sizeBytes: number;
  width?: number;
  height?: number;
  linkedSheetPath?: string;
  modified: boolean;
}

export interface SheetEntry {
  id: string;
  name: string;
  pngPath: string;
  plistPath: string;
  width: number;
  height: number;
  plist: PlistData;
  /** Current working canvas of the full atlas PNG. */
  canvas: HTMLCanvasElement;
  /** Original untouched image canvas for revert & before/after comparisons. */
  originalCanvas: HTMLCanvasElement;
  /** Revision counter bumped whenever any sprite in this sheet changes. */
  revision: number;
}

export interface SpriteItem {
  id: string;
  name: string;
  /** Either a spritesheet id or 'standalone'. */
  sheetId: string;
  /** Present for atlas sprites; null for standalone PNG files. */
  frame: PlistFrame | null;
  /** Original file path in ZIP (for standalone PNGs or parent sheet). */
  filePath: string;
  width: number;
  height: number;
  /** True when the sprite differs from the loaded original. */
  modified: boolean;
  /** Small preview data URL for sidebar thumbnails. */
  thumbnailUrl: string;
}

export type WorkspaceView = 'editor' | 'atlas' | 'files';

export type ToolId =
  | 'brush'
  | 'eraser'
  | 'rect-erase'
  | 'remove-bg'
  | 'fill'
  | 'eyedropper'
  | 'pixelate'
  | 'blur'
  | 'pan';

export type BgMode = 'dark' | 'light' | 'magenta' | 'black' | 'green';

export type ImportLayerMode = 'move' | 'erase-bg' | 'erase-brush';

export interface SpriteLayer {
  id: string;
  name: string;
  kind: 'base' | 'image';
  canvas: HTMLCanvasElement;
  visible: boolean;
  opacity: number;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

export interface ImportLayerState {
  editingLayerId?: string;
  canvas: HTMLCanvasElement;
  fileName: string;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  replaceBelow: boolean;
  dimOriginal: boolean;
  mode: ImportLayerMode;
  naturalWidth: number;
  naturalHeight: number;
  revision: number;
}

export interface ToolOptions {
  brushSize: number;
  brushOpacity: number;
  brushHardness: 'pixel' | 'soft';
  tolerance: number;
  contiguous: boolean;
  pixelBlockSize: number;
  blurRadius: number;
  blurStrength: number;
  eraserMode: 'pixel' | 'soft';
  rectEraseMode: 'clear' | 'fill-color';
  fillMode: 'paint' | 'erase';
}

export interface ToastMessage {
  id: number;
  text: string;
  type: 'info' | 'success' | 'error';
}
