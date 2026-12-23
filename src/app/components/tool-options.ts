import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PackStore } from '../services/pack-store';
import { BgMode } from '../models/texture-pack';

@Component({
  selector: 'app-tool-options',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'h-11 px-3 flex items-center justify-between gap-3 bg-[#15181F] border-b border-white/[0.08] shrink-0 overflow-x-auto',
  },
  template: `
    <!-- Left: Contextual active tool options -->
    <div class="flex items-center gap-3 shrink-0">
      <span class="text-xs font-semibold text-slate-100 whitespace-nowrap">{{ toolLabel() }}</span>
      <span class="h-4 w-px bg-white/10"></span>
      @if (store.importLayer(); as imp) {
        <span class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 whitespace-nowrap">
          <mat-icon class="!text-[13px] !w-3.5 !h-3.5">layers</mat-icon>
          <span class="max-w-[120px] truncate">{{ imp.fileName }}</span>
        </span>
      } @else if (store.activeLayer(); as al) {
        <span
          class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap"
          [class.bg-sky-500/15]="al.kind === 'image'"
          [class.text-sky-300]="al.kind === 'image'"
          [class.border-sky-400/35]="al.kind === 'image'"
          [class.bg-white/[0.04]]="al.kind === 'base'"
          [class.text-slate-300]="al.kind === 'base'"
          [class.border-white/10]="al.kind === 'base'"
        >
          <mat-icon class="!text-[13px] !w-3.5 !h-3.5">layers</mat-icon>
          <span class="max-w-[120px] truncate">{{ al.name }}</span>
        </span>
      }
      <span class="h-4 w-px bg-white/10"></span>

      @if (store.activeTool() === 'brush' || store.activeTool() === 'eraser' || store.activeTool() === 'pixelate' || store.activeTool() === 'blur') {
        <label class="flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap">
          <span>Tamaño</span>
          <input
            type="range"
            min="1"
            max="64"
            class="studio-range w-20"
            [value]="store.toolOptions().brushSize"
            (input)="onNumber('brushSize', $event)"
          />
          <span class="font-mono tabular-nums w-7 text-right text-slate-200">{{ store.toolOptions().brushSize }}px</span>
        </label>
      }

      @if (store.activeTool() === 'brush' || store.activeTool() === 'rect-erase') {
        <label class="flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap">
          <span>Opacidad</span>
          <input
            type="range"
            min="5"
            max="100"
            class="studio-range w-16"
            [value]="store.toolOptions().brushOpacity"
            (input)="onNumber('brushOpacity', $event)"
          />
          <span class="font-mono tabular-nums w-8 text-right text-slate-200">{{ store.toolOptions().brushOpacity }}%</span>
        </label>
      }

      @if (store.activeTool() === 'brush') {
        <div class="flex items-center gap-0.5 p-0.5 rounded bg-[#0E1014] border border-white/[0.08]">
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-[#1C2029]]="store.toolOptions().brushHardness === 'pixel'"
            [class.text-slate-100]="store.toolOptions().brushHardness === 'pixel'"
            [class.text-slate-400]="store.toolOptions().brushHardness !== 'pixel'"
            (click)="store.updateToolOption('brushHardness', 'pixel')"
          >
            Nítido
          </button>
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-[#1C2029]]="store.toolOptions().brushHardness === 'soft'"
            [class.text-slate-100]="store.toolOptions().brushHardness === 'soft'"
            [class.text-slate-400]="store.toolOptions().brushHardness !== 'soft'"
            (click)="store.updateToolOption('brushHardness', 'soft')"
          >
            Suave
          </button>
        </div>
      }

      @if (store.activeTool() === 'eraser') {
        <div class="flex items-center gap-0.5 p-0.5 rounded bg-[#0E1014] border border-white/[0.08]">
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-[#1C2029]]="store.toolOptions().eraserMode === 'pixel'"
            [class.text-slate-100]="store.toolOptions().eraserMode === 'pixel'"
            [class.text-slate-400]="store.toolOptions().eraserMode !== 'pixel'"
            (click)="store.updateToolOption('eraserMode', 'pixel')"
          >
            Duro
          </button>
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-[#1C2029]]="store.toolOptions().eraserMode === 'soft'"
            [class.text-slate-100]="store.toolOptions().eraserMode === 'soft'"
            [class.text-slate-400]="store.toolOptions().eraserMode !== 'soft'"
            (click)="store.updateToolOption('eraserMode', 'soft')"
          >
            Suave
          </button>
        </div>
      }

      @if (store.activeTool() === 'rect-erase') {
        <div class="flex items-center gap-0.5 p-0.5 rounded bg-[#0E1014] border border-white/[0.08]">
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-[#1C2029]]="store.toolOptions().rectEraseMode === 'clear'"
            [class.text-slate-100]="store.toolOptions().rectEraseMode === 'clear'"
            [class.text-slate-400]="store.toolOptions().rectEraseMode !== 'clear'"
            (click)="store.updateToolOption('rectEraseMode', 'clear')"
          >
            Borrar a transparente
          </button>
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-[#1C2029]]="store.toolOptions().rectEraseMode === 'fill-color'"
            [class.text-slate-100]="store.toolOptions().rectEraseMode === 'fill-color'"
            [class.text-slate-400]="store.toolOptions().rectEraseMode !== 'fill-color'"
            (click)="store.updateToolOption('rectEraseMode', 'fill-color')"
          >
            Tapar con color
          </button>
        </div>
      }

      @if (store.activeTool() === 'fill') {
        <div class="flex items-center gap-0.5 p-0.5 rounded bg-[#0E1014] border border-white/[0.08]">
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-[#1C2029]]="store.toolOptions().fillMode === 'paint'"
            [class.text-slate-100]="store.toolOptions().fillMode === 'paint'"
            [class.text-slate-400]="store.toolOptions().fillMode !== 'paint'"
            (click)="store.updateToolOption('fillMode', 'paint')"
          >
            Pintar
          </button>
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap"
            [class.bg-emerald-500/20]="store.toolOptions().fillMode === 'erase'"
            [class.text-emerald-300]="store.toolOptions().fillMode === 'erase'"
            [class.text-slate-400]="store.toolOptions().fillMode !== 'erase'"
            (click)="store.updateToolOption('fillMode', 'erase')"
          >
            Borrar a transparente
          </button>
        </div>
      }

      @if (store.activeTool() === 'remove-bg' || store.activeTool() === 'fill') {
        <label class="flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap">
          <span>Tolerancia</span>
          <input
            type="range"
            min="0"
            max="85"
            class="studio-range w-20"
            [value]="store.toolOptions().tolerance"
            (input)="onNumber('tolerance', $event)"
          />
          <span class="font-mono tabular-nums w-7 text-right text-slate-200">{{ store.toolOptions().tolerance }}%</span>
        </label>
        <label class="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            class="accent-emerald-500"
            [checked]="store.toolOptions().contiguous"
            (change)="onContiguous($event)"
          />
          <span>Contiguo</span>
        </label>
        @if (store.activeTool() === 'remove-bg' || store.toolOptions().fillMode === 'erase') {
          <button
            type="button"
            class="px-2.5 py-1 text-[11px] font-medium rounded border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/15 transition-colors whitespace-nowrap cursor-pointer"
            (click)="store.quickAutoRemoveBg()"
          >
            Quitar esquinas auto
          </button>
        }
      }

      @if (store.activeTool() === 'pixelate') {
        <label class="flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap">
          <span>Bloque</span>
          <input
            type="range"
            min="2"
            max="32"
            class="studio-range w-20"
            [value]="store.toolOptions().pixelBlockSize"
            (input)="onNumber('pixelBlockSize', $event)"
          />
          <span class="font-mono tabular-nums w-7 text-right text-slate-200">{{ store.toolOptions().pixelBlockSize }}px</span>
        </label>
        <button
          type="button"
          class="px-2.5 py-1 text-[11px] font-medium rounded border border-white/15 text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap cursor-pointer"
          (click)="store.quickPixelate()"
        >
          Pixelear todo
        </button>
      }

      @if (store.activeTool() === 'blur') {
        <label class="flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap">
          <span>Radio</span>
          <input
            type="range"
            min="1"
            max="10"
            class="studio-range w-16"
            [value]="store.toolOptions().blurRadius"
            (input)="onNumber('blurRadius', $event)"
          />
          <span class="font-mono tabular-nums w-4 text-right text-slate-200">{{ store.toolOptions().blurRadius }}</span>
        </label>
        <label class="flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap">
          <span>Fuerza</span>
          <input
            type="range"
            min="15"
            max="100"
            class="studio-range w-16"
            [value]="store.toolOptions().blurStrength"
            (input)="onNumber('blurStrength', $event)"
          />
          <span class="font-mono tabular-nums w-8 text-right text-slate-200">{{ store.toolOptions().blurStrength }}%</span>
        </label>
        <button
          type="button"
          class="px-2.5 py-1 text-[11px] font-medium rounded border border-white/15 text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap cursor-pointer"
          (click)="store.quickBlur()"
        >
          Difuminar todo
        </button>
      }

      @if (store.activeTool() === 'eyedropper') {
        <span class="text-[11px] text-slate-400 whitespace-nowrap">Haz clic en cualquier píxel (o Alt+clic con otra herramienta)</span>
      }

      @if (store.activeTool() === 'pan') {
        <span class="text-[11px] text-slate-400 whitespace-nowrap">Arrastra para mover o usa la rueda para zoom</span>
      }
    </div>

    <!-- Right: History, View & Import -->
    <div class="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        class="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
        title="Deshacer (Ctrl+Z)"
        [disabled]="!store.canUndo()"
        (click)="store.undo()"
      >
        <mat-icon class="!text-[17px] !w-[18px] !h-[18px]">undo</mat-icon>
      </button>
      <button
        type="button"
        class="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
        title="Rehacer (Ctrl+Y)"
        [disabled]="!store.canRedo()"
        (click)="store.redo()"
      >
        <mat-icon class="!text-[17px] !w-[18px] !h-[18px]">redo</mat-icon>
      </button>

      <span class="h-4 w-px bg-white/10 mx-1"></span>

      <button
        type="button"
        class="w-7 h-7 flex items-center justify-center rounded transition-colors cursor-pointer"
        [class.bg-white/12]="store.showGrid()"
        [class.text-slate-100]="store.showGrid()"
        [class.text-slate-400]="!store.showGrid()"
        title="Rejilla de píxeles"
        (click)="store.showGrid.set(!store.showGrid())"
      >
        <mat-icon class="!text-[17px] !w-[18px] !h-[18px]">grid_on</mat-icon>
      </button>

      <!-- Canvas backdrop selector -->
      <div class="flex items-center gap-1 px-1">
        @for (bg of bgOptions; track bg.id) {
          <button
            type="button"
            class="w-4 h-4 rounded-sm ring-1 transition-transform cursor-pointer"
            [class.ring-emerald-400]="store.bgMode() === bg.id"
            [class.scale-110]="store.bgMode() === bg.id"
            [class.ring-white/25]="store.bgMode() !== bg.id"
            [class.checker-sm]="bg.id === 'dark'"
            [class.checker-light]="bg.id === 'light'"
            [style.backgroundColor]="bg.color"
            [title]="bg.label"
            (click)="store.bgMode.set(bg.id)"
          ></button>
        }
      </div>

      <span class="h-4 w-px bg-white/10 mx-1"></span>

      <button
        type="button"
        class="flex items-center gap-1.5 px-2.5 h-7 text-[11px] font-medium rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
        (click)="requestImport.emit()"
      >
        <mat-icon class="!text-[15px] !w-4 !h-4">add_photo_alternate</mat-icon>
        <span>Importar imagen</span>
      </button>
    </div>
  `,
})
export class ToolOptions {
  readonly store = inject(PackStore);
  readonly requestImport = output<void>();

  readonly bgOptions: { id: BgMode; label: string; color: string | null }[] = [
    { id: 'dark', label: 'Fondo oscuro ajedrezado', color: null },
    { id: 'light', label: 'Fondo claro ajedrezado', color: null },
    { id: 'black', label: 'Fondo negro', color: '#000000' },
    { id: 'magenta', label: 'Fondo magenta (ver bordes)', color: '#FF00FF' },
    { id: 'green', label: 'Fondo verde', color: '#16A34A' },
  ];

  toolLabel(): string {
    switch (this.store.activeTool()) {
      case 'brush':
        return 'Pincel';
      case 'eraser':
        return 'Borrador';
      case 'rect-erase':
        return 'Borrar área';
      case 'remove-bg':
        return 'Quitar fondo';
      case 'fill':
        return this.store.toolOptions().fillMode === 'erase' ? 'Rellenar · Borrar' : 'Rellenar';
      case 'eyedropper':
        return 'Cuentagotas';
      case 'pixelate':
        return 'Pixelear';
      case 'blur':
        return 'Difuminar';
      case 'pan':
        return 'Mover vista';
    }
  }

  onNumber(
    key: 'brushSize' | 'brushOpacity' | 'tolerance' | 'pixelBlockSize' | 'blurRadius' | 'blurStrength',
    ev: Event
  ): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.updateToolOption(key, val);
  }

  onContiguous(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.store.updateToolOption('contiguous', checked);
  }
}
