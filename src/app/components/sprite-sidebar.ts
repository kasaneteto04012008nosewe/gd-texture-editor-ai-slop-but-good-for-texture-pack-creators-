import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PackStore } from '../services/pack-store';

@Component({
  selector: 'app-sprite-sidebar',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'w-[272px] shrink-0 flex flex-col min-h-0 bg-[#15181F] border-r border-white/[0.08]',
  },
  template: `
    <!-- Sheet selector -->
    <div class="p-3 border-b border-white/[0.08] space-y-2.5 shrink-0">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium text-slate-300 truncate">{{ store.packName() }}</span>
        <span class="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">{{ store.sprites().length }}</span>
      </div>

      <label class="block">
        <span class="sr-only">Seleccionar gamesheet</span>
        <select
          class="w-full h-9 px-2.5 text-xs bg-[#0E1014] text-slate-100 border border-white/12 rounded-md outline-none focus:border-emerald-500/70 transition-colors cursor-pointer"
          [value]="store.activeSheetId()"
          (change)="onSheetChange($event)"
        >
          @for (sheet of store.sheets(); track sheet.id) {
            <option [value]="sheet.id">
              {{ sheet.name }} ({{ sheet.plist.frames.length }})
            </option>
          }
          @if (store.hasStandaloneImages()) {
            <option [value]="store.standaloneSheetId">
              Imágenes sueltas ({{ store.standaloneCount() }})
            </option>
          }
        </select>
      </label>

      <!-- Search input -->
      <div class="relative">
        <mat-icon class="!text-[16px] !w-4 !h-4 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
          search
        </mat-icon>
        <input
          type="text"
          placeholder="Buscar sprite..."
          class="w-full h-8 pl-8 pr-7 text-xs bg-[#0E1014] text-slate-100 placeholder:text-slate-500 border border-white/10 rounded-md outline-none focus:border-emerald-500/70 transition-colors"
          [value]="store.searchQuery()"
          (input)="onSearch($event)"
        />
        @if (store.searchQuery()) {
          <button
            type="button"
            class="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded hover:bg-white/10 text-slate-400 cursor-pointer"
            title="Limpiar búsqueda"
            (click)="store.searchQuery.set('')"
          >
            <mat-icon class="!text-[14px] !w-3.5 !h-3.5">close</mat-icon>
          </button>
        }
      </div>

      <!-- Segmented filter tabs -->
      <div class="grid grid-cols-2 gap-1 p-0.5 bg-[#0E1014] rounded-md border border-white/[0.06]">
        <button
          type="button"
          class="h-7 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer"
          [class.bg-[#1C2029]]="store.filterMode() === 'all'"
          [class.text-slate-100]="store.filterMode() === 'all'"
          [class.text-slate-400]="store.filterMode() !== 'all'"
          (click)="store.filterMode.set('all')"
        >
          Todos
        </button>
        <button
          type="button"
          class="h-7 text-[11px] font-medium rounded transition-colors whitespace-nowrap tabular-nums cursor-pointer"
          [class.bg-[#1C2029]]="store.filterMode() === 'modified'"
          [class.text-emerald-400]="store.filterMode() === 'modified'"
          [class.text-slate-400]="store.filterMode() !== 'modified'"
          (click)="store.filterMode.set('modified')"
        >
          Editados ({{ store.modifiedSpriteCount() }})
        </button>
      </div>
    </div>

    <!-- Scrollable sprite list -->
    <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
      @for (sprite of store.filteredSprites(); track sprite.id) {
        <button
          type="button"
          class="w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
          [class.bg-emerald-500/12]="sprite.id === store.activeSpriteId()"
          [class.hover:bg-white/[0.04]]="sprite.id !== store.activeSpriteId()"
          (click)="store.openSpriteInEditor(sprite.id)"
        >
          <div class="w-9 h-9 shrink-0 rounded checker-sm ring-1 ring-white/10 flex items-center justify-center overflow-hidden p-0.5">
            <img
              [src]="sprite.thumbnailUrl"
              [alt]="sprite.name"
              referrerpolicy="no-referrer"
              class="max-w-full max-h-full object-contain"
            />
          </div>
          <div class="min-w-0 flex-1">
            <div
              class="text-xs font-mono truncate"
              [class.text-emerald-300]="sprite.id === store.activeSpriteId()"
              [class.text-slate-200]="sprite.id !== store.activeSpriteId()"
            >
              {{ sprite.name }}
            </div>
            <div class="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
              <span>{{ sprite.width }}×{{ sprite.height }}</span>
              @if (sprite.frame?.rotated) {
                <span>·</span>
                <span>90°</span>
              }
              @if (sprite.modified) {
                <span>·</span>
                <span class="font-sans text-amber-400">Editado</span>
              }
            </div>
          </div>
        </button>
      } @empty {
        <div class="px-4 py-10 text-center">
          <p class="text-xs text-slate-400">No se encontraron sprites con ese filtro.</p>
        </div>
      }
    </div>

    <!-- Bottom action to swap pack -->
    <div class="p-3 border-t border-white/[0.08] shrink-0">
      <button
        type="button"
        class="w-full h-9 flex items-center justify-center gap-2 text-xs font-medium rounded-md border border-white/12 hover:bg-white/[0.06] text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
        (click)="openNewPack.emit()"
      >
        <mat-icon class="!text-[16px] !w-4 !h-4">folder_open</mat-icon>
        <span>Abrir otro ZIP</span>
      </button>
    </div>
  `,
})
export class SpriteSidebar {
  readonly store = inject(PackStore);
  readonly openNewPack = output<void>();

  onSheetChange(ev: Event): void {
    const id = (ev.target as HTMLSelectElement).value;
    this.store.selectSheet(id);
  }

  onSearch(ev: Event): void {
    const val = (ev.target as HTMLInputElement).value;
    this.store.searchQuery.set(val);
  }
}
