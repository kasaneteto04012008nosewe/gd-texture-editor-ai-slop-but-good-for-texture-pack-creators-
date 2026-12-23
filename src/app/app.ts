import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PackStore } from './services/pack-store';
import { ToolId, WorkspaceView } from './models/texture-pack';
import { SpriteSidebar } from './components/sprite-sidebar';
import { ToolOptions } from './components/tool-options';
import { SpriteCanvas } from './components/sprite-canvas';
import { PreviewInspector } from './components/preview-inspector';
import { AtlasViewer } from './components/atlas-viewer';
import { FilesPanel } from './components/files-panel';

interface ToolButtonDef {
  id: ToolId;
  icon: string;
  label: string;
  shortcut: string;
}

@Component({
  selector: 'app-root',
  imports: [
    MatIconModule,
    SpriteSidebar,
    ToolOptions,
    SpriteCanvas,
    PreviewInspector,
    AtlasViewer,
    FilesPanel,
  ],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'flex flex-col h-screen w-screen overflow-hidden bg-[#0E1014] text-slate-100',
  },
})
export class App {
  readonly store = inject(PackStore);

  private readonly zipInputRef = viewChild<ElementRef<HTMLInputElement>>('zipInput');
  private readonly imageInputRef = viewChild<ElementRef<HTMLInputElement>>('imageInput');

  readonly isDraggingZip = signal<boolean>(false);
  readonly showExportModal = signal<boolean>(false);
  readonly exportFileName = signal<string>('');

  readonly navViews: { id: WorkspaceView; label: string }[] = [
    { id: 'editor', label: 'Editor' },
    { id: 'atlas', label: 'Atlas' },
    { id: 'files', label: 'Archivos' },
  ];

  readonly tools: ToolButtonDef[] = [
    { id: 'brush', icon: 'brush', label: 'Pincel', shortcut: 'B' },
    { id: 'eraser', icon: 'cleaning_services', label: 'Borrador', shortcut: 'E' },
    { id: 'rect-erase', icon: 'crop_free', label: 'Borrar área', shortcut: 'X' },
    { id: 'remove-bg', icon: 'format_color_reset', label: 'Quitar fondo (borrar color)', shortcut: 'W' },
    { id: 'fill', icon: 'format_color_fill', label: 'Rellenar / borrar fondo', shortcut: 'G' },
    { id: 'eyedropper', icon: 'colorize', label: 'Cuentagotas', shortcut: 'I' },
    { id: 'pixelate', icon: 'grain', label: 'Pixelear', shortcut: 'P' },
    { id: 'blur', icon: 'blur_on', label: 'Difuminar', shortcut: 'U' },
    { id: 'pan', icon: 'pan_tool', label: 'Mover vista', shortcut: 'H' },
  ];

  selectTool(id: ToolId): void {
    this.store.activeTool.set(id);
    const layer = this.store.importLayer();
    if (!layer) {
      return;
    }
    if (id === 'remove-bg' || (id === 'fill' && this.store.toolOptions().fillMode === 'erase')) {
      this.store.updateImportLayer({ mode: 'erase-bg' });
    } else if (id === 'eraser') {
      this.store.updateImportLayer({ mode: 'erase-brush' });
    } else if (id === 'pan') {
      this.store.updateImportLayer({ mode: 'move' });
    }
  }

  triggerZipPicker(): void {
    this.zipInputRef()?.nativeElement.click();
  }

  triggerImageImport(): void {
    if (!this.store.activeSprite()) {
      this.store.showToast('Selecciona un sprite primero.', 'info');
      return;
    }
    this.imageInputRef()?.nativeElement.click();
  }

  onZipFileSelected(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void this.store.loadUploadedFiles(input.files);
      input.value = '';
    }
  }

  onImportImageSelected(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void this.store.importImageFile(input.files[0]);
      input.value = '';
    }
  }

  onLandingDragOver(ev: DragEvent): void {
    ev.preventDefault();
    this.isDraggingZip.set(true);
  }

  onLandingDragLeave(): void {
    this.isDraggingZip.set(false);
  }

  onLandingDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.isDraggingZip.set(false);
    const files = ev.dataTransfer?.files;
    if (files && files.length > 0) {
      void this.store.loadUploadedFiles(files);
    }
  }

  openExportDialog(): void {
    this.exportFileName.set(`${this.store.packName() || 'gd-texture-pack'}-editado`);
    this.showExportModal.set(true);
  }

  closeExportDialog(): void {
    this.showExportModal.set(false);
  }

  onExportNameInput(ev: Event): void {
    this.exportFileName.set((ev.target as HTMLInputElement).value);
  }

  async confirmExport(): Promise<void> {
    await this.store.exportZip(this.exportFileName());
    this.showExportModal.set(false);
  }
}
