import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PackStore } from '../services/pack-store';
import { PackFileEntry } from '../models/texture-pack';

@Component({
  selector: 'app-files-panel',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#0E1014]',
  },
  template: `
    <div class="p-6 max-w-5xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-5">
      <div class="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-4 shrink-0">
        <div>
          <h1 class="text-lg font-semibold text-slate-100">Archivos del ZIP</h1>
          <p class="text-xs text-slate-400 mt-1">
            Todos los archivos <span class="font-mono text-slate-300">.plist</span>, configuraciones y recursos extra se conservan intactos al exportar.
          </p>
        </div>
        <div class="text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
          {{ store.files().length }} archivos · {{ store.modifiedFileCount() }} modificados
        </div>
      </div>

      <div class="flex-1 min-h-0 overflow-y-auto border border-white/[0.08] rounded-lg bg-[#15181F]">
        <table class="w-full text-left border-collapse">
          <thead class="sticky top-0 bg-[#1A1E27] border-b border-white/[0.08] text-[11px] font-medium text-slate-400">
            <tr>
              <th class="py-2.5 px-4">Ruta en el ZIP</th>
              <th class="py-2.5 px-3">Tipo</th>
              <th class="py-2.5 px-3 text-right">Dimensiones</th>
              <th class="py-2.5 px-3 text-right">Tamaño</th>
              <th class="py-2.5 px-3">Estado</th>
              <th class="py-2.5 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-white/[0.05] text-xs">
            @for (file of store.files(); track file.path) {
              <tr class="hover:bg-white/[0.03] transition-colors">
                <td class="py-2.5 px-4 font-mono text-slate-200 max-w-[320px] truncate" [title]="file.path">
                  {{ file.path }}
                </td>
                <td class="py-2.5 px-3 text-slate-400 whitespace-nowrap">{{ kindLabel(file.kind) }}</td>
                <td class="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                  @if (file.width && file.height) {
                    {{ file.width }}×{{ file.height }}
                  } @else {
                    —
                  }
                </td>
                <td class="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                  {{ formatBytes(file.sizeBytes) }}
                </td>
                <td class="py-2.5 px-3 whitespace-nowrap">
                  @if (file.modified) {
                    <span class="text-amber-400 font-medium">Modificado</span>
                  } @else {
                    <span class="text-slate-500">Original</span>
                  }
                </td>
                <td class="py-2.5 px-4 text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">
                    @if (file.kind === 'sheet-png') {
                      <button
                        type="button"
                        class="px-2 py-1 text-[11px] rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
                        (click)="openSheetAtlas(file.path)"
                      >
                        Ver atlas
                      </button>
                    }
                    @if (file.kind === 'image') {
                      <button
                        type="button"
                        class="px-2 py-1 text-[11px] rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
                        (click)="openStandalone(file.path)"
                      >
                        Editar
                      </button>
                    }
                    @if (file.kind === 'plist' || file.fileName.endsWith('.json') || file.fileName.endsWith('.txt')) {
                      <button
                        type="button"
                        class="px-2 py-1 text-[11px] rounded border border-white/12 hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
                        (click)="store.openTextFilePreview(file.path)"
                      >
                        Ver código
                      </button>
                    }
                    <button
                      type="button"
                      class="w-7 h-7 inline-flex items-center justify-center rounded hover:bg-white/10 text-slate-300 transition-colors cursor-pointer"
                      title="Descargar archivo"
                      (click)="store.downloadPackFile(file.path)"
                    >
                      <mat-icon class="!text-[16px] !w-4 !h-4">download</mat-icon>
                    </button>
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>

    <!-- Plist / text preview modal -->
    @if (store.previewFileModal(); as modal) {
      <div
        class="fixed inset-0 z-50 flex items-center justify-center p-6"
        role="dialog"
        aria-modal="true"
        aria-label="Vista previa de archivo"
      >
        <button
          type="button"
          class="absolute inset-0 bg-black/70 backdrop-blur-xs border-0 cursor-default"
          aria-label="Cerrar vista previa"
          (click)="store.closeTextFilePreview()"
        ></button>
        <div
          class="relative z-10 w-full max-w-3xl max-h-[82vh] flex flex-col bg-[#15181F] border border-white/15 rounded-xl shadow-xl overflow-hidden"
        >
          <div class="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
            <span class="text-xs font-mono text-slate-200 truncate">{{ modal.path }}</span>
            <button
              type="button"
              class="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-slate-300 cursor-pointer"
              (click)="store.closeTextFilePreview()"
            >
              <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">close</mat-icon>
            </button>
          </div>
          <pre class="flex-1 min-h-0 overflow-auto p-4 text-[11px] leading-relaxed font-mono text-slate-300 bg-[#0E1014] m-0">{{ modal.content }}</pre>
        </div>
      </div>
    }
  `,
})
export class FilesPanel {
  readonly store = inject(PackStore);

  kindLabel(kind: PackFileEntry['kind']): string {
    switch (kind) {
      case 'sheet-png':
        return 'Gamesheet PNG';
      case 'plist':
        return 'Mapa .plist';
      case 'image':
        return 'Imagen suelta';
      default:
        return 'Recurso';
    }
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  openSheetAtlas(path: string): void {
    const sh = this.store.sheets().find((s) => s.pngPath === path);
    if (sh) {
      this.store.activeSheetId.set(sh.id);
      this.store.activeView.set('atlas');
    }
  }

  openStandalone(path: string): void {
    this.store.openSpriteInEditor(`${this.store.standaloneSheetId}::${path}`);
  }
}
