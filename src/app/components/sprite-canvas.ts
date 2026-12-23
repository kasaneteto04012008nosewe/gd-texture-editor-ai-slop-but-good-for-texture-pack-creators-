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
import {
  applyBlurBrush,
  applyFloodFill,
  applyPixelateBrush,
  drawBrushLine,
  hexToRgba,
  rgbaToHex,
  stampBrush,
} from '../services/image-ops';
import { Rect, SpriteLayer } from '../models/texture-pack';

@Component({
  selector: 'app-sprite-canvas',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#0E1014]',
    '(window:keydown)': 'onKeyDown($event)',
    '(window:keyup)': 'onKeyUp($event)',
    '(window:pointerup)': 'onGlobalPointerUp()',
  },
  template: `
    <div
      #viewport
      class="relative flex-1 min-h-0 overflow-hidden select-none touch-none"
      [class.cursor-grab]="isHandActive() && !isPanning()"
      [class.cursor-grabbing]="isPanning()"
      [class.cursor-crosshair]="!isHandActive() && (!store.importLayer() || store.importLayer()?.mode !== 'move')"
      [class.cursor-move]="store.importLayer()?.mode === 'move' && !isHandActive()"
      (wheel)="onWheel($event)"
      (pointerdown)="onPointerDown($event)"
      (pointermove)="onPointerMove($event)"
      (pointerleave)="cursorPos.set(null)"
      (dragover)="onDragOver($event)"
      (drop)="onDropImage($event)"
    >
      <div
        class="absolute top-0 left-0 origin-top-left"
        [style.transform]="stageTransform()"
      >
        <div
          class="relative shadow-[0_18px_48px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
          [class.checker-dark]="store.bgMode() === 'dark'"
          [class.checker-light]="store.bgMode() === 'light'"
          [style.backgroundColor]="solidBgColor()"
          [style.width.px]="spriteWidth()"
          [style.height.px]="spriteHeight()"
        >
          <canvas
            #displayCanvas
            class="block w-full h-full"
            [class.pixelated]="store.zoom() >= 2"
          ></canvas>

          @if (store.showGrid() && store.zoom() >= 5 && spriteWidth() <= 256 && spriteHeight() <= 256) {
            <div
              class="absolute inset-0 pointer-events-none"
              [style.backgroundImage]="gridBackground()"
              [style.backgroundSize]="'1px 1px'"
            ></div>
          }

          @if (activeRectOverlay(); as r) {
            <div
              class="absolute pointer-events-none border border-emerald-400 bg-emerald-500/15"
              [style.left.px]="r.x"
              [style.top.px]="r.y"
              [style.width.px]="r.w"
              [style.height.px]="r.h"
            ></div>
          }

          @if (cursorPos(); as cp) {
            @if ((showBrushRing() && !store.importLayer()) || store.importLayer()?.mode === 'erase-brush') {
              @if (!isHandActive()) {
                <div
                  class="absolute pointer-events-none rounded-full border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.75)] -translate-x-1/2 -translate-y-1/2"
                  [style.left.px]="cp.x"
                  [style.top.px]="cp.y"
                  [style.width.px]="cursorDiameter()"
                  [style.height.px]="cursorDiameter()"
                ></div>
              }
            }
          }
        </div>
      </div>

      <!-- Crisp screen-space bounding box & corner handles around the imported layer -->
      @if (store.importLayer(); as layer) {
        @if (!store.compareOriginal()) {
          <div
            class="absolute pointer-events-none border-2 border-dashed border-emerald-400 shadow-[0_0_0_1px_rgba(0,0,0,0.7)]"
            [style.left.px]="layerOverlayRect().left"
            [style.top.px]="layerOverlayRect().top"
            [style.width.px]="layerOverlayRect().width"
            [style.height.px]="layerOverlayRect().height"
            [style.transform]="'rotate(' + layer.rotation + 'deg)'"
          >
            <span class="absolute -top-6 left-0 px-1.5 py-0.5 text-[10px] font-medium leading-none rounded bg-emerald-500 text-slate-950 whitespace-nowrap shadow-sm">
              Esquinas: escalar · Lados: estirar
            </span>
            @for (h of resizeHandles; track h.id) {
              <button
                type="button"
                class="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center bg-transparent border-0 p-0 group"
                [class.w-6]="h.kind === 'corner' || h.sy === 0"
                [class.h-6]="h.kind === 'corner' || h.sx === 0"
                [class.w-10]="h.kind === 'side' && h.sx === 0"
                [class.h-10]="h.kind === 'side' && h.sy === 0"
                [style.left]="h.left"
                [style.top]="h.top"
                [style.cursor]="h.cursor"
                [title]="h.title"
                (pointerdown)="startLayerResize($event, h.sx, h.sy, false)"
              >
                @if (h.kind === 'corner') {
                  <span class="w-3 h-3 rounded-[2px] bg-white border-2 border-emerald-500 shadow-sm transition-transform group-hover:scale-125"></span>
                } @else if (h.sy === 0) {
                  <span class="w-1.5 h-5 rounded-full bg-white border border-emerald-500 shadow-sm transition-transform group-hover:scale-110"></span>
                } @else {
                  <span class="w-5 h-1.5 rounded-full bg-white border border-emerald-500 shadow-sm transition-transform group-hover:scale-110"></span>
                }
              </button>
            }
          </div>
        }
      }

      <!-- Subtle outline when a persisted image layer (already applied) is active -->
      @if (!store.importLayer() && !store.compareOriginal() && activePersistedImageLayer(); as imgLayer) {
        @if (imgLayer.visible) {
          <div
            class="absolute pointer-events-none border border-dashed border-sky-400/80 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
            [style.left.px]="persistedLayerOverlayRect().left"
            [style.top.px]="persistedLayerOverlayRect().top"
            [style.width.px]="persistedLayerOverlayRect().width"
            [style.height.px]="persistedLayerOverlayRect().height"
            [style.transform]="'rotate(' + imgLayer.rotation + 'deg)'"
          >
            <div class="absolute -top-6 left-0 flex items-center gap-1 whitespace-nowrap">
              <span class="px-1.5 py-0.5 text-[10px] font-medium leading-none rounded bg-sky-500/90 text-slate-950 max-w-[140px] truncate shadow-sm">
                Capa: {{ imgLayer.name }}
              </span>
              <button
                type="button"
                class="pointer-events-auto px-1.5 py-0.5 text-[10px] font-medium leading-none rounded bg-[#15181F]/95 border border-sky-400/60 text-sky-200 hover:bg-sky-500/20 shadow-sm cursor-pointer"
                title="Mover, escalar, estirar, rotar o quitar fondo de esta capa"
                (pointerdown)="$event.stopPropagation()"
                (click)="store.editLayerTransform(imgLayer.id)"
              >
                Mover
              </button>
            </div>
            @for (h of resizeHandles; track h.id) {
              <button
                type="button"
                class="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center bg-transparent border-0 p-0 group"
                [class.w-6]="h.kind === 'corner' || h.sy === 0"
                [class.h-6]="h.kind === 'corner' || h.sx === 0"
                [class.w-10]="h.kind === 'side' && h.sx === 0"
                [class.h-10]="h.kind === 'side' && h.sy === 0"
                [style.left]="h.left"
                [style.top]="h.top"
                [style.cursor]="h.cursor"
                [title]="h.title"
                (pointerdown)="startLayerResize($event, h.sx, h.sy, true)"
              >
                @if (h.kind === 'corner') {
                  <span class="w-2.5 h-2.5 rounded-[2px] bg-white border-2 border-sky-400 shadow-sm transition-transform group-hover:scale-125"></span>
                } @else if (h.sy === 0) {
                  <span class="w-1.5 h-4 rounded-full bg-white border border-sky-400 shadow-sm transition-transform group-hover:scale-110"></span>
                } @else {
                  <span class="w-4 h-1.5 rounded-full bg-white border border-sky-400 shadow-sm transition-transform group-hover:scale-110"></span>
                }
              </button>
            }
          </div>
        }
      }

      @if (store.activeSprite(); as sp) {
        <div class="absolute bottom-3 left-3 flex items-center gap-2.5 px-2.5 py-1.5 rounded-md bg-[#15181F]/90 border border-white/10 text-[11px] text-slate-300 font-mono tabular-nums backdrop-blur-sm">
          <span class="pointer-events-none">{{ sp.width }}×{{ sp.height }} px</span>
          <span class="text-white/20 pointer-events-none">·</span>
          <span class="pointer-events-none">{{ zoomPercent() }}%</span>
          @if (cursorPos(); as cp) {
            <span class="text-white/20 pointer-events-none">·</span>
            <span class="pointer-events-none">X {{ floor(cp.x) }} Y {{ floor(cp.y) }}</span>
          }
          @if (!store.importLayer() && activePersistedImageLayer(); as imgLayer) {
            <span class="text-white/20 pointer-events-none">·</span>
            <button
              type="button"
              class="flex items-center gap-1 text-sky-300 hover:text-sky-200 font-sans font-medium whitespace-nowrap cursor-pointer"
              title="Mover, escalar, rotar o quitar fondo de esta capa sin afectar la original"
              (pointerdown)="$event.stopPropagation()"
              (click)="store.editLayerTransform(imgLayer.id)"
            >
              <mat-icon class="!text-[13px] !w-3.5 !h-3.5">open_with</mat-icon>
              <span>Mover capa</span>
            </button>
          }
          @if (store.compareOriginal()) {
            <span class="text-white/20 pointer-events-none">·</span>
            <span class="text-amber-300 font-sans font-medium pointer-events-none">Viendo original</span>
          }
        </div>
      }

      <div class="absolute bottom-3 right-3 flex items-center gap-1 p-1 rounded-md bg-[#15181F]/90 border border-white/10 backdrop-blur-sm">
        <button
          type="button"
          class="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 transition-colors cursor-pointer"
          title="Alejar"
          (click)="zoomBy(0.8)"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4">remove</mat-icon>
        </button>
        <button
          type="button"
          class="px-2 h-7 text-[11px] font-mono tabular-nums rounded hover:bg-white/10 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Ajustar a pantalla"
          (click)="fitToViewport()"
        >
          Ajustar
        </button>
        <button
          type="button"
          class="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 transition-colors cursor-pointer"
          title="Acercar"
          (click)="zoomBy(1.25)"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4">add</mat-icon>
        </button>
      </div>

      @if (store.importLayer(); as layer) {
        <div
          class="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex flex-col gap-2 px-3.5 py-2.5 rounded-lg bg-[#15181F]/95 border border-white/15 shadow-lg backdrop-blur-md max-w-[96%]"
          (pointerdown)="$event.stopPropagation()"
        >
          <!-- Row 1: file name, interactive edit mode, quick remove-bg, apply/cancel -->
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="flex items-center gap-1.5 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0">
              <mat-icon class="!text-[16px] !w-4 !h-4 text-emerald-400">layers</mat-icon>
              <span class="max-w-[140px] truncate">{{ layer.fileName }}</span>
            </div>

            <div class="flex items-center gap-0.5 p-0.5 rounded bg-[#0E1014] border border-white/[0.08]">
              <button
                type="button"
                class="px-2 py-1 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
                [class.bg-[#1C2029]]="layer.mode === 'move'"
                [class.text-slate-100]="layer.mode === 'move'"
                [class.text-slate-400]="layer.mode !== 'move'"
                (click)="store.updateImportLayer({ mode: 'move' })"
              >
                Mover
              </button>
              <button
                type="button"
                class="px-2 py-1 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
                [class.bg-emerald-500/20]="layer.mode === 'erase-bg'"
                [class.text-emerald-300]="layer.mode === 'erase-bg'"
                [class.text-slate-400]="layer.mode !== 'erase-bg'"
                (click)="store.updateImportLayer({ mode: 'erase-bg' })"
              >
                Quitar fondo (clic)
              </button>
              <button
                type="button"
                class="px-2 py-1 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
                [class.bg-[#1C2029]]="layer.mode === 'erase-brush'"
                [class.text-slate-100]="layer.mode === 'erase-brush'"
                [class.text-slate-400]="layer.mode !== 'erase-brush'"
                (click)="store.updateImportLayer({ mode: 'erase-brush' })"
              >
                Borrador
              </button>
            </div>

            <button
              type="button"
              class="px-2 py-1 text-[11px] font-medium rounded border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              (click)="store.autoRemoveImportLayerBg()"
              title="Quitar el fondo sólido desde las esquinas de la imagen importada"
            >
              Auto esquinas
            </button>

            <div class="flex items-center gap-1.5 ml-auto shrink-0">
              <button
                type="button"
                class="px-2.5 py-1 text-xs rounded border border-white/12 hover:bg-white/10 text-slate-300 transition-colors whitespace-nowrap cursor-pointer"
                (click)="store.cancelImportLayer()"
              >
                Cancelar
              </button>
              <button
                type="button"
                class="flex items-center gap-1 px-3 py-1 text-xs font-medium rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
                (click)="store.applyImportLayer()"
              >
                <mat-icon class="!text-[15px] !w-4 !h-4">check</mat-icon>
                <span>Aplicar</span>
              </button>
            </div>
          </div>

          <!-- Row 2: transform & mode-specific sliders -->
          <div class="flex flex-wrap items-center gap-3 pt-1.5 border-t border-white/[0.06]">
            @if (layer.mode === 'erase-bg') {
              <label class="flex items-center gap-1.5 text-[11px] text-emerald-300 whitespace-nowrap shrink-0">
                <span>Tolerancia</span>
                <input
                  type="range"
                  min="0"
                  max="85"
                  class="studio-range w-20"
                  [value]="store.toolOptions().tolerance"
                  (input)="onLayerTolerance($event)"
                />
                <span class="font-mono tabular-nums w-7 text-right">{{ store.toolOptions().tolerance }}%</span>
              </label>
            }
            @if (layer.mode === 'erase-brush') {
              <label class="flex items-center gap-1.5 text-[11px] text-slate-200 whitespace-nowrap shrink-0">
                <span>Borrador</span>
                <input
                  type="range"
                  min="1"
                  max="64"
                  class="studio-range w-20"
                  [value]="store.toolOptions().brushSize"
                  (input)="onLayerBrushSize($event)"
                />
                <span class="font-mono tabular-nums w-7 text-right">{{ store.toolOptions().brushSize }}px</span>
              </label>
            }

            <div class="flex items-center gap-1 text-[11px] text-slate-300 whitespace-nowrap shrink-0">
              <button
                type="button"
                class="w-5 h-5 flex items-center justify-center rounded border transition-colors cursor-pointer"
                [class.border-emerald-500/45]="lockAspect()"
                [class.text-emerald-300]="lockAspect()"
                [class.bg-emerald-500/10]="lockAspect()"
                [class.border-white/12]="!lockAspect()"
                [class.text-slate-400]="!lockAspect()"
                [title]="lockAspect() ? 'Proporción bloqueada (clic para estirar ancho/alto por separado)' : 'Modo estiramiento libre (clic para bloquear proporción)'"
                (click)="lockAspect.set(!lockAspect())"
              >
                <mat-icon class="!text-[13px] !w-3.5 !h-3.5">{{ lockAspect() ? 'link' : 'link_off' }}</mat-icon>
              </button>
              @if (lockAspect()) {
                <span>Escala</span>
                <button
                  type="button"
                  class="w-5 h-5 flex items-center justify-center rounded border border-white/12 hover:bg-white/10 text-slate-200 cursor-pointer"
                  title="Reducir tamaño"
                  (click)="nudgeLayerScale(0.9)"
                >
                  <mat-icon class="!text-[13px] !w-3.5 !h-3.5">remove</mat-icon>
                </button>
                <input
                  type="range"
                  min="1"
                  [max]="layerScaleSliderMax()"
                  step="1"
                  class="studio-range w-24"
                  [value]="layerScalePercent()"
                  (input)="onLayerScale($event)"
                />
                <button
                  type="button"
                  class="w-5 h-5 flex items-center justify-center rounded border border-white/12 hover:bg-white/10 text-slate-200 cursor-pointer"
                  title="Aumentar tamaño"
                  (click)="nudgeLayerScale(1.1)"
                >
                  <mat-icon class="!text-[13px] !w-3.5 !h-3.5">add</mat-icon>
                </button>
                <div class="flex items-center bg-[#0E1014] border border-white/12 rounded px-1">
                  <input
                    type="number"
                    min="1"
                    max="2000"
                    class="w-11 bg-transparent text-[11px] font-mono tabular-nums text-right text-slate-100 outline-none"
                    [value]="layerScalePercent()"
                    (change)="onLayerScale($event)"
                  />
                  <span class="text-[10px] text-slate-500 pl-0.5">%</span>
                </div>
              } @else {
                <span class="text-slate-400">Ancho</span>
                <div class="flex items-center bg-[#0E1014] border border-white/12 rounded px-1">
                  <input
                    type="number"
                    min="1"
                    max="2000"
                    class="w-11 bg-transparent text-[11px] font-mono tabular-nums text-right text-slate-100 outline-none"
                    [value]="layerScaleXPercent()"
                    (change)="onLayerAxisScale('x', $event)"
                  />
                  <span class="text-[10px] text-slate-500 pl-0.5">%</span>
                </div>
                <span class="text-slate-400 ml-1">Alto</span>
                <div class="flex items-center bg-[#0E1014] border border-white/12 rounded px-1">
                  <input
                    type="number"
                    min="1"
                    max="2000"
                    class="w-11 bg-transparent text-[11px] font-mono tabular-nums text-right text-slate-100 outline-none"
                    [value]="layerScaleYPercent()"
                    (change)="onLayerAxisScale('y', $event)"
                  />
                  <span class="text-[10px] text-slate-500 pl-0.5">%</span>
                </div>
              }
            </div>

            <label class="flex items-center gap-1.5 text-[11px] text-slate-300 whitespace-nowrap shrink-0">
              <span>Giro</span>
              <input
                type="range"
                min="-180"
                max="180"
                class="studio-range w-16"
                [value]="layer.rotation"
                (input)="onLayerRotate($event)"
              />
              <span class="font-mono tabular-nums w-8 text-right">{{ layer.rotation }}°</span>
            </label>

            <label class="flex items-center gap-1.5 text-[11px] text-slate-300 whitespace-nowrap shrink-0">
              <span>Opac.</span>
              <input
                type="range"
                min="10"
                max="100"
                class="studio-range w-16"
                [value]="layer.opacity"
                (input)="onLayerOpacity($event)"
              />
            </label>

            <button
              type="button"
              class="px-2 py-0.5 text-[11px] rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              (click)="store.fitImportLayer('contain')"
              title="Encajar dentro del sprite sin deformar"
            >
              Encajar
            </button>

            <button
              type="button"
              class="px-2 py-0.5 text-[11px] rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              (click)="store.fitImportLayer('cover')"
              title="Cubrir todo el sprite sin deformar"
            >
              Cubrir
            </button>

            <button
              type="button"
              class="px-2 py-0.5 text-[11px] rounded border border-emerald-500/35 hover:bg-emerald-500/15 text-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              (click)="onStretchToSprite()"
              title="Estirar la imagen para llenar exactamente todo el ancho y alto del sprite"
            >
              Estirar
            </button>

            <label class="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                class="accent-emerald-500"
                [checked]="layer.dimOriginal"
                (change)="onLayerDimToggle($event)"
              />
              <span>Atenuar original</span>
            </label>

            <label class="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                class="accent-emerald-500"
                [checked]="layer.replaceBelow"
                (change)="onLayerReplaceToggle($event)"
              />
              <span>Reemplazar fondo</span>
            </label>
          </div>
        </div>
      }
    </div>
  `,
})
export class SpriteCanvas {
  readonly store = inject(PackStore);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly viewportRef = viewChild<ElementRef<HTMLDivElement>>('viewport');
  private readonly displayCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('displayCanvas');

  readonly panX = signal<number>(60);
  readonly panY = signal<number>(60);
  readonly cursorPos = signal<{ x: number; y: number } | null>(null);
  readonly isPanning = signal<boolean>(false);
  readonly spaceHeld = signal<boolean>(false);

  readonly lockAspect = signal<boolean>(true);

  readonly resizeHandles: {
    id: string;
    kind: 'corner' | 'side';
    sx: number;
    sy: number;
    left: string;
    top: string;
    cursor: string;
    title: string;
  }[] = [
    { id: 'nw', kind: 'corner', sx: -1, sy: -1, left: '0%', top: '0%', cursor: 'nwse-resize', title: 'Escalar (mantén Shift para estirar libre)' },
    { id: 'ne', kind: 'corner', sx: 1, sy: -1, left: '100%', top: '0%', cursor: 'nesw-resize', title: 'Escalar (mantén Shift para estirar libre)' },
    { id: 'sw', kind: 'corner', sx: -1, sy: 1, left: '0%', top: '100%', cursor: 'nesw-resize', title: 'Escalar (mantén Shift para estirar libre)' },
    { id: 'se', kind: 'corner', sx: 1, sy: 1, left: '100%', top: '100%', cursor: 'nwse-resize', title: 'Escalar (mantén Shift para estirar libre)' },
    { id: 'n', kind: 'side', sx: 0, sy: -1, left: '50%', top: '0%', cursor: 'ns-resize', title: 'Estirar alto' },
    { id: 's', kind: 'side', sx: 0, sy: 1, left: '50%', top: '100%', cursor: 'ns-resize', title: 'Estirar alto' },
    { id: 'w', kind: 'side', sx: -1, sy: 0, left: '0%', top: '50%', cursor: 'ew-resize', title: 'Estirar ancho' },
    { id: 'e', kind: 'side', sx: 1, sy: 0, left: '100%', top: '50%', cursor: 'ew-resize', title: 'Estirar ancho' },
  ];

  private isDrawing = false;
  private dragStart: { x: number; y: number } | null = null;
  private lastPointer: { x: number; y: number } | null = null;
  private panOrigin: { x: number; y: number; px: number; py: number } | null = null;
  private layerDragOrigin: { x: number; y: number; lx: number; ly: number } | null = null;
  private layerResizeOrigin: {
    sx: number;
    sy: number;
    anchorX: number;
    anchorY: number;
    centerX: number;
    centerY: number;
    rotation: number;
    startScaleX: number;
    startScaleY: number;
    naturalWidth: number;
    naturalHeight: number;
  } | null = null;
  private dragRect = signal<Rect | null>(null);
  private lastFittedSpriteId = '';

  readonly isHandActive = computed<boolean>(
    () => this.spaceHeld() || this.store.activeTool() === 'pan'
  );

  readonly spriteWidth = computed<number>(() => this.store.activeSprite()?.width ?? 64);
  readonly spriteHeight = computed<number>(() => this.store.activeSprite()?.height ?? 64);
  readonly zoomPercent = computed<number>(() => Math.round(this.store.zoom() * 100));

  readonly stageTransform = computed<string>(
    () => `translate3d(${Math.round(this.panX())}px, ${Math.round(this.panY())}px, 0) scale(${this.store.zoom()})`
  );

  readonly solidBgColor = computed<string | null>(() => {
    const mode = this.store.bgMode();
    if (mode === 'magenta') return '#FF00FF';
    if (mode === 'black') return '#000000';
    if (mode === 'green') return '#16A34A';
    return null;
  });

  readonly gridBackground = computed<string>(() => {
    const z = this.store.zoom();
    const alpha = z >= 10 ? 0.2 : 0.12;
    return `linear-gradient(to right, rgba(255,255,255,${alpha}) ${1 / z}px, transparent ${1 / z}px), linear-gradient(to bottom, rgba(255,255,255,${alpha}) ${1 / z}px, transparent ${1 / z}px)`;
  });

  readonly showBrushRing = computed<boolean>(() => {
    const t = this.store.activeTool();
    return t === 'brush' || t === 'eraser' || t === 'pixelate' || t === 'blur';
  });

  readonly cursorDiameter = computed<number>(() => {
    const t = this.store.activeTool();
    if (t === 'pixelate') {
      return Math.max(this.store.toolOptions().brushSize, this.store.toolOptions().pixelBlockSize);
    }
    return Math.max(1, this.store.toolOptions().brushSize);
  });

  readonly activeRectOverlay = computed<Rect | null>(() => this.dragRect() ?? this.store.selectionRect());

  readonly layerScaleXPercent = computed<number>(() => {
    const layer = this.store.importLayer();
    return layer ? Math.max(1, Math.round(layer.scaleX * 100)) : 100;
  });

  readonly layerScaleYPercent = computed<number>(() => {
    const layer = this.store.importLayer();
    return layer ? Math.max(1, Math.round(layer.scaleY * 100)) : 100;
  });

  readonly layerScalePercent = computed<number>(() => {
    const layer = this.store.importLayer();
    return layer ? Math.max(1, Math.round(((layer.scaleX + layer.scaleY) / 2) * 100)) : 100;
  });

  readonly layerScaleSliderMax = computed<number>(() => {
    const pct = Math.max(this.layerScaleXPercent(), this.layerScaleYPercent());
    return Math.max(300, Math.ceil((pct + 50) / 100) * 100);
  });

  readonly layerOverlayRect = computed<{ left: number; top: number; width: number; height: number }>(() => {
    const layer = this.store.importLayer();
    if (!layer) {
      return { left: 0, top: 0, width: 0, height: 0 };
    }
    const z = this.store.zoom();
    const width = Math.max(12, layer.naturalWidth * layer.scaleX * z);
    const height = Math.max(12, layer.naturalHeight * layer.scaleY * z);
    const cx = this.panX() + layer.x * z;
    const cy = this.panY() + layer.y * z;
    return {
      left: cx - width / 2,
      top: cy - height / 2,
      width,
      height,
    };
  });

  readonly activePersistedImageLayer = computed<SpriteLayer | null>(() => {
    const l = this.store.activeLayer();
    return l && l.kind === 'image' ? l : null;
  });

  readonly persistedLayerOverlayRect = computed<{ left: number; top: number; width: number; height: number }>(() => {
    const layer = this.activePersistedImageLayer();
    if (!layer) {
      return { left: 0, top: 0, width: 0, height: 0 };
    }
    const z = this.store.zoom();
    const width = Math.max(12, layer.canvas.width * layer.scaleX * z);
    const height = Math.max(12, layer.canvas.height * layer.scaleY * z);
    const cx = this.panX() + layer.x * z;
    const cy = this.panY() + layer.y * z;
    return {
      left: cx - width / 2,
      top: cy - height / 2,
      width,
      height,
    };
  });

  constructor() {
    effect(() => {
      this.store.spriteRevision();
      this.store.layersRevision();
      this.store.activeSpriteId();
      this.store.compareOriginal();
      this.store.importLayer();
      if (this.isBrowser) {
        this.renderDisplay();
      }
    });

    effect(() => {
      const id = this.store.activeSpriteId();
      if (this.isBrowser && id && id !== this.lastFittedSpriteId) {
        this.lastFittedSpriteId = id;
        queueMicrotask(() => this.fitToViewport());
      }
    });
  }

  floor(n: number): number {
    return Math.max(0, Math.floor(n));
  }

  fitToViewport(): void {
    const vp = this.viewportRef()?.nativeElement;
    const sp = this.store.activeSprite();
    if (!vp || !sp) {
      return;
    }
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    if (vw <= 0 || vh <= 0) {
      return;
    }
    const pad = 76;
    const fit = Math.min((vw - pad) / sp.width, (vh - pad) / sp.height, 12);
    const z = Math.max(0.25, Math.min(24, Number(fit.toFixed(2))));
    this.store.zoom.set(z);
    this.panX.set((vw - sp.width * z) / 2);
    this.panY.set((vh - sp.height * z) / 2);
  }

  zoomBy(factor: number): void {
    const vp = this.viewportRef()?.nativeElement;
    if (!vp) {
      return;
    }
    this.zoomAtPoint(factor, vp.clientWidth / 2, vp.clientHeight / 2);
  }

  private zoomAtPoint(factor: number, clientOffsetX: number, clientOffsetY: number): void {
    const oldZ = this.store.zoom();
    const newZ = Math.max(0.25, Math.min(32, oldZ * factor));
    const spriteX = (clientOffsetX - this.panX()) / oldZ;
    const spriteY = (clientOffsetY - this.panY()) / oldZ;
    this.store.zoom.set(newZ);
    this.panX.set(clientOffsetX - spriteX * newZ);
    this.panY.set(clientOffsetY - spriteY * newZ);
  }

  private renderDisplay(): void {
    const dc = this.displayCanvasRef()?.nativeElement;
    if (!dc) {
      return;
    }
    const layer = this.store.importLayer();
    const src = this.store.compareOriginal()
      ? this.store.getActiveOriginalCanvas()
      : layer?.editingLayerId
        ? this.store.getCompositeCanvasWithoutLayer(layer.editingLayerId)
        : this.store.getActiveSpriteCanvas();
    if (!src) {
      return;
    }
    if (dc.width !== src.width || dc.height !== src.height) {
      dc.width = src.width;
      dc.height = src.height;
    }
    const ctx = dc.getContext('2d');
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, dc.width, dc.height);

    if (!layer || !layer.replaceBelow || this.store.compareOriginal()) {
      ctx.save();
      if (layer && layer.dimOriginal && !this.store.compareOriginal()) {
        ctx.globalAlpha = 0.28;
      }
      ctx.drawImage(src, 0, 0);
      ctx.restore();
    }

    if (layer && !this.store.compareOriginal()) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
      ctx.translate(layer.x, layer.y);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      const dw = layer.naturalWidth * layer.scaleX;
      const dh = layer.naturalHeight * layer.scaleY;
      ctx.drawImage(layer.canvas, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    }
  }

  private toSpriteCoords(ev: PointerEvent): { x: number; y: number } {
    const vp = this.viewportRef()?.nativeElement;
    if (!vp) {
      return { x: 0, y: 0 };
    }
    const rect = vp.getBoundingClientRect();
    const z = this.store.zoom();
    return {
      x: (ev.clientX - rect.left - this.panX()) / z,
      y: (ev.clientY - rect.top - this.panY()) / z,
    };
  }

  onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const vp = this.viewportRef()?.nativeElement;
    if (!vp) {
      return;
    }
    const rect = vp.getBoundingClientRect();
    const factor = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
    this.zoomAtPoint(factor, ev.clientX - rect.left, ev.clientY - rect.top);
  }

  onPointerDown(ev: PointerEvent): void {
    const vp = this.viewportRef()?.nativeElement;
    if (!vp) {
      return;
    }
    if (ev.button === 1 || this.isHandActive()) {
      this.isPanning.set(true);
      this.panOrigin = { x: ev.clientX, y: ev.clientY, px: this.panX(), py: this.panY() };
      vp.setPointerCapture(ev.pointerId);
      return;
    }
    if (ev.button !== 0) {
      return;
    }

    const pt = this.toSpriteCoords(ev);

    // Alt + Click samples the exact visible color anywhere (even over an imported image layer!)
    if (ev.altKey) {
      const dcCtx = this.displayCanvasRef()?.nativeElement.getContext('2d');
      if (dcCtx) {
        void this.pickColorAt(dcCtx, pt.x, pt.y);
        return;
      }
    }

    const layer = this.store.importLayer();
    if (layer) {
      if (layer.mode === 'erase-bg') {
        const lpt = this.toLayerLocalCoords(pt);
        const lctx = layer.canvas.getContext('2d');
        if (lctx && lpt.x >= 0 && lpt.y >= 0 && lpt.x < layer.canvas.width && lpt.y < layer.canvas.height) {
          const opts = this.store.toolOptions();
          const rgba = hexToRgba(this.store.primaryColor(), 1);
          applyFloodFill(lctx, lpt.x, lpt.y, rgba, opts.tolerance, opts.contiguous, true);
          this.store.bumpImportLayerRevision();
        }
        return;
      }
      if (layer.mode === 'erase-brush') {
        const lpt = this.toLayerLocalCoords(pt);
        const lctx = layer.canvas.getContext('2d');
        if (lctx) {
          this.isDrawing = true;
          this.lastPointer = lpt;
          vp.setPointerCapture(ev.pointerId);
          const opts = this.store.toolOptions();
          const rgba = hexToRgba('#000000', 1);
          const scaledSize = Math.max(1, opts.brushSize / Math.max(0.05, Math.min(layer.scaleX, layer.scaleY)));
          stampBrush(lctx, lpt.x, lpt.y, scaledSize, rgba, opts.eraserMode, true);
          this.store.bumpImportLayerRevision();
        }
        return;
      }
      this.layerDragOrigin = { x: pt.x, y: pt.y, lx: layer.x, ly: layer.y };
      vp.setPointerCapture(ev.pointerId);
      return;
    }

    if (this.store.compareOriginal()) {
      this.store.compareOriginal.set(false);
    }

    if (this.store.activeTool() === 'eyedropper') {
      const dcCtx = this.displayCanvasRef()?.nativeElement.getContext('2d');
      if (dcCtx) {
        void this.pickColorAt(dcCtx, pt.x, pt.y);
      }
      return;
    }

    const targetLayer = this.store.getActiveLayerRef();
    if (!targetLayer) {
      return;
    }
    if (!targetLayer.visible) {
      this.store.showToast(`La capa "${targetLayer.name}" está oculta. Activa su visibilidad para editarla.`, 'info');
      return;
    }
    const ctx = targetLayer.canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const lpt = this.toSpriteLayerCoords(pt, targetLayer);
    const scaleFactor =
      targetLayer.kind === 'image'
        ? Math.max(0.05, Math.min(targetLayer.scaleX, targetLayer.scaleY))
        : 1;

    const tool = this.store.activeTool();
    const opts = this.store.toolOptions();
    const rgba = hexToRgba(this.store.primaryColor(), opts.brushOpacity / 100);

    if (tool === 'fill') {
      if (lpt.x < 0 || lpt.y < 0 || lpt.x >= targetLayer.canvas.width || lpt.y >= targetLayer.canvas.height) {
        if (targetLayer.kind === 'image') {
          this.store.showToast(`Haz clic dentro de la capa "${targetLayer.name}".`, 'info');
        }
        return;
      }
      this.store.pushUndoSnapshot();
      applyFloodFill(ctx, lpt.x, lpt.y, rgba, opts.tolerance, opts.contiguous, opts.fillMode === 'erase');
      this.store.recompositeActiveSprite(true);
      return;
    }

    if (tool === 'remove-bg') {
      if (lpt.x < 0 || lpt.y < 0 || lpt.x >= targetLayer.canvas.width || lpt.y >= targetLayer.canvas.height) {
        if (targetLayer.kind === 'image') {
          this.store.showToast(`Haz clic dentro de la capa "${targetLayer.name}".`, 'info');
        }
        return;
      }
      this.store.pushUndoSnapshot();
      applyFloodFill(ctx, lpt.x, lpt.y, rgba, opts.tolerance, opts.contiguous, true);
      this.store.recompositeActiveSprite(true);
      return;
    }

    if (tool === 'rect-erase') {
      this.dragStart = pt;
      this.dragRect.set({ x: pt.x, y: pt.y, w: 0, h: 0 });
      vp.setPointerCapture(ev.pointerId);
      return;
    }

    this.store.pushUndoSnapshot();
    this.isDrawing = true;
    this.lastPointer = lpt;
    vp.setPointerCapture(ev.pointerId);

    const effBrush = Math.max(1, opts.brushSize / scaleFactor);
    const effBlock = Math.max(2, Math.round(opts.pixelBlockSize / scaleFactor));

    if (tool === 'brush') {
      stampBrush(ctx, lpt.x, lpt.y, effBrush, rgba, opts.brushHardness, false);
    } else if (tool === 'eraser') {
      stampBrush(ctx, lpt.x, lpt.y, effBrush, rgba, opts.eraserMode, true);
    } else if (tool === 'pixelate') {
      applyPixelateBrush(ctx, lpt.x, lpt.y, effBrush, effBlock);
    } else if (tool === 'blur') {
      applyBlurBrush(ctx, lpt.x, lpt.y, effBrush, opts.blurRadius, opts.blurStrength);
    }
    this.store.recompositeActiveSprite(false);
    this.renderDisplay();
  }

  onPointerMove(ev: PointerEvent): void {
    const pt = this.toSpriteCoords(ev);
    this.cursorPos.set(pt);

    if (this.isPanning() && this.panOrigin) {
      this.panX.set(this.panOrigin.px + (ev.clientX - this.panOrigin.x));
      this.panY.set(this.panOrigin.py + (ev.clientY - this.panOrigin.y));
      return;
    }

    if (this.layerResizeOrigin) {
      const r = this.layerResizeOrigin;
      const rad = (r.rotation * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const vx = -Math.sin(rad);
      const vy = Math.cos(rad);
      const originX = ev.altKey ? r.centerX : r.anchorX;
      const originY = ev.altKey ? r.centerY : r.anchorY;
      const mult = ev.altKey ? 2 : 1;
      const dx = (pt.x - originX) * mult;
      const dy = (pt.y - originY) * mult;
      const projU = dx * ux + dy * uy;
      const projV = dx * vx + dy * vy;

      let nextScaleX = r.startScaleX;
      let nextScaleY = r.startScaleY;

      if (r.sy === 0) {
        // Horizontal side handle: stretch width only
        nextScaleX = Math.max(0.01, Math.min(20, (projU * r.sx) / Math.max(1, r.naturalWidth)));
        if (this.lockAspect()) {
          this.lockAspect.set(false);
        }
      } else if (r.sx === 0) {
        // Vertical side handle: stretch height only
        nextScaleY = Math.max(0.01, Math.min(20, (projV * r.sy) / Math.max(1, r.naturalHeight)));
        if (this.lockAspect()) {
          this.lockAspect.set(false);
        }
      } else if (ev.shiftKey || !this.lockAspect()) {
        // Free stretch corner handle
        nextScaleX = Math.max(0.01, Math.min(20, (projU * r.sx) / Math.max(1, r.naturalWidth)));
        nextScaleY = Math.max(0.01, Math.min(20, (projV * r.sy) / Math.max(1, r.naturalHeight)));
      } else {
        // Proportional corner handle (preserves current X:Y aspect ratio)
        const dw0 = r.naturalWidth * r.startScaleX;
        const dh0 = r.naturalHeight * r.startScaleY;
        const diagSq = dw0 * dw0 + dh0 * dh0;
        const rawFactor =
          diagSq > 0 ? (projU * r.sx * dw0 + projV * r.sy * dh0) / diagSq : 1;
        const minFactor = Math.max(0.01 / Math.max(0.001, r.startScaleX), 0.01 / Math.max(0.001, r.startScaleY));
        const maxFactor = Math.min(20 / Math.max(0.001, r.startScaleX), 20 / Math.max(0.001, r.startScaleY));
        const factor = Math.max(minFactor, Math.min(maxFactor, rawFactor));
        nextScaleX = r.startScaleX * factor;
        nextScaleY = r.startScaleY * factor;
      }

      if (ev.altKey) {
        this.store.updateImportLayer({
          scaleX: nextScaleX,
          scaleY: nextScaleY,
          x: r.centerX,
          y: r.centerY,
        });
      } else {
        const newHw = (r.naturalWidth * nextScaleX) / 2;
        const newHh = (r.naturalHeight * nextScaleY) / 2;
        this.store.updateImportLayer({
          scaleX: nextScaleX,
          scaleY: nextScaleY,
          x: r.anchorX + ux * (r.sx * newHw) + vx * (r.sy * newHh),
          y: r.anchorY + uy * (r.sx * newHw) + vy * (r.sy * newHh),
        });
      }
      return;
    }

    if (this.layerDragOrigin) {
      this.store.updateImportLayer({
        x: this.layerDragOrigin.lx + (pt.x - this.layerDragOrigin.x),
        y: this.layerDragOrigin.ly + (pt.y - this.layerDragOrigin.y),
      });
      return;
    }

    if (this.dragStart) {
      const x = Math.max(0, Math.min(this.dragStart.x, pt.x));
      const y = Math.max(0, Math.min(this.dragStart.y, pt.y));
      const x2 = Math.min(this.spriteWidth(), Math.max(this.dragStart.x, pt.x));
      const y2 = Math.min(this.spriteHeight(), Math.max(this.dragStart.y, pt.y));
      this.dragRect.set({
        x: Math.floor(x),
        y: Math.floor(y),
        w: Math.ceil(x2 - x),
        h: Math.ceil(y2 - y),
      });
      return;
    }

    if (!this.isDrawing || !this.lastPointer) {
      return;
    }

    const activeLayer = this.store.importLayer();
    if (activeLayer && activeLayer.mode === 'erase-brush') {
      const lctx = activeLayer.canvas.getContext('2d');
      if (lctx) {
        const lpt = this.toLayerLocalCoords(pt);
        const opts = this.store.toolOptions();
        const rgba = hexToRgba('#000000', 1);
        const scaledSize = Math.max(1, opts.brushSize / Math.max(0.05, Math.min(activeLayer.scaleX, activeLayer.scaleY)));
        drawBrushLine(lctx, this.lastPointer.x, this.lastPointer.y, lpt.x, lpt.y, scaledSize, rgba, opts.eraserMode, true);
        this.lastPointer = lpt;
        this.store.bumpImportLayerRevision();
      }
      return;
    }

    const targetLayer = this.store.getActiveLayerRef();
    if (!targetLayer || !targetLayer.visible) {
      return;
    }
    const ctx = targetLayer.canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const lpt = this.toSpriteLayerCoords(pt, targetLayer);
    const scaleFactor =
      targetLayer.kind === 'image'
        ? Math.max(0.05, Math.min(targetLayer.scaleX, targetLayer.scaleY))
        : 1;
    const tool = this.store.activeTool();
    const opts = this.store.toolOptions();
    const rgba = hexToRgba(this.store.primaryColor(), opts.brushOpacity / 100);
    const effBrush = Math.max(1, opts.brushSize / scaleFactor);
    const effBlock = Math.max(2, Math.round(opts.pixelBlockSize / scaleFactor));

    if (tool === 'brush') {
      drawBrushLine(ctx, this.lastPointer.x, this.lastPointer.y, lpt.x, lpt.y, effBrush, rgba, opts.brushHardness, false);
    } else if (tool === 'eraser') {
      drawBrushLine(ctx, this.lastPointer.x, this.lastPointer.y, lpt.x, lpt.y, effBrush, rgba, opts.eraserMode, true);
    } else if (tool === 'pixelate') {
      applyPixelateBrush(ctx, lpt.x, lpt.y, effBrush, effBlock);
    } else if (tool === 'blur') {
      applyBlurBrush(ctx, lpt.x, lpt.y, effBrush, opts.blurRadius, opts.blurStrength);
    }

    this.lastPointer = lpt;
    this.store.recompositeActiveSprite(false);
    this.renderDisplay();
  }

  onGlobalPointerUp(): void {
    if (this.isPanning()) {
      this.isPanning.set(false);
      this.panOrigin = null;
    }
    if (this.layerResizeOrigin) {
      this.layerResizeOrigin = null;
    }
    if (this.layerDragOrigin) {
      this.layerDragOrigin = null;
    }
    if (this.dragStart) {
      const r = this.dragRect();
      this.dragStart = null;
      this.dragRect.set(null);
      if (r && r.w > 0 && r.h > 0) {
        const targetLayer = this.store.getActiveLayerRef();
        const ctx = targetLayer?.canvas.getContext('2d');
        if (targetLayer && ctx) {
          this.store.pushUndoSnapshot();
          ctx.save();
          if (targetLayer.kind === 'image') {
            // Map sprite-space rectangle into the layer's local canvas space
            const sx = Math.max(0.01, targetLayer.scaleX);
            const sy = Math.max(0.01, targetLayer.scaleY);
            ctx.translate(targetLayer.canvas.width / 2, targetLayer.canvas.height / 2);
            ctx.scale(1 / sx, 1 / sy);
            ctx.rotate((-targetLayer.rotation * Math.PI) / 180);
            ctx.translate(-targetLayer.x, -targetLayer.y);
          }
          if (this.store.toolOptions().rectEraseMode === 'fill-color') {
            const c = hexToRgba(this.store.primaryColor(), this.store.toolOptions().brushOpacity / 100);
            ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${(c.a / 255).toFixed(3)})`;
            ctx.fillRect(r.x, r.y, r.w, r.h);
          } else if (targetLayer.kind === 'base') {
            ctx.clearRect(r.x, r.y, r.w, r.h);
          } else {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = '#000';
            ctx.fillRect(r.x, r.y, r.w, r.h);
          }
          ctx.restore();
          this.store.recompositeActiveSprite(true);
        }
      }
    }
    if (this.isDrawing) {
      this.isDrawing = false;
      this.lastPointer = null;
      if (!this.store.importLayer()) {
        this.store.recompositeActiveSprite(true);
      }
    }
  }

  private async pickColorAt(ctx: CanvasRenderingContext2D, x: number, y: number): Promise<void> {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= ctx.canvas.width || py >= ctx.canvas.height) {
      return;
    }
    const d = ctx.getImageData(px, py, 1, 1).data;
    if (d[3] === 0) {
      this.store.showToast('Ese píxel es transparente.', 'info');
      return;
    }
    const hex = rgbaToHex(d[0], d[1], d[2]);
    this.store.setPrimaryColor(hex);
    const copied = await this.store.copyColorToClipboard(hex);
    this.store.showToast(
      copied ? `Color copiado: ${hex}` : `Color capturado: ${hex}`,
      copied ? 'success' : 'info'
    );
  }

  onKeyDown(ev: KeyboardEvent): void {
    const tag = (ev.target as HTMLElement | null)?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      return;
    }
    if (ev.code === 'Space') {
      this.spaceHeld.set(true);
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) {
        this.store.redo();
      } else {
        this.store.undo();
      }
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') {
      ev.preventDefault();
      this.store.redo();
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (this.store.selectionRect()) {
        ev.preventDefault();
        this.store.clearSelectionOrAll();
      }
      return;
    }

    const k = ev.key.toLowerCase();
    if (k === 'b') this.store.activeTool.set('brush');
    else if (k === 'e') {
      this.store.activeTool.set('eraser');
      if (this.store.importLayer()) this.store.updateImportLayer({ mode: 'erase-brush' });
    } else if (k === 'x') this.store.activeTool.set('rect-erase');
    else if (k === 'w') {
      this.store.activeTool.set('remove-bg');
      if (this.store.importLayer()) this.store.updateImportLayer({ mode: 'erase-bg' });
    } else if (k === 'g') {
      this.store.activeTool.set('fill');
      if (this.store.importLayer() && this.store.toolOptions().fillMode === 'erase') {
        this.store.updateImportLayer({ mode: 'erase-bg' });
      }
    } else if (k === 'i') this.store.activeTool.set('eyedropper');
    else if (k === 'p') this.store.activeTool.set('pixelate');
    else if (k === 'u') this.store.activeTool.set('blur');
    else if (k === 'h') {
      this.store.activeTool.set('pan');
      if (this.store.importLayer()) this.store.updateImportLayer({ mode: 'move' });
    } else if (k === '[') {
      this.store.updateToolOption('brushSize', Math.max(1, this.store.toolOptions().brushSize - 2));
    } else if (k === ']') {
      this.store.updateToolOption('brushSize', Math.min(64, this.store.toolOptions().brushSize + 2));
    }
  }

  onKeyUp(ev: KeyboardEvent): void {
    if (ev.code === 'Space') {
      this.spaceHeld.set(false);
    }
  }

  onDragOver(ev: DragEvent): void {
    ev.preventDefault();
  }

  onDropImage(ev: DragEvent): void {
    ev.preventDefault();
    const files = ev.dataTransfer?.files;
    if (!files || files.length === 0) {
      return;
    }
    const f = files[0];
    if (f.name.toLowerCase().endsWith('.zip') || f.name.toLowerCase().endsWith('.plist')) {
      void this.store.loadUploadedFiles(files);
    } else if (f.type.startsWith('image/')) {
      void this.store.importImageFile(f);
    }
  }

  startLayerResize(ev: PointerEvent, sx: number, sy: number, fromPersisted: boolean): void {
    ev.stopPropagation();
    ev.preventDefault();
    if (ev.button !== 0) {
      return;
    }
    if (fromPersisted) {
      const persisted = this.activePersistedImageLayer();
      if (!persisted) {
        return;
      }
      this.store.editLayerTransform(persisted.id);
    }
    const layer = this.store.importLayer();
    const vp = this.viewportRef()?.nativeElement;
    if (!layer || !vp) {
      return;
    }
    const rad = (layer.rotation * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const vx = -Math.sin(rad);
    const vy = Math.cos(rad);
    const hw = (layer.naturalWidth * layer.scaleX) / 2;
    const hh = (layer.naturalHeight * layer.scaleY) / 2;
    const anchorX = layer.x + ux * (-sx * hw) + vx * (-sy * hh);
    const anchorY = layer.y + uy * (-sx * hw) + vy * (-sy * hh);

    this.layerResizeOrigin = {
      sx,
      sy,
      anchorX,
      anchorY,
      centerX: layer.x,
      centerY: layer.y,
      rotation: layer.rotation,
      startScaleX: layer.scaleX,
      startScaleY: layer.scaleY,
      naturalWidth: layer.naturalWidth,
      naturalHeight: layer.naturalHeight,
    };
    vp.setPointerCapture(ev.pointerId);
  }

  nudgeLayerScale(factor: number): void {
    const layer = this.store.importLayer();
    if (!layer) {
      return;
    }
    const nextX = Math.max(0.01, Math.min(20, layer.scaleX * factor));
    const nextY = Math.max(0.01, Math.min(20, layer.scaleY * factor));
    this.store.updateImportLayer({ scaleX: nextX, scaleY: nextY });
  }

  onLayerScale(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    if (!Number.isFinite(val)) {
      return;
    }
    const clamped = Math.max(1, Math.min(2000, val));
    const next = clamped / 100;
    this.store.updateImportLayer({ scaleX: next, scaleY: next });
  }

  onLayerAxisScale(axis: 'x' | 'y', ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    if (!Number.isFinite(val)) {
      return;
    }
    const next = Math.max(1, Math.min(2000, val)) / 100;
    this.store.updateImportLayer(axis === 'x' ? { scaleX: next } : { scaleY: next });
  }

  onStretchToSprite(): void {
    this.lockAspect.set(false);
    this.store.fitImportLayer('stretch');
  }

  onLayerRotate(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateImportLayer({ rotation: val });
  }

  onLayerOpacity(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateImportLayer({ opacity: val });
  }

  onLayerDimToggle(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.store.updateImportLayer({ dimOriginal: checked });
  }

  onLayerReplaceToggle(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.store.updateImportLayer({ replaceBelow: checked });
  }

  onLayerTolerance(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateToolOption('tolerance', val);
  }

  onLayerBrushSize(ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateToolOption('brushSize', val);
  }

  private toLayerLocalCoords(pt: { x: number; y: number }): { x: number; y: number } {
    const layer = this.store.importLayer();
    if (!layer) {
      return { x: 0, y: 0 };
    }
    return this.inverseTransformPoint(pt, layer.x, layer.y, layer.rotation, layer.scaleX, layer.scaleY, layer.naturalWidth, layer.naturalHeight);
  }

  private toSpriteLayerCoords(pt: { x: number; y: number }, layer: SpriteLayer): { x: number; y: number } {
    if (layer.kind === 'base') {
      return pt;
    }
    return this.inverseTransformPoint(pt, layer.x, layer.y, layer.rotation, layer.scaleX, layer.scaleY, layer.canvas.width, layer.canvas.height);
  }

  private inverseTransformPoint(
    pt: { x: number; y: number },
    x: number,
    y: number,
    rotation: number,
    scaleX: number,
    scaleY: number,
    width: number,
    height: number
  ): { x: number; y: number } {
    const dx = pt.x - x;
    const dy = pt.y - y;
    const rad = (-rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    const sx = Math.max(0.01, scaleX);
    const sy = Math.max(0.01, scaleY);
    return {
      x: rx / sx + width / 2,
      y: ry / sy + height / 2,
    };
  }
}
