import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import JSZip from 'jszip';
import {
  BgMode,
  ImportLayerState,
  PackFileEntry,
  Rect,
  SheetEntry,
  SpriteItem,
  SpriteLayer,
  ToastMessage,
  ToolId,
  ToolOptions,
  WorkspaceView,
} from '../models/texture-pack';
import { parsePlist } from './plist-parser';
import {
  applyBlurRect,
  applyPixelateRect,
  autoRemoveCornerBackground,
  canvasesEqual,
  cloneCanvas,
  commitFrameToAtlas,
  extractFrameCanvas,
  makeThumbnailUrl,
  resizeCanvasHighQuality,
} from './image-ops';
import { createSamplePackZip } from './sample-pack';

interface LayerSnapshot {
  layers: SpriteLayer[];
  activeLayerId: string;
}

interface SpriteHistory {
  undo: LayerSnapshot[];
  redo: LayerSnapshot[];
}

function cloneLayers(list: SpriteLayer[]): SpriteLayer[] {
  return list.map((l) => ({ ...l, canvas: cloneCanvas(l.canvas) }));
}

function drawLayerOntoContext(ctx: CanvasRenderingContext2D, layer: SpriteLayer): void {
  if (!layer.visible) {
    return;
  }
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
  if (layer.kind === 'base') {
    ctx.drawImage(layer.canvas, 0, 0);
  } else {
    ctx.translate(layer.x, layer.y);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    const dw = layer.canvas.width * layer.scaleX;
    const dh = layer.canvas.height * layer.scaleY;
    ctx.drawImage(layer.canvas, -dw / 2, -dh / 2, dw, dh);
  }
  ctx.restore();
}

const MAX_HISTORY = 30;
const STANDALONE_ID = 'standalone';

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo decodificar la imagen.'));
    };
    img.src = url;
  });
}

function imageToCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0);
  }
  return c;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('No se pudo exportar la imagen PNG.'));
      }
    }, 'image/png');
  });
}

function splitPath(fullPath: string): { folder: string; fileName: string } {
  const idx = fullPath.lastIndexOf('/');
  if (idx === -1) {
    return { folder: '', fileName: fullPath };
  }
  return {
    folder: fullPath.slice(0, idx),
    fileName: fullPath.slice(idx + 1),
  };
}

function stripExt(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx === -1 ? fileName : fileName.slice(0, idx);
}

type QualityTier = 'uhd' | 'hd' | 'sd';

function parseQualityFromPath(fullPath: string): {
  folder: string;
  baseKey: string;
  quality: QualityTier;
} {
  const { folder, fileName } = splitPath(fullPath);
  const nameNoExt = stripExt(fileName);
  const lower = nameNoExt.toLowerCase();
  if (lower.endsWith('-uhd')) {
    return { folder: folder.toLowerCase(), baseKey: lower.slice(0, -4), quality: 'uhd' };
  }
  if (lower.endsWith('-hd')) {
    return { folder: folder.toLowerCase(), baseKey: lower.slice(0, -3), quality: 'hd' };
  }
  return { folder: folder.toLowerCase(), baseKey: lower, quality: 'sd' };
}

@Injectable({ providedIn: 'root' })
export class PackStore {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  private sourceZip: JSZip | null = null;
  private standaloneCanvases = new Map<string, HTMLCanvasElement>();
  private standaloneOriginals = new Map<string, HTMLCanvasElement>();
  private spriteCanvases = new Map<string, HTMLCanvasElement>();
  private spriteLayersMap = new Map<string, SpriteLayer[]>();
  private histories = new Map<string, SpriteHistory>();
  private rawFileBlobs = new Map<string, Blob>();
  private toastSeq = 0;
  private layerSeq = 0;

  // Pack state
  readonly packName = signal<string>('');
  readonly loading = signal<boolean>(false);
  readonly loadingLabel = signal<string>('');
  readonly exporting = signal<boolean>(false);
  readonly hasPack = signal<boolean>(false);

  readonly files = signal<PackFileEntry[]>([]);
  readonly sheets = signal<SheetEntry[]>([]);
  readonly sprites = signal<SpriteItem[]>([]);

  // Selection & navigation
  readonly activeView = signal<WorkspaceView>('editor');
  readonly activeSheetId = signal<string>('');
  readonly activeSpriteId = signal<string>('');
  readonly searchQuery = signal<string>('');
  readonly filterMode = signal<'all' | 'modified'>('all');

  // Tool state
  readonly activeTool = signal<ToolId>('brush');
  readonly primaryColor = signal<string>('#22C55E');
  readonly recentColors = signal<string[]>([
    '#22C55E',
    '#FFFFFF',
    '#0F172A',
    '#38BDF8',
    '#FACC15',
    '#F43F5E',
    '#A855F7',
    '#FB923C',
  ]);
  readonly bgMode = signal<BgMode>('dark');
  readonly showGrid = signal<boolean>(true);
  readonly compareOriginal = signal<boolean>(false);
  readonly zoom = signal<number>(4);

  readonly toolOptions = signal<ToolOptions>({
    brushSize: 6,
    brushOpacity: 100,
    brushHardness: 'pixel',
    tolerance: 22,
    contiguous: true,
    pixelBlockSize: 6,
    blurRadius: 3,
    blurStrength: 75,
    eraserMode: 'pixel',
    rectEraseMode: 'clear',
    fillMode: 'paint',
  });

  // Floating imported image layer
  readonly importLayer = signal<ImportLayerState | null>(null);

  // Selection rectangle in sprite coordinates
  readonly selectionRect = signal<Rect | null>(null);

  // Automatically sync edits from -uhd textures to matching -hd counterparts (for mobile compatibility)
  readonly syncUhdToHd = signal<boolean>(true);

  // Active layer inside the active sprite
  readonly activeLayerId = signal<string>('base');

  // Revision triggers for reactive canvas redraws
  readonly spriteRevision = signal<number>(0);
  readonly layersRevision = signal<number>(0);
  readonly historyRevision = signal<number>(0);
  readonly atlasRevision = signal<number>(0);

  // File preview modal (XML plist / text)
  readonly previewFileModal = signal<{ path: string; content: string } | null>(null);

  // Toast feedback
  readonly toasts = signal<ToastMessage[]>([]);

  // Computed helpers
  readonly activeSheet = computed<SheetEntry | null>(() => {
    const id = this.activeSheetId();
    const list = this.sheets();
    return list.find((s) => s.id === id) ?? list[0] ?? null;
  });

  readonly activeSprite = computed<SpriteItem | null>(() => {
    const id = this.activeSpriteId();
    return this.sprites().find((s) => s.id === id) ?? null;
  });

  /** Layers ordered top-to-bottom for UI display (imported images above original texture). */
  readonly activeSpriteLayers = computed<SpriteLayer[]>(() => {
    this.layersRevision();
    const id = this.activeSpriteId();
    if (!id) {
      return [];
    }
    const list = this.spriteLayersMap.get(id);
    if (!list) {
      return [];
    }
    return [...list].reverse();
  });

  readonly activeLayer = computed<SpriteLayer | null>(() => {
    const layers = this.activeSpriteLayers();
    if (layers.length === 0) {
      return null;
    }
    const targetId = this.activeLayerId();
    return layers.find((l) => l.id === targetId) ?? layers[layers.length - 1] ?? null;
  });

  readonly hasStandaloneImages = computed<boolean>(() =>
    this.sprites().some((s) => s.sheetId === STANDALONE_ID)
  );

  readonly standaloneCount = computed<number>(
    () => this.sprites().filter((s) => s.sheetId === STANDALONE_ID).length
  );

  readonly modifiedSpriteCount = computed<number>(
    () => this.sprites().filter((s) => s.modified).length
  );

  readonly modifiedFileCount = computed<number>(
    () => this.files().filter((f) => f.modified).length
  );

  readonly filteredSprites = computed<SpriteItem[]>(() => {
    const sheetId = this.activeSheetId();
    const q = this.searchQuery().trim().toLowerCase();
    const mode = this.filterMode();
    return this.sprites().filter((s) => {
      if (sheetId && s.sheetId !== sheetId) {
        return false;
      }
      if (mode === 'modified' && !s.modified) {
        return false;
      }
      if (q && !s.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  });

  readonly canUndo = computed<boolean>(() => {
    this.historyRevision();
    const id = this.activeSpriteId();
    const h = this.histories.get(id);
    return Boolean(h && h.undo.length > 0);
  });

  readonly canRedo = computed<boolean>(() => {
    this.historyRevision();
    const id = this.activeSpriteId();
    const h = this.histories.get(id);
    return Boolean(h && h.redo.length > 0);
  });

  readonly standaloneSheetId = STANDALONE_ID;

  /**
   * Returns companion -hd sheet or standalone image info when the active sprite belongs to a -uhd file.
   */
  readonly activeHdPairInfo = computed<{
    hdLabel: string;
    matchedFrame: boolean;
    kind: 'sheet' | 'standalone';
    hdWidth: number;
    hdHeight: number;
  } | null>(() => {
    const sp = this.activeSprite();
    if (!sp) {
      return null;
    }
    if (sp.frame) {
      const uhdSheet = this.sheets().find((s) => s.id === sp.sheetId);
      if (!uhdSheet) {
        return null;
      }
      const q = parseQualityFromPath(uhdSheet.pngPath);
      if (q.quality !== 'uhd') {
        return null;
      }
      const hdSheet = this.findCompanionHdSheet(uhdSheet);
      if (!hdSheet) {
        return null;
      }
      const hdFrame = this.findMatchingFrame(hdSheet, sp.frame.name);
      return {
        hdLabel: splitPath(hdSheet.pngPath).fileName,
        matchedFrame: Boolean(hdFrame),
        kind: 'sheet',
        hdWidth: hdFrame?.rect.w ?? 0,
        hdHeight: hdFrame?.rect.h ?? 0,
      };
    }

    const q = parseQualityFromPath(sp.filePath);
    if (q.quality !== 'uhd') {
      return null;
    }
    const hdPath = this.findCompanionHdStandalonePath(sp.filePath);
    if (!hdPath) {
      return null;
    }
    const hdCanvas = this.standaloneCanvases.get(hdPath);
    return {
      hdLabel: splitPath(hdPath).fileName,
      matchedFrame: Boolean(hdCanvas),
      kind: 'standalone',
      hdWidth: hdCanvas?.width ?? 0,
      hdHeight: hdCanvas?.height ?? 0,
    };
  });

  showToast(text: string, type: 'info' | 'success' | 'error' = 'info'): void {
    const id = ++this.toastSeq;
    this.toasts.update((list) => [...list.slice(-3), { id, text, type }]);
    if (this.isBrowser) {
      window.setTimeout(() => {
        this.toasts.update((list) => list.filter((t) => t.id !== id));
      }, 3400);
    }
  }

  dismissToast(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  async loadSamplePack(): Promise<void> {
    if (!this.isBrowser) {
      return;
    }
    this.loading.set(true);
    this.loadingLabel.set('Generando texture pack de ejemplo...');
    try {
      const sampleFile = await createSamplePackZip();
      await this.loadZipFile(sampleFile);
    } catch {
      this.loading.set(false);
      this.showToast('No se pudo generar el pack de ejemplo.', 'error');
    }
  }

  async loadUploadedFiles(fileList: FileList | File[]): Promise<void> {
    if (!this.isBrowser) {
      return;
    }
    const arr = Array.from(fileList);
    if (arr.length === 0) {
      return;
    }

    const zipFile = arr.find((f) => f.name.toLowerCase().endsWith('.zip'));
    if (zipFile) {
      await this.loadZipFile(zipFile);
      return;
    }

    // Support direct PNG + optional PLIST upload by packing into a virtual JSZip
    const relevant = arr.filter((f) => {
      const low = f.name.toLowerCase();
      return low.endsWith('.png') || low.endsWith('.plist') || low.endsWith('.json') || low.endsWith('.jpg') || low.endsWith('.webp');
    });
    if (relevant.length === 0) {
      this.showToast('Selecciona un archivo .zip o imágenes .png con su .plist.', 'error');
      return;
    }

    const virtualZip = new JSZip();
    for (const f of relevant) {
      virtualZip.file(f.name, await f.arrayBuffer());
    }
    const blob = await virtualZip.generateAsync({ type: 'blob' });
    const baseName = stripExt(relevant[0].name) || 'texturas';
    await this.loadZipFile(new File([blob], `${baseName}.zip`, { type: 'application/zip' }));
  }

  async loadZipFile(file: File): Promise<void> {
    if (!this.isBrowser) {
      return;
    }
    this.loading.set(true);
    this.loadingLabel.set(`Abriendo ${file.name}...`);

    try {
      const buffer = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buffer);

      // Clear previous state
      this.sourceZip = zip;
      this.standaloneCanvases.clear();
      this.standaloneOriginals.clear();
      this.spriteCanvases.clear();
      this.spriteLayersMap.clear();
      this.histories.clear();
      this.rawFileBlobs.clear();
      this.importLayer.set(null);
      this.selectionRect.set(null);
      this.compareOriginal.set(false);
      this.searchQuery.set('');
      this.filterMode.set('all');

      const entries = Object.values(zip.files).filter((entry) => !entry.dir && !entry.name.startsWith('__MACOSX/'));
      const pngPaths = new Map<string, string>(); // lowercase path -> real path
      const pngByName = new Map<string, string[]>(); // lowercase filename -> real paths
      const plistEntries = entries.filter((e) => e.name.toLowerCase().endsWith('.plist'));

      for (const e of entries) {
        if (e.name.toLowerCase().endsWith('.png')) {
          const { fileName } = splitPath(e.name);
          pngPaths.set(e.name.toLowerCase(), e.name);
          const list = pngByName.get(fileName.toLowerCase()) ?? [];
          list.push(e.name);
          pngByName.set(fileName.toLowerCase(), list);
        }
      }

      const sheets: SheetEntry[] = [];
      const sprites: SpriteItem[] = [];
      const pairedPngPaths = new Set<string>();
      const plistToSheetMap = new Map<string, string>();

      this.loadingLabel.set('Leyendo archivos .plist y gamesheets...');

      for (const plistEntry of plistEntries) {
        const xmlText = await plistEntry.async('string');
        const parsed = parsePlist(xmlText);
        if (!parsed || parsed.frames.length === 0) {
          continue;
        }

        const { folder, fileName } = splitPath(plistEntry.name);
        const baseName = stripExt(fileName);
        const candidates: string[] = [];

        if (parsed.textureFileName) {
          const cleanTex = parsed.textureFileName.replace(/^\.\//, '');
          candidates.push(folder ? `${folder}/${cleanTex}` : cleanTex);
        }
        candidates.push(folder ? `${folder}/${baseName}.png` : `${baseName}.png`);

        let matchedPng: string | undefined;
        for (const cand of candidates) {
          const hit = pngPaths.get(cand.toLowerCase());
          if (hit) {
            matchedPng = hit;
            break;
          }
        }
        if (!matchedPng) {
          const byBase = pngByName.get(`${baseName}.png`.toLowerCase());
          if (byBase && byBase.length > 0) {
            matchedPng = byBase[0];
          }
        }
        if (!matchedPng || pairedPngPaths.has(matchedPng)) {
          continue;
        }

        const pngFile = zip.file(matchedPng);
        if (!pngFile) {
          continue;
        }

        const pngBlob = await pngFile.async('blob');
        const img = await loadImageFromBlob(pngBlob);
        const workingCanvas = imageToCanvas(img);
        const originalCanvas = cloneCanvas(workingCanvas);

        const sheetId = `sheet:${matchedPng}`;
        pairedPngPaths.add(matchedPng);
        plistToSheetMap.set(plistEntry.name, matchedPng);

        const sheet: SheetEntry = {
          id: sheetId,
          name: stripExt(splitPath(matchedPng).fileName),
          pngPath: matchedPng,
          plistPath: plistEntry.name,
          width: workingCanvas.width,
          height: workingCanvas.height,
          plist: parsed,
          canvas: workingCanvas,
          originalCanvas,
          revision: 0,
        };
        sheets.push(sheet);

        for (const frame of parsed.frames) {
          // Guard against malformed frames outside image dimensions
          if (
            frame.atlasRect.x < 0 ||
            frame.atlasRect.y < 0 ||
            frame.atlasRect.x >= workingCanvas.width ||
            frame.atlasRect.y >= workingCanvas.height
          ) {
            continue;
          }
          const spriteId = `${sheetId}::${frame.name}`;
          const spriteCanvas = extractFrameCanvas(workingCanvas, frame);
          this.spriteCanvases.set(spriteId, spriteCanvas);
          sprites.push({
            id: spriteId,
            name: frame.name,
            sheetId,
            frame,
            filePath: matchedPng,
            width: frame.rect.w,
            height: frame.rect.h,
            modified: false,
            thumbnailUrl: makeThumbnailUrl(spriteCanvas, 56),
          });
        }
      }

      // Standalone PNG images
      this.loadingLabel.set('Procesando texturas independientes...');
      const fileEntries: PackFileEntry[] = [];

      for (const entry of entries) {
        const { folder, fileName } = splitPath(entry.name);
        const low = entry.name.toLowerCase();
        const blob = await entry.async('blob');
        this.rawFileBlobs.set(entry.name, blob);

        if (pairedPngPaths.has(entry.name)) {
          const sh = sheets.find((s) => s.pngPath === entry.name);
          fileEntries.push({
            path: entry.name,
            fileName,
            folder,
            kind: 'sheet-png',
            sizeBytes: blob.size,
            width: sh?.width,
            height: sh?.height,
            linkedSheetPath: sh?.plistPath,
            modified: false,
          });
        } else if (low.endsWith('.plist')) {
          fileEntries.push({
            path: entry.name,
            fileName,
            folder,
            kind: 'plist',
            sizeBytes: blob.size,
            linkedSheetPath: plistToSheetMap.get(entry.name),
            modified: false,
          });
        } else if (low.endsWith('.png') || low.endsWith('.jpg') || low.endsWith('.jpeg') || low.endsWith('.webp')) {
          try {
            const img = await loadImageFromBlob(blob);
            const canvas = imageToCanvas(img);
            const original = cloneCanvas(canvas);
            this.standaloneCanvases.set(entry.name, canvas);
            this.standaloneOriginals.set(entry.name, original);
            const spriteId = `${STANDALONE_ID}::${entry.name}`;
            this.spriteCanvases.set(spriteId, canvas);

            sprites.push({
              id: spriteId,
              name: fileName,
              sheetId: STANDALONE_ID,
              frame: null,
              filePath: entry.name,
              width: canvas.width,
              height: canvas.height,
              modified: false,
              thumbnailUrl: makeThumbnailUrl(canvas, 56),
            });

            fileEntries.push({
              path: entry.name,
              fileName,
              folder,
              kind: 'image',
              sizeBytes: blob.size,
              width: canvas.width,
              height: canvas.height,
              modified: false,
            });
          } catch {
            fileEntries.push({
              path: entry.name,
              fileName,
              folder,
              kind: 'other',
              sizeBytes: blob.size,
              modified: false,
            });
          }
        } else {
          fileEntries.push({
            path: entry.name,
            fileName,
            folder,
            kind: 'other',
            sizeBytes: blob.size,
            modified: false,
          });
        }
      }

      const tierRank = (q: QualityTier) => (q === 'uhd' ? 0 : q === 'hd' ? 1 : 2);
      sheets.sort((a, b) => {
        const qa = parseQualityFromPath(a.pngPath);
        const qb = parseQualityFromPath(b.pngPath);
        const baseCmp = qa.baseKey.localeCompare(qb.baseKey);
        if (baseCmp !== 0) return baseCmp;
        const rankCmp = tierRank(qa.quality) - tierRank(qb.quality);
        if (rankCmp !== 0) return rankCmp;
        return a.name.localeCompare(b.name);
      });
      fileEntries.sort((a, b) => a.path.localeCompare(b.path));

      this.packName.set(stripExt(file.name));
      this.sheets.set(sheets);
      this.sprites.set(sprites);
      this.files.set(fileEntries);
      this.hasPack.set(true);

      const firstSheetId = sheets[0]?.id ?? (sprites.some((s) => s.sheetId === STANDALONE_ID) ? STANDALONE_ID : '');
      this.activeSheetId.set(firstSheetId);
      const firstSprite = sprites.find((s) => s.sheetId === firstSheetId) ?? sprites[0] ?? null;
      this.activeSpriteId.set(firstSprite?.id ?? '');
      if (firstSprite) {
        this.ensureLayersForSprite(firstSprite.id);
      }
      this.activeLayerId.set('base');
      this.activeView.set('editor');
      this.spriteRevision.update((v) => v + 1);
      this.layersRevision.update((v) => v + 1);
      this.atlasRevision.update((v) => v + 1);
      this.historyRevision.update((v) => v + 1);

      let pairedHdCount = 0;
      for (const sh of sheets) {
        if (parseQualityFromPath(sh.pngPath).quality === 'uhd' && this.findCompanionHdSheet(sh)) {
          pairedHdCount++;
        }
      }
      const pairMsg =
        pairedHdCount > 0
          ? ` Sync UHD→HD activa (${pairedHdCount} par${pairedHdCount === 1 ? '' : 'es'}).`
          : '';
      this.showToast(
        `Pack cargado: ${sheets.length} gamesheet${sheets.length === 1 ? '' : 's'} y ${sprites.length} textura${sprites.length === 1 ? '' : 's'}.${pairMsg}`,
        'success'
      );
    } catch {
      this.showToast('No se pudo abrir el archivo ZIP. Verifica que sea válido.', 'error');
    } finally {
      this.loading.set(false);
      this.loadingLabel.set('');
    }
  }

  selectSheet(sheetId: string): void {
    this.activeSheetId.set(sheetId);
    const current = this.activeSprite();
    if (!current || current.sheetId !== sheetId) {
      const first = this.sprites().find((s) => s.sheetId === sheetId);
      if (first) {
        this.selectSprite(first.id);
      }
    }
  }

  selectSprite(spriteId: string): void {
    const item = this.sprites().find((s) => s.id === spriteId);
    if (!item) {
      return;
    }
    this.importLayer.set(null);
    this.selectionRect.set(null);
    this.activeSheetId.set(item.sheetId);
    this.activeSpriteId.set(spriteId);
    const layers = this.ensureLayersForSprite(spriteId);
    this.activeLayerId.set(layers[layers.length - 1]?.id ?? 'base');
    this.compareOriginal.set(false);
    this.spriteRevision.update((v) => v + 1);
    this.layersRevision.update((v) => v + 1);
    this.historyRevision.update((v) => v + 1);
  }

  openSpriteInEditor(spriteId: string): void {
    this.selectSprite(spriteId);
    this.activeView.set('editor');
  }

  getActiveSpriteCanvas(): HTMLCanvasElement | null {
    const id = this.activeSpriteId();
    return this.spriteCanvases.get(id) ?? null;
  }

  ensureLayersForSprite(spriteId: string): SpriteLayer[] {
    const existing = this.spriteLayersMap.get(spriteId);
    if (existing) {
      return existing;
    }
    const composite = this.spriteCanvases.get(spriteId);
    if (!composite) {
      return [];
    }
    const baseLayer: SpriteLayer = {
      id: 'base',
      name: 'Textura original',
      kind: 'base',
      canvas: cloneCanvas(composite),
      visible: true,
      opacity: 100,
      x: composite.width / 2,
      y: composite.height / 2,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    };
    const list = [baseLayer];
    this.spriteLayersMap.set(spriteId, list);
    return list;
  }

  getActiveLayerRef(): SpriteLayer | null {
    const id = this.activeSpriteId();
    if (!id) {
      return null;
    }
    const layers = this.ensureLayersForSprite(id);
    if (layers.length === 0) {
      return null;
    }
    const targetId = this.activeLayerId();
    return layers.find((l) => l.id === targetId) ?? layers[0] ?? null;
  }

  getCompositeCanvasWithoutLayer(excludeLayerId?: string): HTMLCanvasElement | null {
    const id = this.activeSpriteId();
    const composite = this.spriteCanvases.get(id);
    if (!composite) {
      return null;
    }
    if (!excludeLayerId) {
      return composite;
    }
    const layers = this.ensureLayersForSprite(id);
    const temp = document.createElement('canvas');
    temp.width = composite.width;
    temp.height = composite.height;
    const ctx = temp.getContext('2d');
    if (ctx) {
      for (const layer of layers) {
        if (layer.id === excludeLayerId) {
          continue;
        }
        drawLayerOntoContext(ctx, layer);
      }
    }
    return temp;
  }

  recompositeActiveSprite(refreshThumbnail = true): void {
    const id = this.activeSpriteId();
    const composite = this.spriteCanvases.get(id);
    if (!composite) {
      return;
    }
    const ctx = composite.getContext('2d');
    if (!ctx) {
      return;
    }
    const layers = this.ensureLayersForSprite(id);
    ctx.clearRect(0, 0, composite.width, composite.height);
    for (const layer of layers) {
      drawLayerOntoContext(ctx, layer);
    }
    this.layersRevision.update((v) => v + 1);
    this.commitActiveSpriteChanges(refreshThumbnail);
  }

  selectLayer(layerId: string): void {
    const id = this.activeSpriteId();
    const layers = this.ensureLayersForSprite(id);
    if (layers.some((l) => l.id === layerId)) {
      this.activeLayerId.set(layerId);
      this.layersRevision.update((v) => v + 1);
    }
  }

  toggleLayerVisibility(layerId: string): void {
    const id = this.activeSpriteId();
    const layers = this.ensureLayersForSprite(id);
    const target = layers.find((l) => l.id === layerId);
    if (!target) {
      return;
    }
    this.pushUndoSnapshot();
    const next = layers.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l));
    this.spriteLayersMap.set(id, next);
    this.recompositeActiveSprite(true);
  }

  setLayerOpacity(layerId: string, opacity: number): void {
    const id = this.activeSpriteId();
    const layers = this.ensureLayersForSprite(id);
    const clamped = Math.max(0, Math.min(100, Math.round(opacity)));
    const next = layers.map((l) => (l.id === layerId ? { ...l, opacity: clamped } : l));
    this.spriteLayersMap.set(id, next);
    this.recompositeActiveSprite(false);
  }

  deleteLayer(layerId: string): void {
    const id = this.activeSpriteId();
    const layers = this.ensureLayersForSprite(id);
    const target = layers.find((l) => l.id === layerId);
    if (!target || target.kind === 'base') {
      return;
    }
    this.pushUndoSnapshot();
    const next = layers.filter((l) => l.id !== layerId);
    this.spriteLayersMap.set(id, next);
    if (this.activeLayerId() === layerId) {
      this.activeLayerId.set(next[next.length - 1]?.id ?? 'base');
    }
    if (this.importLayer()?.editingLayerId === layerId) {
      this.importLayer.set(null);
    }
    this.recompositeActiveSprite(true);
    this.showToast(`Capa "${target.name}" eliminada.`, 'info');
  }

  editLayerTransform(layerId: string): void {
    const id = this.activeSpriteId();
    const layers = this.ensureLayersForSprite(id);
    const target = layers.find((l) => l.id === layerId);
    if (!target || target.kind !== 'image') {
      return;
    }
    this.importLayer.set({
      editingLayerId: target.id,
      canvas: cloneCanvas(target.canvas),
      fileName: target.name,
      x: target.x,
      y: target.y,
      scaleX: target.scaleX,
      scaleY: target.scaleY,
      rotation: target.rotation,
      opacity: target.opacity,
      replaceBelow: false,
      dimOriginal: false,
      mode: 'move',
      naturalWidth: target.canvas.width,
      naturalHeight: target.canvas.height,
      revision: 0,
    });
    this.activeLayerId.set(target.id);
    this.compareOriginal.set(false);
  }

  flattenSpriteLayers(): void {
    const id = this.activeSpriteId();
    const composite = this.spriteCanvases.get(id);
    const layers = this.ensureLayersForSprite(id);
    if (!composite || layers.length <= 1) {
      return;
    }
    this.pushUndoSnapshot();
    const flattened: SpriteLayer = {
      id: 'base',
      name: 'Textura original',
      kind: 'base',
      canvas: cloneCanvas(composite),
      visible: true,
      opacity: 100,
      x: composite.width / 2,
      y: composite.height / 2,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    };
    this.spriteLayersMap.set(id, [flattened]);
    this.activeLayerId.set('base');
    this.recompositeActiveSprite(true);
    this.showToast('Capas combinadas en la textura.', 'info');
  }

  getActiveOriginalCanvas(): HTMLCanvasElement | null {
    const sprite = this.activeSprite();
    if (!sprite) {
      return null;
    }
    if (sprite.frame) {
      const sheet = this.sheets().find((s) => s.id === sprite.sheetId);
      if (!sheet) {
        return null;
      }
      return extractFrameCanvas(sheet.originalCanvas, sprite.frame);
    }
    return this.standaloneOriginals.get(sprite.filePath) ?? null;
  }

  /**
   * Captures current sprite layer stack before a destructive edit so Undo works.
   */
  pushUndoSnapshot(): void {
    const id = this.activeSpriteId();
    const layers = this.ensureLayersForSprite(id);
    if (layers.length === 0) {
      return;
    }
    const snap: LayerSnapshot = {
      layers: cloneLayers(layers),
      activeLayerId: this.activeLayerId(),
    };
    let h = this.histories.get(id);
    if (!h) {
      h = { undo: [], redo: [] };
      this.histories.set(id, h);
    }
    h.undo.push(snap);
    if (h.undo.length > MAX_HISTORY) {
      h.undo.shift();
    }
    h.redo = [];
    this.historyRevision.update((v) => v + 1);
  }

  /**
   * Syncs the active working sprite canvas back into its parent gamesheet (only that frame rect!)
   * and updates live previews and thumbnails.
   */
  commitActiveSpriteChanges(refreshThumbnail = true): void {
    const sprite = this.activeSprite();
    if (!sprite) {
      return;
    }
    const canvas = this.spriteCanvases.get(sprite.id);
    if (!canvas) {
      return;
    }

    let isModified = false;
    let targetFilePath = sprite.filePath;

    if (sprite.frame) {
      const sheet = this.sheets().find((s) => s.id === sprite.sheetId);
      if (!sheet) {
        return;
      }
      commitFrameToAtlas(sheet.canvas, canvas, sprite.frame);
      sheet.revision++;
      targetFilePath = sheet.pngPath;
      const origFrame = extractFrameCanvas(sheet.originalCanvas, sprite.frame);
      isModified = !canvasesEqual(canvas, origFrame);
      this.atlasRevision.update((v) => v + 1);
    } else {
      const orig = this.standaloneOriginals.get(sprite.filePath);
      if (orig) {
        isModified = !canvasesEqual(canvas, orig);
      } else {
        isModified = true;
      }
    }

    const newThumb = refreshThumbnail ? makeThumbnailUrl(canvas, 56) : sprite.thumbnailUrl;

    this.sprites.update((list) =>
      list.map((item) =>
        item.id === sprite.id ? { ...item, modified: isModified, thumbnailUrl: newThumb } : item
      )
    );

    // Update parent file modified state
    const affectedFilePaths = new Set<string>([targetFilePath]);

    // Sync UHD edits cleanly to matching HD sheet/image for mobile compatibility
    if (this.syncUhdToHd()) {
      const syncedFilePath = this.syncUhdEditToHd(sprite, canvas, isModified, refreshThumbnail);
      if (syncedFilePath) {
        affectedFilePaths.add(syncedFilePath);
      }
    }

    const updatedSprites = this.sprites();
    this.files.update((list) =>
      list.map((f) => {
        if (!affectedFilePaths.has(f.path)) {
          return f;
        }
        const fileHasAnyModified = updatedSprites.some(
          (s) => s.filePath === f.path && s.modified
        );
        return { ...f, modified: fileHasAnyModified };
      })
    );

    this.spriteRevision.update((v) => v + 1);
  }

  private findCompanionHdSheet(uhdSheet: SheetEntry): SheetEntry | null {
    const info = parseQualityFromPath(uhdSheet.pngPath);
    if (info.quality !== 'uhd') {
      return null;
    }
    const candidates = this.sheets().filter((s) => {
      if (s.id === uhdSheet.id) return false;
      const q = parseQualityFromPath(s.pngPath);
      return q.quality === 'hd' && q.baseKey === info.baseKey;
    });
    if (candidates.length === 0) {
      return null;
    }
    return (
      candidates.find((c) => parseQualityFromPath(c.pngPath).folder === info.folder) ??
      candidates[0]
    );
  }

  private findCompanionHdStandalonePath(uhdPath: string): string | null {
    const info = parseQualityFromPath(uhdPath);
    if (info.quality !== 'uhd') {
      return null;
    }
    const paths = Array.from(this.standaloneCanvases.keys()).filter((p) => {
      if (p === uhdPath) return false;
      const q = parseQualityFromPath(p);
      return q.quality === 'hd' && q.baseKey === info.baseKey;
    });
    if (paths.length === 0) {
      return null;
    }
    return (
      paths.find((p) => parseQualityFromPath(p).folder === info.folder) ??
      paths[0]
    );
  }

  private findMatchingFrame(sheet: SheetEntry, frameName: string) {
    const exact = sheet.plist.frames.find((f) => f.name === frameName);
    if (exact) {
      return exact;
    }
    const lower = frameName.toLowerCase();
    return sheet.plist.frames.find((f) => f.name.toLowerCase() === lower) ?? null;
  }

  private syncUhdEditToHd(
    uhdSprite: SpriteItem,
    uhdCanvas: HTMLCanvasElement,
    isUhdModified: boolean,
    refreshThumbnail: boolean
  ): string | null {
    if (uhdSprite.frame) {
      const uhdSheet = this.sheets().find((s) => s.id === uhdSprite.sheetId);
      if (!uhdSheet) {
        return null;
      }
      const hdSheet = this.findCompanionHdSheet(uhdSheet);
      if (!hdSheet) {
        return null;
      }
      const hdFrame = this.findMatchingFrame(hdSheet, uhdSprite.frame.name);
      if (!hdFrame) {
        return null;
      }

      const hdSpriteId = `${hdSheet.id}::${hdFrame.name}`;
      const origHdFrame = extractFrameCanvas(hdSheet.originalCanvas, hdFrame);
      const nextHdCanvas = isUhdModified
        ? resizeCanvasHighQuality(uhdCanvas, hdFrame.rect.w, hdFrame.rect.h)
        : origHdFrame;

      commitFrameToAtlas(hdSheet.canvas, nextHdCanvas, hdFrame);
      hdSheet.revision++;

      const cachedHd = this.spriteCanvases.get(hdSpriteId);
      if (cachedHd && cachedHd.width === nextHdCanvas.width && cachedHd.height === nextHdCanvas.height) {
        const cctx = cachedHd.getContext('2d');
        if (cctx) {
          cctx.clearRect(0, 0, cachedHd.width, cachedHd.height);
          cctx.drawImage(nextHdCanvas, 0, 0);
        }
      } else {
        this.spriteCanvases.set(hdSpriteId, nextHdCanvas);
      }
      this.spriteLayersMap.delete(hdSpriteId);

      const hdModified = isUhdModified && !canvasesEqual(nextHdCanvas, origHdFrame);
      const hdThumb = refreshThumbnail ? makeThumbnailUrl(nextHdCanvas, 56) : undefined;

      this.sprites.update((list) =>
        list.map((item) =>
          item.id === hdSpriteId
            ? {
                ...item,
                modified: hdModified,
                thumbnailUrl: hdThumb ?? item.thumbnailUrl,
              }
            : item
        )
      );
      this.atlasRevision.update((v) => v + 1);
      return hdSheet.pngPath;
    }

    // Standalone -uhd -> -hd image sync
    const hdPath = this.findCompanionHdStandalonePath(uhdSprite.filePath);
    if (!hdPath) {
      return null;
    }
    const hdCanvas = this.standaloneCanvases.get(hdPath);
    const hdOrig = this.standaloneOriginals.get(hdPath);
    if (!hdCanvas || !hdOrig) {
      return null;
    }

    const nextHdCanvas = isUhdModified
      ? resizeCanvasHighQuality(uhdCanvas, hdCanvas.width, hdCanvas.height)
      : hdOrig;

    const hctx = hdCanvas.getContext('2d');
    if (hctx) {
      hctx.clearRect(0, 0, hdCanvas.width, hdCanvas.height);
      hctx.drawImage(nextHdCanvas, 0, 0);
    }

    const hdSpriteId = `${STANDALONE_ID}::${hdPath}`;
    this.spriteLayersMap.delete(hdSpriteId);
    const hdModified = isUhdModified && !canvasesEqual(hdCanvas, hdOrig);
    const hdThumb = refreshThumbnail ? makeThumbnailUrl(hdCanvas, 56) : undefined;

    this.sprites.update((list) =>
      list.map((item) =>
        item.id === hdSpriteId
          ? {
              ...item,
              modified: hdModified,
              thumbnailUrl: hdThumb ?? item.thumbnailUrl,
            }
          : item
      )
    );
    return hdPath;
  }

  undo(): void {
    const id = this.activeSpriteId();
    const h = this.histories.get(id);
    if (!h || h.undo.length === 0) {
      return;
    }
    const currentLayers = this.ensureLayersForSprite(id);
    h.redo.push({
      layers: cloneLayers(currentLayers),
      activeLayerId: this.activeLayerId(),
    });
    const prev = h.undo.pop()!;
    this.spriteLayersMap.set(id, cloneLayers(prev.layers));
    this.activeLayerId.set(prev.activeLayerId);
    this.importLayer.set(null);
    this.historyRevision.update((v) => v + 1);
    this.recompositeActiveSprite(true);
  }

  redo(): void {
    const id = this.activeSpriteId();
    const h = this.histories.get(id);
    if (!h || h.redo.length === 0) {
      return;
    }
    const currentLayers = this.ensureLayersForSprite(id);
    h.undo.push({
      layers: cloneLayers(currentLayers),
      activeLayerId: this.activeLayerId(),
    });
    const next = h.redo.pop()!;
    this.spriteLayersMap.set(id, cloneLayers(next.layers));
    this.activeLayerId.set(next.activeLayerId);
    this.importLayer.set(null);
    this.historyRevision.update((v) => v + 1);
    this.recompositeActiveSprite(true);
  }

  setPrimaryColor(hex: string): void {
    const clean = hex.toUpperCase();
    this.primaryColor.set(clean);
    this.recentColors.update((list) => {
      const filtered = list.filter((c) => c.toUpperCase() !== clean);
      return [clean, ...filtered].slice(0, 12);
    });
  }

  async copyColorToClipboard(hex?: string): Promise<boolean> {
    if (!this.isBrowser) {
      return false;
    }
    const target = (hex ?? this.primaryColor()).toUpperCase();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(target);
        return true;
      }
    } catch {
      // Fallback below when clipboard API is blocked in sandboxed frames
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = target;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  updateToolOption<K extends keyof ToolOptions>(key: K, value: ToolOptions[K]): void {
    this.toolOptions.update((prev) => ({ ...prev, [key]: value }));
  }

  resetActiveSprite(): void {
    const sprite = this.activeSprite();
    const orig = this.getActiveOriginalCanvas();
    const id = this.activeSpriteId();
    if (!sprite || !orig || !id) {
      return;
    }
    this.pushUndoSnapshot();
    const baseLayer: SpriteLayer = {
      id: 'base',
      name: 'Textura original',
      kind: 'base',
      canvas: cloneCanvas(orig),
      visible: true,
      opacity: 100,
      x: orig.width / 2,
      y: orig.height / 2,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    };
    this.spriteLayersMap.set(id, [baseLayer]);
    this.activeLayerId.set('base');
    this.selectionRect.set(null);
    this.importLayer.set(null);
    this.recompositeActiveSprite(true);
    this.showToast(`Restaurado ${sprite.name}`, 'info');
  }

  quickAutoRemoveBg(): void {
    if (this.importLayer()) {
      this.autoRemoveImportLayerBg();
      return;
    }
    const targetLayer = this.getActiveLayerRef();
    if (!targetLayer) {
      return;
    }
    const ctx = targetLayer.canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    this.pushUndoSnapshot();
    autoRemoveCornerBackground(ctx, this.toolOptions().tolerance);
    this.recompositeActiveSprite(true);
    this.showToast(
      targetLayer.kind === 'image'
        ? `Fondo eliminado de "${targetLayer.name}".`
        : 'Fondo eliminado desde las esquinas.',
      'success'
    );
  }

  quickPixelate(): void {
    const floating = this.importLayer();
    if (floating) {
      const lctx = floating.canvas.getContext('2d');
      if (!lctx) {
        return;
      }
      applyPixelateRect(
        lctx,
        { x: 0, y: 0, w: floating.canvas.width, h: floating.canvas.height },
        this.toolOptions().pixelBlockSize
      );
      this.bumpImportLayerRevision();
      this.showToast('Pixeleado aplicado a la imagen importada.', 'success');
      return;
    }
    const targetLayer = this.getActiveLayerRef();
    if (!targetLayer) {
      return;
    }
    const ctx = targetLayer.canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    this.pushUndoSnapshot();
    const target =
      targetLayer.kind === 'base'
        ? this.selectionRect() ?? { x: 0, y: 0, w: targetLayer.canvas.width, h: targetLayer.canvas.height }
        : { x: 0, y: 0, w: targetLayer.canvas.width, h: targetLayer.canvas.height };
    applyPixelateRect(ctx, target, this.toolOptions().pixelBlockSize);
    this.recompositeActiveSprite(true);
    this.showToast('Pixeleado aplicado.', 'success');
  }

  quickBlur(): void {
    const floating = this.importLayer();
    if (floating) {
      const lctx = floating.canvas.getContext('2d');
      if (!lctx) {
        return;
      }
      applyBlurRect(
        lctx,
        { x: 0, y: 0, w: floating.canvas.width, h: floating.canvas.height },
        this.toolOptions().blurRadius,
        2
      );
      this.bumpImportLayerRevision();
      this.showToast('Difuminado aplicado a la imagen importada.', 'success');
      return;
    }
    const targetLayer = this.getActiveLayerRef();
    if (!targetLayer) {
      return;
    }
    const ctx = targetLayer.canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    this.pushUndoSnapshot();
    const target =
      targetLayer.kind === 'base'
        ? this.selectionRect() ?? { x: 0, y: 0, w: targetLayer.canvas.width, h: targetLayer.canvas.height }
        : { x: 0, y: 0, w: targetLayer.canvas.width, h: targetLayer.canvas.height };
    applyBlurRect(ctx, target, this.toolOptions().blurRadius, 2);
    this.recompositeActiveSprite(true);
    this.showToast('Difuminado aplicado.', 'success');
  }

  clearSelectionOrAll(): void {
    const floating = this.importLayer();
    if (floating) {
      const lctx = floating.canvas.getContext('2d');
      if (!lctx) {
        return;
      }
      lctx.clearRect(0, 0, floating.canvas.width, floating.canvas.height);
      this.bumpImportLayerRevision();
      this.showToast('Imagen importada limpiada.', 'info');
      return;
    }
    const targetLayer = this.getActiveLayerRef();
    if (!targetLayer) {
      return;
    }
    const ctx = targetLayer.canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    this.pushUndoSnapshot();
    const sel = this.selectionRect();
    if (sel && targetLayer.kind === 'base') {
      ctx.clearRect(sel.x, sel.y, sel.w, sel.h);
      this.selectionRect.set(null);
      this.showToast('Área seleccionada borrada.', 'info');
    } else {
      ctx.clearRect(0, 0, targetLayer.canvas.width, targetLayer.canvas.height);
      this.showToast(
        targetLayer.kind === 'image' ? `Capa "${targetLayer.name}" limpiada.` : 'Textura original limpiada.',
        'info'
      );
    }
    this.recompositeActiveSprite(true);
  }

  async importImageFile(file: File): Promise<void> {
    const canvas = this.getActiveSpriteCanvas();
    if (!canvas) {
      return;
    }
    try {
      const img = await loadImageFromBlob(file);
      const layerCanvas = imageToCanvas(img);
      const fitScale = Math.min(canvas.width / layerCanvas.width, canvas.height / layerCanvas.height);
      this.importLayer.set({
        canvas: layerCanvas,
        fileName: file.name,
        x: canvas.width / 2,
        y: canvas.height / 2,
        scaleX: fitScale,
        scaleY: fitScale,
        rotation: 0,
        opacity: 100,
        replaceBelow: false,
        dimOriginal: true,
        mode: 'move',
        naturalWidth: layerCanvas.width,
        naturalHeight: layerCanvas.height,
        revision: 0,
      });
      this.compareOriginal.set(false);
      this.showToast('Imagen añadida encima. Puedes moverla, quitar su fondo o borrar partes antes de aplicar.', 'info');
    } catch {
      this.showToast('No se pudo cargar la imagen seleccionada.', 'error');
    }
  }

  updateImportLayer(patch: Partial<ImportLayerState>): void {
    this.importLayer.update((curr) => (curr ? { ...curr, ...patch } : null));
  }

  bumpImportLayerRevision(): void {
    this.importLayer.update((curr) => (curr ? { ...curr, revision: curr.revision + 1 } : null));
  }

  autoRemoveImportLayerBg(): void {
    const layer = this.importLayer();
    if (!layer) {
      return;
    }
    const ctx = layer.canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    autoRemoveCornerBackground(ctx, this.toolOptions().tolerance);
    this.bumpImportLayerRevision();
    this.showToast('Fondo eliminado de la imagen importada.', 'success');
  }

  fitImportLayer(mode: 'contain' | 'cover' | 'stretch'): void {
    const layer = this.importLayer();
    const canvas = this.getActiveSpriteCanvas();
    if (!layer || !canvas) {
      return;
    }
    if (mode === 'stretch') {
      this.updateImportLayer({
        x: canvas.width / 2,
        y: canvas.height / 2,
        scaleX: canvas.width / Math.max(1, layer.naturalWidth),
        scaleY: canvas.height / Math.max(1, layer.naturalHeight),
        rotation: 0,
      });
      return;
    }
    const scale =
      mode === 'contain'
        ? Math.min(canvas.width / layer.naturalWidth, canvas.height / layer.naturalHeight)
        : Math.max(canvas.width / layer.naturalWidth, canvas.height / layer.naturalHeight);
    this.updateImportLayer({
      x: canvas.width / 2,
      y: canvas.height / 2,
      scaleX: scale,
      scaleY: scale,
      rotation: 0,
    });
  }

  applyImportLayer(): void {
    const layer = this.importLayer();
    const id = this.activeSpriteId();
    if (!layer || !id) {
      return;
    }
    const layers = this.ensureLayersForSprite(id);
    if (layers.length === 0) {
      return;
    }

    this.pushUndoSnapshot();

    let nextLayers = layers.map((l) => {
      if (layer.replaceBelow && l.kind === 'base') {
        return { ...l, visible: false };
      }
      return l;
    });

    if (layer.editingLayerId && nextLayers.some((l) => l.id === layer.editingLayerId)) {
      nextLayers = nextLayers.map((l) =>
        l.id === layer.editingLayerId
          ? {
              ...l,
              canvas: cloneCanvas(layer.canvas),
              x: layer.x,
              y: layer.y,
              scaleX: layer.scaleX,
              scaleY: layer.scaleY,
              rotation: layer.rotation,
              opacity: layer.opacity,
              visible: true,
            }
          : l
      );
      this.activeLayerId.set(layer.editingLayerId);
    } else {
      const newLayerId = `layer-${++this.layerSeq}`;
      const newLayer: SpriteLayer = {
        id: newLayerId,
        name: layer.fileName,
        kind: 'image',
        canvas: cloneCanvas(layer.canvas),
        visible: true,
        opacity: layer.opacity,
        x: layer.x,
        y: layer.y,
        scaleX: layer.scaleX,
        scaleY: layer.scaleY,
        rotation: layer.rotation,
      };
      nextLayers = [...nextLayers, newLayer];
      this.activeLayerId.set(newLayerId);
    }

    this.spriteLayersMap.set(id, nextLayers);
    this.importLayer.set(null);
    this.recompositeActiveSprite(true);
    this.showToast('Imagen guardada en su propia capa (sin alterar la textura original).', 'success');
  }

  cancelImportLayer(): void {
    this.importLayer.set(null);
  }

  async downloadActiveSpritePng(): Promise<void> {
    const sprite = this.activeSprite();
    const canvas = this.getActiveSpriteCanvas();
    if (!sprite || !canvas) {
      return;
    }
    const blob = await canvasToBlob(canvas);
    const fileName = sprite.name.toLowerCase().endsWith('.png') ? sprite.name : `${sprite.name}.png`;
    this.triggerDownload(blob, fileName);
  }

  async downloadPackFile(path: string): Promise<void> {
    const sheet = this.sheets().find((s) => s.pngPath === path);
    if (sheet) {
      const blob = await canvasToBlob(sheet.canvas);
      this.triggerDownload(blob, splitPath(path).fileName);
      return;
    }
    const standalone = this.standaloneCanvases.get(path);
    if (standalone) {
      const blob = await canvasToBlob(standalone);
      this.triggerDownload(blob, splitPath(path).fileName);
      return;
    }
    const raw = this.rawFileBlobs.get(path);
    if (raw) {
      this.triggerDownload(raw, splitPath(path).fileName);
    }
  }

  async openTextFilePreview(path: string): Promise<void> {
    if (!this.sourceZip) {
      return;
    }
    const entry = this.sourceZip.file(path);
    if (!entry) {
      return;
    }
    const text = await entry.async('string');
    this.previewFileModal.set({ path, content: text });
  }

  closeTextFilePreview(): void {
    this.previewFileModal.set(null);
  }

  async exportZip(customName?: string): Promise<void> {
    if (!this.sourceZip) {
      return;
    }
    this.exporting.set(true);
    try {
      const outZip = new JSZip();

      // Copy every original file untouched (preserves all .plist, .fnt, pack.json, folders, audio, etc.)
      const allEntries = Object.values(this.sourceZip.files).filter((e) => !e.dir);
      for (const entry of allEntries) {
        const modifiedSheet = this.sheets().find((s) => s.pngPath === entry.name);
        if (modifiedSheet) {
          const blob = await canvasToBlob(modifiedSheet.canvas);
          outZip.file(entry.name, blob);
          continue;
        }
        const standaloneFile = this.files().find((f) => f.path === entry.name && f.modified);
        if (standaloneFile) {
          const canvas = this.standaloneCanvases.get(entry.name);
          if (canvas) {
            const blob = await canvasToBlob(canvas);
            outZip.file(entry.name, blob);
            continue;
          }
        }
        const origData = await entry.async('uint8array');
        outZip.file(entry.name, origData);
      }

      const zipBlob = await outZip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const base = (customName?.trim() || `${this.packName()}-editado`).replace(/\.zip$/i, '');
      this.triggerDownload(zipBlob, `${base}.zip`);
      this.showToast(`Exportado ${base}.zip con todos los .plist intactos.`, 'success');
    } catch {
      this.showToast('Error al generar el archivo ZIP.', 'error');
    } finally {
      this.exporting.set(false);
    }
  }

  private triggerDownload(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
