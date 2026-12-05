import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ElementType } from '../types/canvas';
import { PrimaryMenubarRow, toolbarBridge, type CanvasTool } from './TopToolbars';

export interface ToolbarCallbacks {
  onToolSelect: (tool: CanvasTool) => void;
  onAddElement: (type: ElementType, color: string) => void;
  onColorChange: (color: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onDuplicateSelected?: () => void;
  onGroupSelected?: () => void;
  onUngroupSelected?: () => void;
  onAlign?: (alignment: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => void;
  onDistribute?: (direction: 'horizontal' | 'vertical') => void;
  onBringToFront?: () => void;
  onSendToBack?: () => void;
  onLockToggle?: () => void;
  onToggleSnapGrid?: () => boolean;
  onToggleLayers?: () => void;
  onToggleAi?: () => void;
  onToggleComments?: () => void;
  onToggleVoting?: () => void;
  onToggleTasks?: () => void;
  onToggleTimeline?: () => void;
  onToggleNotifications?: () => void;
  onStartPresentation?: () => void;
  onSpawn500: (count: number) => void;
  onSimulate1000Workers?: () => void;
  onClearBoard: () => void;
  onToggleDualClient: () => void;
  onResetView: () => void;
  onToggleDebugger?: () => void;
  onFitContent?: () => void;
  onToggleMinimap?: () => void;
  onExportPNG?: () => void;
  onExportSVG?: () => void;
  onExportPDF?: () => void;
  onExportMarkdown?: () => void;
  onExportJSON?: () => void;
  onExportCSV?: () => void;
  onImportJSON?: () => void;
  onTakeSnapshot?: () => void;
  onShare?: () => void;
  onInstallApp?: () => void;
  onToggleTheme?: () => void;
  onBackToDashboard?: () => void;
}

export class CollaborativeToolbar {
  private container: HTMLElement;
  private root: Root | null = null;

  constructor(container: HTMLElement, callbacks: ToolbarCallbacks) {
    this.container = container;
    toolbarBridge.setState({ primaryCallbacks: callbacks });
    this.render();
  }

  public setTool(tool: CanvasTool): void {
    toolbarBridge.setState({ currentTool: tool });
  }

  public setColor(color: string): void {
    toolbarBridge.setState({ currentColor: color });
  }

  public setDualMode(active: boolean): void {
    toolbarBridge.setState({ dualMode: active });
  }

  public updateSelectionState(hasSelection: boolean, selectionCount: number): void {
    toolbarBridge.setState({ hasSelection, selectionCount });
  }

  private render(): void {
    if (!this.root) {
      this.root = createRoot(this.container);
    }
    this.root.render(React.createElement(PrimaryMenubarRow));
  }
}
