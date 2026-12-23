import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PackStore } from '../services/pack-store';
import { makeThumbnailUrl } from '../services/image-ops';
import { SpriteLayer } from '../models/texture-pack';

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
      <section class="p-3 border-b border-white/[0.08] space-y-2.5">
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

        <div class="checker-dark rounded-md ring-1 ring-white/10 p-2 flex items-center justify-center min-h-[88px]">
          <canvas
            #livePreview
            class="max-w-full max-h-[84px] object-contain"
          ></canvas>
        </div>

        @if (sp.frame) {
          <div class="space-y-1">
            <div class="text-[10px] text-slate-400">Contexto en gamesheet</div>
            <div class="checker-sm rounded-md ring-1 ring-white/10 p-1 flex items-center justify-center overflow-hidden">
              <canvas #atlasContext class="block max-w-full max-h-[68px] rounded-sm"></canvas>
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

      <!-- Layers stack -->
      <section class="p-3 border-b border-white/[0.08] space-y-2">
        <div class="flex items-center justify-between gap-1.5">
          <div class="flex items-center gap-1.5 min-w-0">
            <mat-icon class="!text-[15px] !w-4 !h-4 text-emerald-400">layers</mat-icon>
            <h2 class="text-xs font-semibold text-slate-200">Capas</h2>
            <span class="text-[10px] font-mono tabular-nums text-slate-400">{{ totalLayerCount() }}</span>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button
              type="button"
              class="w-6 h-6 flex items-center justify-center rounded border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/15 transition-colors cursor-pointer"
              title="Añadir nueva imagen en una capa separada"
              (click)="requestImport.emit()"
            >
              <mat-icon class="!text-[14px] !w-3.5 !h-3.5">add_photo_alternate</mat-icon>
            </button>
            @if (layerRows().length > 1 && !store.importLayer()) {
              <button
                type="button"
                class="px-2 py-0.5 text-[10px] font-medium rounded border border-white/12 hover:bg-white/10 text-slate-300 transition-colors whitespace-nowrap cursor-pointer"
                title="Combinar todas las capas en una sola textura"
                (click)="store.flattenSpriteLayers()"
              >
                Combinar
              </button>
            }
          </div>
        </div>

        <div class="space-y-1">
          @if (floatingLayerPreview(); as fl) {
            <div class="flex items-center gap-1.5 p-1 rounded-md border border-emerald-400/70 bg-emerald-500/15">
              <div class="flex-1 min-w-0 flex items-center gap-2 text-left">
                <span class="w-7 h-7 shrink-0 rounded-sm checker-sm ring-1 ring-emerald-400/40 overflow-hidden flex items-center justify-center">
                  @if (fl.thumb) {
                    <img
                      [src]="fl.thumb"
                      [alt]="fl.fileName"
                      class="max-w-full max-h-full object-contain"
                    />
                  }
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[11px] font-medium text-emerald-100 truncate">
                    {{ fl.fileName }}
                  </span>
                  <span class="block text-[10px] text-emerald-300 truncate">
                    {{ fl.isReEdit ? 'Editando capa' : 'Nueva capa (sin aplicar)' }}
                  </span>
                </span>
              </div>
              <button
                type="button"
                class="w-6 h-6 shrink-0 flex items-center justify-center rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer"
                title="Guardar en su propia capa"
                (click)="store.applyImportLayer()"
              >
                <mat-icon class="!text-[14px] !w-3.5 !h-3.5">check</mat-icon>
              </button>
              <button
                type="button"
                class="w-6 h-6 shrink-0 flex items-center justify-center rounded hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 cursor-pointer"
                title="Cancelar cambios"
                (click)="store.cancelImportLayer()"
              >
                <mat-icon class="!text-[14px] !w-3.5 !h-3.5">close</mat-icon>
              </button>
            </div>
          }

          @for (row of layerRows(); track row.layer.id) {
            @if (store.importLayer()?.editingLayerId !== row.layer.id) {
              <div
                class="flex items-center gap-1.5 p-1 rounded-md border transition-colors"
                [class.border-emerald-500/45]="!store.importLayer() && store.activeLayer()?.id === row.layer.id && row.layer.kind === 'base'"
                [class.bg-emerald-500/10]="!store.importLayer() && store.activeLayer()?.id === row.layer.id && row.layer.kind === 'base'"
                [class.border-sky-400/50]="!store.importLayer() && store.activeLayer()?.id === row.layer.id && row.layer.kind === 'image'"
                [class.bg-sky-500/10]="!store.importLayer() && store.activeLayer()?.id === row.layer.id && row.layer.kind === 'image'"
                [class.border-white/[0.06]]="store.importLayer() || store.activeLayer()?.id !== row.layer.id"
                [class.bg-[#0E1014]/60]="store.importLayer() || store.activeLayer()?.id !== row.layer.id"
                [class.opacity-50]="!row.layer.visible"
              >
              <button
                type="button"
                class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                (click)="store.selectLayer(row.layer.id)"
                [title]="row.layer.name"
              >
                <span class="w-7 h-7 shrink-0 rounded-sm checker-sm ring-1 ring-white/10 overflow-hidden flex items-center justify-center">
                  @if (row.thumb) {
                    <img
                      [src]="row.thumb"
                      [alt]="row.layer.name"
                      class="max-w-full max-h-full object-contain"
                    />
                  }
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[11px] font-medium text-slate-200 truncate">
                    {{ row.layer.name }}
                  </span>
                  <span class="block text-[10px] text-slate-500 truncate">
                    {{ row.layer.kind === 'image' ? 'Imagen separada' : 'Base del sprite' }}
                  </span>
                </span>
              </button>

              @if (row.layer.kind === 'image') {
                <button
                  type="button"
                  class="w-6 h-6 shrink-0 flex items-center justify-center rounded hover:bg-white/10 text-sky-300 cursor-pointer"
                  title="Mover, escalar, rotar o quitar fondo de esta imagen"
                  (click)="store.editLayerTransform(row.layer.id)"
                >
                  <mat-icon class="!text-[14px] !w-3.5 !h-3.5">open_with</mat-icon>
                </button>
              }

              <button
                type="button"
                class="w-6 h-6 shrink-0 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 cursor-pointer"
                [title]="row.layer.visible ? 'Ocultar capa' : 'Mostrar capa'"
                (click)="store.toggleLayerVisibility(row.layer.id)"
              >
                <mat-icon class="!text-[14px] !w-3.5 !h-3.5">{{ row.layer.visible ? 'visibility' : 'visibility_off' }}</mat-icon>
              </button>

              @if (row.layer.kind === 'image') {
                <button
                  type="button"
                  class="w-6 h-6 shrink-0 flex items-center justify-center rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                  title="Eliminar esta capa (la original sigue intacta)"
                  (click)="store.deleteLayer(row.layer.id)"
                >
                  <mat-icon class="!text-[14px] !w-3.5 !h-3.5">delete</mat-icon>
                </button>
              }
              </div>
            }
          }
        </div>

        @if (!store.importLayer() && store.activeLayer(); as al) {
          @if (al.kind === 'image') {
            <label class="flex items-center gap-2 pt-1 text-[11px] text-slate-300">
              <span class="shrink-0">Opacidad</span>
              <input
                type="range"
                min="0"
                max="100"
                class="studio-range flex-1 min-w-0"
                [value]="al.opacity"
                (input)="onSelectedLayerOpacity(al.id, $event)"
              />
              <span class="font-mono tabular-nums w-8 text-right shrink-0">{{ al.opacity }}%</span>
            </label>
          }
        }
      </section>

      <!-- Color picker & swatches -->
      <section class="p-3.5 border-b border-white/[0.08] space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-xs font-semibold text-slate-200">Color</h2>
          <button
            type="button"
            class="flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer whitespace-nowrap"
            [class.border-emerald-400/50]="store.activeTool() === 'eyedropper'"
            [class.bg-emerald-500/15]="store.activeTool() === 'eyedropper'"
            [class.text-emerald-300]="store.activeTool() === 'eyedropper'"
            [class.border-white/12]="store.activeTool() !== 'eyedropper'"
            [class.text-slate-300]="store.activeTool() !== 'eyedropper'"
            title="Activar cuentagotas para capturar un color del sprite (I o Alt+clic)"
            (click)="store.activeTool.set('eyedropper')"
          >
            <mat-icon class="!text-[13px] !w-3.5 !h-3.5">colorize</mat-icon>
            <span>Capturar</span>
          </button>
        </div>

        <div class="flex items-center gap-1.5">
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
            class="flex-1 min-w-0 h-9 px-2.5 text-xs font-mono uppercase bg-[#0E1014] text-slate-100 border border-white/12 rounded-md outline-none focus:border-emerald-500/70"
            [value]="store.primaryColor()"
            (change)="onHexChange($event)"
          />
          <button
            type="button"
            class="w-9 h-9 shrink-0 flex items-center justify-center rounded-md border border-white/12 hover:bg-white/10 transition-colors cursor-pointer"
            [class.text-emerald-400]="copiedHex()"
            [class.border-emerald-500/40]="copiedHex()"
            [class.text-slate-300]="!copiedHex()"
            title="Copiar código HEX del color"
            (click)="copyActiveColor()"
          >
            <mat-icon class="!text-[16px] !w-4 !h-4">{{ copiedHex() ? 'check' : 'content_copy' }}</mat-icon>
          </button>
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
        <div class="mb-2">
          <h2 class="text-xs font-semibold text-slate-200">Acciones rápidas</h2>
          <p class="text-[10px] text-slate-400 truncate mt-0.5">
            Destino: {{ activeTargetLabel() }}
          </p>
        </div>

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
  readonly copiedHex = signal<boolean>(false);

  private readonly livePreviewRef = viewChild<ElementRef<HTMLCanvasElement>>('livePreview');
  private readonly atlasContextRef = viewChild<ElementRef<HTMLCanvasElement>>('atlasContext');

  readonly layerRows = computed<{ layer: SpriteLayer; thumb: string }[]>(() => {
    this.store.layersRevision();
    const layers = this.store.activeSpriteLayers();
    if (!this.isBrowser) {
      return layers.map((layer) => ({ layer, thumb: '' }));
    }
    return layers.map((layer) => ({
      layer,
      thumb: makeThumbnailUrl(layer.canvas, 28),
    }));
  });

  readonly floatingLayerPreview = computed<{ fileName: string; thumb: string; isReEdit: boolean } | null>(() => {
    const fl = this.store.importLayer();
    if (!fl) {
      return null;
    }
    return {
      fileName: fl.fileName,
      thumb: this.isBrowser ? makeThumbnailUrl(fl.canvas, 28) : '',
      isReEdit: Boolean(fl.editingLayerId),
    };
  });

  readonly totalLayerCount = computed<number>(() => {
    const count = this.layerRows().length;
    const fl = this.store.importLayer();
    if (fl && !fl.editingLayerId) {
      return count + 1;
    }
    return count;
  });

  readonly activeTargetLabel = computed<string>(() => {
    const floating = this.store.importLayer();
    if (floating) {
      return floating.fileName;
    }
    return this.store.activeLayer()?.name ?? 'Textura original';
  });

  constructor() {
    effect(() => {
      this.store.spriteRevision();
      this.store.layersRevision();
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

    const layer = this.store.importLayer();
    const src = this.store.compareOriginal()
      ? this.store.getActiveOriginalCanvas()
      : layer?.editingLayerId
        ? this.store.getCompositeCanvasWithoutLayer(layer.editingLayerId)
        : this.store.getActiveSpriteCanvas();
    if (!src) return;

    lp.width = src.width;
    lp.height = src.height;
    const ctx = lp.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, lp.width, lp.height);
      if (!layer || !layer.replaceBelow || this.store.compareOriginal()) {
        ctx.drawImage(src, 0, 0);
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

  onSelectedLayerOpacity(layerId: string, ev: Event): void {
    const val = Number((ev.target as HTMLInputElement).value);
    this.store.setLayerOpacity(layerId, val);
  }

  async copyActiveColor(): Promise<void> {
    const hex = this.store.primaryColor().toUpperCase();
    const ok = await this.store.copyColorToClipboard(hex);
    if (ok) {
      this.copiedHex.set(true);
      this.store.showToast(`Color copiado: ${hex}`, 'success');
      if (this.isBrowser) {
        window.setTimeout(() => this.copiedHex.set(false), 1600);
      }
    } else {
      this.store.showToast(`Código del color: ${hex}`, 'info');
    }
  }
}
