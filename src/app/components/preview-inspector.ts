import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  effect,
  inject,
  output,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PackStore } from '../services/pack-store';

@Component({
  selector: 'app-preview-inspector',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'w-[264px] shrink-0 flex flex-col min-h-0 bg-[#15181F] border-l border-white/[0.08] overflow-y-auto',
  },
  template: `
    @if (store.activeSprite(); as sp) {
      <!-- Live preview section -->
      <section class="p-3.5 border-b border-white/[0.08] space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-xs font-semibold text-slate-200">Vista previa</h2>
          <button
            type="button"
            class="px-2 py-0.5 text-[11px] rounded border transition-colors whitespace-nowrap cursor-pointer"
            [class.border-amber-400/50]="store.compareOriginal()"
            [class.bg-amber-500/15]="store.compareOriginal()"
            [class.text-amber-300]="store.compareOriginal()"
            [class.border-white/12]="!store.compareOriginal()"
            [class.text-slate-300]="!store.compareOriginal()"
            (click)="store.compareOriginal.set(!store.compareOriginal())"
          >
            {{ store.compareOriginal() ? 'Viendo original' : 'Ver original' }}
          </button>
        </div>

        <div class="checker-dark rounded-md ring-1 ring-white/10 p-3 flex items-center justify-center min-h-[116px]">
          <canvas
            #livePreview
            class="max-w-full max-h-[104px] object-contain"
          ></canvas>
        </div>

        @if (sp.frame) {
          <div class="space-y-1.5">
            <div class="text-[11px] text-slate-400">Contexto en gamesheet</div>
            <div class="checker-sm rounded-md ring-1 ring-white/10 p-1.5 flex items-center justify-center overflow-hidden">
              <canvas #atlasContext class="block max-w-full rounded-sm"></canvas>
            </div>
          </div>
        }

        @if (store.activeHdPairInfo(); as pair) {
          <label class="flex items-start gap-2 pt-2 border-t border-white/[0.06] cursor-pointer">
            <input
              type="checkbox"
              class="accent-emerald-500 mt-0.5 shrink-0"
              [checked]="store.syncUhdToHd()"
              [disabled]="!pair.matchedFrame"
              (change)="onSyncHdToggle($event)"
            />
            <span class="min-w-0 text-[11px] leading-snug">
              <span class="block text-slate-200 font-medium">
                Sincronizar con -hd (celular)
              </span>
              @if (pair.matchedFrame) {
                <span class="block text-slate-400 font-mono truncate mt-0.5">
                  {{ pair.hdLabel }} · {{ pair.hdWidth }}×{{ pair.hdHeight }}
                </span>
              } @else {
                <span class="block text-amber-400/90 mt-0.5">
                  No se encontró este sprite en {{ pair.hdLabel }}
                </span>
              }
            </span>
          </label>
        }
      </section>

      <!-- Color picker & swatches -->
      <section class="p-3.5 border-b border-white/[0.08] space-y-3">
        <h2 class="text-xs font-semibold text-slate-200">Color</h2>

        <div class="flex items-center gap-2">
          <label class="relative w-9 h-9 rounded-md overflow-hidden ring-1 ring-white/20 shrink-0 cursor-pointer">
            <input
              type="color"
              class="absolute -inset-2 w-14 h-14 cursor-pointer border-0"
              [value]="store.primaryColor()"
              (input)="onColorInput($event)"
            />
          </label>
          <input
            type="text"
            maxlength="7"
            class="flex-1 h-9 px-2.5 text-xs font-mono uppercase bg-[#0E1014] text-slate-100 border border-white/12 rounded-md outline-none focus:border-emerald-500/70"
            [value]="store.primaryColor()"
            (change)="onHexChange($event)"
          />
        </div>

        <div class="grid grid-cols-6 gap-1.5">
          @for (col of store.recentColors(); track col) {
            <button
              type="button"
              class="aspect-square rounded-sm ring-1 transition-transform hover:scale-105 cursor-pointer"
              [class.ring-emerald-400]="store.primaryColor().toUpperCase() === col.toUpperCase()"
              [class.ring-white/15]="store.primaryColor().toUpperCase() !== col.toUpperCase()"
              [style.backgroundColor]="col"
              [title]="col"
              (click)="store.setPrimaryColor(col)"
            ></button>
          }
        </div>
      </section>

      <!-- Quick editing actions -->
      <section class="p-3.5 border-b border-white/[0.08] space-y-2">
        <h2 class="text-xs font-semibold text-slate-200 mb-2">Acciones rápidas</h2>

        <button
          type="button"
          class="w-full h-8 px-2.5 flex items-center gap-2 text-xs text-slate-200 rounded-md hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          (click)="store.quickAutoRemoveBg()"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4 text-emerald-400">auto_fix_high</mat-icon>
          <span>Quitar fondo automático</span>
        </button>

        <button
          type="button"
          class="w-full h-8 px-2.5 flex items-center gap-2 text-xs text-slate-200 rounded-md hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          (click)="requestImport.emit()"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4 text-sky-400">upload_file</mat-icon>
          <span>Reemplazar / importar PNG</span>
        </button>

        <button
          type="button"
          class="w-full h-8 px-2.5 flex items-center gap-2 text-xs text-slate-200 rounded-md hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          (click)="store.quickBlur()"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4 text-slate-300">blur_on</mat-icon>
          <span>Difuminar textura</span>
        </button>

        <button
          type="button"
          class="w-full h-8 px-2.5 flex items-center gap-2 text-xs text-slate-200 rounded-md hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          (click)="store.quickPixelate()"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4 text-slate-300">grain</mat-icon>
          <span>Pixelear textura</span>
        </button>

        <button
          type="button"
          class="w-full h-8 px-2.5 flex items-center gap-2 text-xs text-slate-200 rounded-md hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          (click)="store.clearSelectionOrAll()"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4 text-rose-400">delete_sweep</mat-icon>
          <span>Limpiar sprite</span>
        </button>

        <div class="pt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            class="flex-1 h-8 px-2 flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-200 rounded-md hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
            (click)="store.downloadActiveSpritePng()"
          >
            <mat-icon class="!text-[15px] !w-4 !h-4">download</mat-icon>
            <span>PNG</span>
          </button>
          <button
            type="button"
            class="flex-1 h-8 px-2 flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-md hover:bg-white/[0.07] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none"
            [class.text-amber-300]="sp.modified"
            [class.text-slate-400]="!sp.modified"
            [disabled]="!sp.modified"
            (click)="store.resetActiveSprite()"
          >
            <mat-icon class="!text-[15px] !w-4 !h-4">restore</mat-icon>
            <span>Restaurar</span>
          </button>
        </div>
      </section>

      <!-- Plist metadata -->
      <section class="p-3.5 space-y-2">
        <h2 class="text-xs font-semibold text-slate-200">Coordenadas</h2>
        <dl class="space-y-1.5 text-[11px]">
          <div class="flex items-start justify-between gap-2">
            <dt class="text-slate-500">Sprite</dt>
            <dd class="font-mono text-slate-200 text-right break-all">{{ sp.name }}</dd>
          </div>
          <div class="flex items-center justify-between gap-2">
            <dt class="text-slate-500">Tamaño</dt>
            <dd class="font-mono tabular-nums text-slate-200">{{ sp.width }} × {{ sp.height }} px</dd>
          </div>
          @if (sp.frame; as f) {
            <div class="flex items-center justify-between gap-2">
              <dt class="text-slate-500">Posición atlas</dt>
              <dd class="font-mono tabular-nums text-slate-200">{{ f.rect.x }}, {{ f.rect.y }}</dd>
            </div>
            <div class="flex items-center justify-between gap-2">
              <dt class="text-slate-500">Rotado (.plist)</dt>
              <dd class="text-slate-200">{{ f.rotated ? 'Sí (90°)' : 'No' }}</dd>
            </div>
            <div class="flex items-center justify-between gap-2">
              <dt class="text-slate-500">Offset</dt>
              <dd class="font-mono tabular-nums text-slate-200">{{ f.offsetX }}, {{ f.offsetY }}</dd>
            </div>
          }
          <div class="flex items-center justify-between gap-2">
            <dt class="text-slate-500">Estado</dt>
            <dd [class.text-amber-400]="sp.modified" [class.text-slate-400]="!sp.modified">
              {{ sp.modified ? 'Modificado' : 'Original' }}
            </dd>
          </div>
        </dl>
      </section>
    }
  `,
})
export class PreviewInspector {
  readonly store = inject(PackStore);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly requestImport = output<void>();

  private readonly livePreviewRef = viewChild<ElementRef<HTMLCanvasElement>>('livePreview');
  private readonly atlasContextRef = viewChild<ElementRef<HTMLCanvasElement>>('atlasContext');

  constructor() {
    effect(() => {
      this.store.spriteRevision();
      this.store.atlasRevision();
      this.store.activeSpriteId();
      this.store.compareOriginal();
      this.store.importLayer();
      if (this.isBrowser) {
        this.renderPreviews();
      }
    });
  }

  private renderPreviews(): void {
    const sp = this.store.activeSprite();
    const lp = this.livePreviewRef()?.nativeElement;
    if (!sp || !lp) return;

    const src = this.store.compareOriginal()
      ? this.store.getActiveOriginalCanvas()
      : this.store.getActiveSpriteCanvas();
    if (!src) return;

    lp.width = src.width;
    lp.height = src.height;
    const ctx = lp.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, lp.width, lp.height);
      const layer = this.store.importLayer();
      if (!layer || !layer.replaceBelow || this.store.compareOriginal()) {
        ctx.drawImage(src, 0, 0);
      }
      if (layer && !this.store.compareOriginal()) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
        ctx.translate(layer.x, layer.y);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        const dw = layer.naturalWidth * layer.scale;
        const dh = layer.naturalHeight * layer.scale;
        ctx.drawImage(layer.canvas, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }
    }

    // Atlas context crop around the edited frame
    const ac = this.atlasContextRef()?.nativeElement;
    if (ac && sp.frame) {
      const sheet = this.store.sheets().find((s) => s.id === sp.sheetId);
      if (sheet) {
        const pad = 34;
        const r = sp.frame.atlasRect;
        const sx = Math.max(0, r.x - pad);
        const sy = Math.max(0, r.y - pad);
        const sw = Math.min(sheet.width - sx, r.w + pad * 2);
        const sh = Math.min(sheet.height - sy, r.h + pad * 2);

        const targetW = 224;
        const scale = Math.min(targetW / Math.max(1, sw), 96 / Math.max(1, sh));
        ac.width = Math.max(1, Math.round(sw * scale));
        ac.height = Math.max(1, Math.round(sh * scale));
        const actx = ac.getContext('2d');
        if (actx) {
          actx.clearRect(0, 0, ac.width, ac.height);
          actx.drawImage(sheet.canvas, sx, sy, sw, sh, 0, 0, ac.width, ac.height);
          actx.strokeStyle = '#22c55e';
          actx.lineWidth = 1.5;
          actx.strokeRect(
            (r.x - sx) * scale,
            (r.y - sy) * scale,
            r.w * scale,
            r.h * scale
          );
        }
      }
    }
  }

  onColorInput(ev: Event): void {
    const val = (ev.target as HTMLInputElement).value;
    this.store.setPrimaryColor(val);
  }

  onHexChange(ev: Event): void {
    const val = (ev.target as HTMLInputElement).value.trim();
    const cleaned = val.startsWith('#') ? val : `#${val}`;
    if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
      this.store.setPrimaryColor(cleaned);
    }
  }

  onSyncHdToggle(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.store.syncUhdToHd.set(checked);
    this.store.showToast(
      checked
        ? 'Los cambios en UHD también se aplicarán a la versión HD.'
        : 'Sincronización UHD → HD pausada.',
      'info'
    );
  }
}
