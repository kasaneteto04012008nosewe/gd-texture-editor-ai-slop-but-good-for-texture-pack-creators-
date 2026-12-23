import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PackStore } from '../services/pack-store';
import { PlistFrame, SheetEntry } from '../models/texture-pack';

@Component({
  selector: 'app-atlas-viewer',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#0E1014]',
    '(window:pointerup)': 'onPointerUp()',
  },
  template: `
    @if (activeSheet(); as sheet) {
      <div class="h-11 px-4 flex items-center justify-between gap-4 border-b border-white/[0.08] bg-[#15181F] shrink-0">
        <div class="flex items-center gap-3 min-w-0">
          <span class="text-xs font-semibold text-slate-100 whitespace-nowrap truncate">{{ sheet.pngPath }}</span>
          <span class="text-white/20">·</span>
          <span class="text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">{{ sheet.width }}×{{ sheet.height }} px</span>
          <span class="text-white/20">·</span>
          <span class="text-xs text-slate-400 whitespace-nowrap">{{ sheet.plist.frames.length }} sprites</span>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <label class="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              class="accent-emerald-500"
              [checked]="showBoxes()"
              (change)="toggleBoxes($event)"
            />
            <span>Mostrar marcos .plist</span>
          </label>
          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            (click)="fitAtlas()"
          >
            <mat-icon class="!text-[15px] !w-4 !h-4">fit_screen</mat-icon>
            <span>Ajustar</span>
          </button>
          <button
            type="button"
            class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            (click)="store.downloadPackFile(sheet.pngPath)"
          >
            <mat-icon class="!text-[15px] !w-4 !h-4">download</mat-icon>
            <span>Descargar PNG</span>
          </button>
        </div>
      </div>

      <div
        #viewport
        class="relative flex-1 min-h-0 overflow-hidden select-none touch-none"
        [class.cursor-pointer]="hoveredFrame() !== null && !isPanning()"
        [class.cursor-grab]="hoveredFrame() === null && !isPanning()"
        [class.cursor-grabbing]="isPanning()"
        (wheel)="onWheel($event)"
        (pointerdown)="onPointerDown($event)"
        (pointermove)="onPointerMove($event)"
        (pointerleave)="hoveredFrame.set(null)"
      >
        <div
          class="absolute top-0 left-0 origin-top-left"
          [style.transform]="transform()"
        >
          <div class="relative checker-dark ring-1 ring-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
            <canvas #atlasCanvas class="block"></canvas>
            <canvas #overlayCanvas class="absolute inset-0 pointer-events-none"></canvas>
          </div>
        </div>

        @if (hoveredFrame(); as hf) {
          <div
            class="absolute top-3 left-3 px-3 py-2 rounded-md bg-[#15181F]/95 border border-white/15 shadow-md text-xs pointer-events-none"
          >
            <div class="font-mono font-medium text-slate-100">{{ hf.name }}</div>
            <div class="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
              x:{{ hf.rect.x }} y:{{ hf.rect.y }} · {{ hf.rect.w }}×{{ hf.rect.h }} px
              @if (hf.rotated) {
                <span> · Rotado 90°</span>
              }
            </div>
            <div class="text-[11px] text-emerald-400 mt-1">Clic para editar este sprite</div>
          </div>
        }

        <div class="absolute bottom-3 right-3 flex items-center gap-1 p-1 rounded-md bg-[#15181F]/90 border border-white/10">
          <button
            type="button"
            class="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 cursor-pointer"
            (click)="zoomBy(0.8)"
          >
            <mat-icon class="!text-[16px] !w-4 !h-4">remove</mat-icon>
          </button>
          <span class="px-2 text-[11px] font-mono tabular-nums text-slate-200">{{ zoomPercent() }}%</span>
          <button
            type="button"
            class="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 cursor-pointer"
            (click)="zoomBy(1.25)"
          >
            <mat-icon class="!text-[16px] !w-4 !h-4">add</mat-icon>
          </button>
        </div>
      </div>
    } @else {
      <div class="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-400">
        <mat-icon class="!text-[40px] !w-10 !h-10 text-slate-600 mb-3">grid_view</mat-icon>
        <p class="text-sm font-medium text-slate-200">No hay un gamesheet seleccionado</p>
        <p class="text-xs mt-1 max-w-sm">Selecciona un gamesheet en el panel izquierdo para ver su mapa completo de sprites.</p>
      </div>
    }
  `,
})
export class AtlasViewer {
  readonly store = inject(PackStore);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly viewportRef = viewChild<ElementRef<HTMLDivElement>>('viewport');
  private readonly atlasCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('atlasCanvas');
  private readonly overlayCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('overlayCanvas');

  readonly zoom = signal<number>(1);
  readonly panX = signal<number>(40);
  readonly panY = signal<number>(40);
  readonly showBoxes = signal<boolean>(true);
  readonly hoveredFrame = signal<PlistFrame | null>(null);
  readonly isPanning = signal<boolean>(false);

  private panOrigin: { x: number; y: number; px: number; py: number; moved: boolean } | null = null;
  private lastSheetId = '';

  readonly activeSheet = computed<SheetEntry | null>(() => {
    const id = this.store.activeSheetId();
    const sheets = this.store.sheets();
    return sheets.find((s) => s.id === id) ?? sheets[0] ?? null;
  });

  readonly zoomPercent = computed<number>(() => Math.round(this.zoom() * 100));
  readonly transform = computed<string>(
    () => `translate3d(${Math.round(this.panX())}px, ${Math.round(this.panY())}px, 0) scale(${this.zoom()})`
  );

  constructor() {
    effect(() => {
      const sheet = this.activeSheet();
      this.store.atlasRevision();
      this.showBoxes();
      this.hoveredFrame();
      this.store.activeSpriteId();
      if (this.isBrowser && sheet) {
        this.renderAtlas(sheet);
        if (sheet.id !== this.lastSheetId) {
          this.lastSheetId = sheet.id;
          queueMicrotask(() => this.fitAtlas());
        }
      }
    });
  }

  fitAtlas(): void {
    const vp = this.viewportRef()?.nativeElement;
    const sheet = this.activeSheet();
    if (!vp || !sheet) return;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    if (vw <= 0 || vh <= 0) return;
    const pad = 48;
    const z = Math.max(0.15, Math.min(4, Math.min((vw - pad) / sheet.width, (vh - pad) / sheet.height)));
    this.zoom.set(z);
    this.panX.set((vw - sheet.width * z) / 2);
    this.panY.set((vh - sheet.height * z) / 2);
  }

  zoomBy(factor: number): void {
    const vp = this.viewportRef()?.nativeElement;
    if (!vp) return;
    const cx = vp.clientWidth / 2;
    const cy = vp.clientHeight / 2;
    const oldZ = this.zoom();
    const newZ = Math.max(0.15, Math.min(8, oldZ * factor));
    const ax = (cx - this.panX()) / oldZ;
    const ay = (cy - this.panY()) / oldZ;
    this.zoom.set(newZ);
    this.panX.set(cx - ax * newZ);
    this.panY.set(cy - ay * newZ);
  }

  toggleBoxes(ev: Event): void {
    this.showBoxes.set((ev.target as HTMLInputElement).checked);
  }

  private renderAtlas(sheet: SheetEntry): void {
    const ac = this.atlasCanvasRef()?.nativeElement;
    const oc = this.overlayCanvasRef()?.nativeElement;
    if (!ac || !oc) return;

    if (ac.width !== sheet.width || ac.height !== sheet.height) {
      ac.width = sheet.width;
      ac.height = sheet.height;
      oc.width = sheet.width;
      oc.height = sheet.height;
    }

    const actx = ac.getContext('2d');
    const octx = oc.getContext('2d');
    if (!actx || !octx) return;

    actx.clearRect(0, 0, ac.width, ac.height);
    actx.drawImage(sheet.canvas, 0, 0);

    octx.clearRect(0, 0, oc.width, oc.height);
    if (!this.showBoxes()) return;

    const hovered = this.hoveredFrame();
    const activeId = this.store.activeSpriteId();
    const modifiedNames = new Set(
      this.store.sprites().filter((s) => s.sheetId === sheet.id && s.modified).map((s) => s.name)
    );

    for (const f of sheet.plist.frames) {
      const r = f.atlasRect;
      const isHovered = hovered?.name === f.name;
      const isSelected = activeId === `${sheet.id}::${f.name}`;
      const isMod = modifiedNames.has(f.name);

      if (isHovered) {
        octx.fillStyle = 'rgba(34, 197, 94, 0.22)';
        octx.fillRect(r.x, r.y, r.w, r.h);
        octx.strokeStyle = '#4ade80';
        octx.lineWidth = 2;
      } else if (isMod) {
        octx.fillStyle = 'rgba(250, 204, 21, 0.14)';
        octx.fillRect(r.x, r.y, r.w, r.h);
        octx.strokeStyle = '#facc15';
        octx.lineWidth = 1.5;
      } else if (isSelected) {
        octx.strokeStyle = '#38bdf8';
        octx.lineWidth = 1.5;
      } else {
        octx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
        octx.lineWidth = 1;
      }
      octx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.w - 1), Math.max(0, r.h - 1));
    }
  }

  private hitTest(ev: PointerEvent): PlistFrame | null {
    const vp = this.viewportRef()?.nativeElement;
    const sheet = this.activeSheet();
    if (!vp || !sheet) return null;
    const rect = vp.getBoundingClientRect();
    const z = this.zoom();
    const ax = (ev.clientX - rect.left - this.panX()) / z;
    const ay = (ev.clientY - rect.top - this.panY()) / z;

    for (let i = sheet.plist.frames.length - 1; i >= 0; i--) {
      const f = sheet.plist.frames[i];
      const r = f.atlasRect;
      if (ax >= r.x && ax <= r.x + r.w && ay >= r.y && ay <= r.y + r.h) {
        return f;
      }
    }
    return null;
  }

  onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const vp = this.viewportRef()?.nativeElement;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const factor = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
    const oldZ = this.zoom();
    const newZ = Math.max(0.15, Math.min(8, oldZ * factor));
    const cx = ev.clientX - rect.left;
    const cy = ev.clientY - rect.top;
    const ax = (cx - this.panX()) / oldZ;
    const ay = (cy - this.panY()) / oldZ;
    this.zoom.set(newZ);
    this.panX.set(cx - ax * newZ);
    this.panY.set(cy - ay * newZ);
  }

  onPointerDown(ev: PointerEvent): void {
    if (ev.button !== 0 && ev.button !== 1) return;
    this.panOrigin = { x: ev.clientX, y: ev.clientY, px: this.panX(), py: this.panY(), moved: false };
    this.isPanning.set(true);
  }

  onPointerMove(ev: PointerEvent): void {
    if (this.panOrigin) {
      const dx = ev.clientX - this.panOrigin.x;
      const dy = ev.clientY - this.panOrigin.y;
      if (Math.hypot(dx, dy) > 4) {
        this.panOrigin.moved = true;
      }
      this.panX.set(this.panOrigin.px + dx);
      this.panY.set(this.panOrigin.py + dy);
      return;
    }
    this.hoveredFrame.set(this.hitTest(ev));
  }

  onPointerUp(): void {
    if (this.panOrigin && !this.panOrigin.moved) {
      const hf = this.hoveredFrame();
      const sheet = this.activeSheet();
      if (hf && sheet) {
        this.store.openSpriteInEditor(`${sheet.id}::${hf.name}`);
      }
    }
    this.panOrigin = null;
    this.isPanning.set(false);
  }
}
