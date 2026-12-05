import './styles/obsidian.css';
import './styles/landing.css';
import './styles/dashboard.css';
import './styles/launchReel.css';
import './styles/menubar.css';
import { CRDTStore } from './store/crdt';
import { CanvasEngine } from './canvas/controller';
import { CollaborativeToolbar } from './components/toolbar';
import { TelemetryHUD } from './components/telemetry';
import { SyncDebuggerDrawer } from './components/syncDebugger';
import { WorkflowEngine } from './workflow/engine';
import { WorkflowGenerator } from './workflow/generator';
import { WorkflowUi } from './components/workflowUi';
import { CollaborationUi } from './components/collaborationUi';
import { LayersPanel } from './components/layersPanel';
import { PresentationMode } from './components/presentationMode';
import { AIAssistant } from './ai/assistant';
import { AiDrawer } from './components/aiDrawer';
import { ExportImportManager } from './utils/exportImport';
import { LandingPage } from './components/landingPage';
import { DashboardView } from './components/dashboard';
import { LaunchReel } from './components/launchReel';
import { initTheme, toggleTheme } from './utils/theme';
import { escapeHtml, sanitizeImageDataUrl } from './utils/sanitize';
import { ensureAuthSession, updateServerDisplayName } from './utils/authClient';
import QRCode from 'qrcode';
import type { ElementType, UserPresence } from './types/canvas';

interface AppInstance {
  store: CRDTStore;
  engine: CanvasEngine;
  toolbar: CollaborativeToolbar;
  hud: TelemetryHUD;
  container: HTMLElement;
  textEditorOverlay: HTMLTextAreaElement;
  activeEditingId: string | null;
}

class CollaborativeCanvasApp {
  private primaryApp!: AppInstance;
  private secondaryApp: AppInstance | null = null;
  private syncDrawer!: SyncDebuggerDrawer;
  private workflowEngine: WorkflowEngine;
  private workflowGenerator: WorkflowGenerator;
  private workflowUi!: WorkflowUi;
  private collabUi!: CollaborationUi;
  private layersPanel!: LayersPanel;
  private presentationMode!: PresentationMode;
  private aiAssistant!: AIAssistant;
  private aiDrawer!: AiDrawer;

  private isDualMode = false;
  private activeClient: 'primary' | 'secondary' = 'primary';
  private spawnCounter = 0;
  private deferredPwaPrompt: any = null;
  private canvasInitialized = false;
  private landingPage: LandingPage | null = null;
  private dashboardView: DashboardView | null = null;
  private launchReel: LaunchReel | null = null;
  private reelCleanupTimerId: number | null = null;

  // Merged peer presence maps (WebSocket + Dual Mode + 1,000-worker simulation)
  private primaryWsPeers = new Map<number, UserPresence>();
  private secondaryWsPeers = new Map<number, UserPresence>();
  private dualPeerForPrimary: UserPresence | null = null;
  private dualPeerForSecondary: UserPresence | null = null;

  // 1,000-worker live simulation state
  private workerSimActive = false;
  private workerSimRafId: number | null = null;
  private workerSimLastCrdtTick = 0;
  private simWorkers: Array<{ id: number; name: string; color: string; x: number; y: number; vx: number; vy: number }> = [];
  private simElementIds: string[] = [];

  constructor() {
    initTheme();
    this.workflowEngine = new WorkflowEngine();
    this.workflowGenerator = new WorkflowGenerator();
    this.setupPwaInstall();
    void ensureAuthSession();

    const params = new URLSearchParams(window.location.search);
    if (params.has('room')) {
      this.showView('canvas');
    } else if (window.location.hash === '#dashboard') {
      this.showView('dashboard');
    } else {
      this.showView('landing');
      this.playLaunchReel();
    }
  }

  private playLaunchReel(): void {
    const container = document.getElementById('launchReelContainer');
    if (!container) return;

    if (this.reelCleanupTimerId !== null) {
      window.clearTimeout(this.reelCleanupTimerId);
      this.reelCleanupTimerId = null;
    }

    const landingEl = document.getElementById('landingView');
    const landingRoot = landingEl?.querySelector('.landing-root') as HTMLElement | null;
    if (landingRoot) {
      landingRoot.scrollTop = 0;
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (landingEl && !reducedMotion) {
      landingEl.classList.remove('page-transition-enter', 'is-reel-entering', 'is-quick-enter');
      landingEl.classList.add('is-reel-staged');
    }

    this.launchReel = new LaunchReel(container, {
      onTransitionStart: (skipped) => {
        if (!landingEl) return;
        if (this.reelCleanupTimerId !== null) {
          window.clearTimeout(this.reelCleanupTimerId);
          this.reelCleanupTimerId = null;
        }
        landingEl.classList.remove('is-reel-staged', 'is-reel-entering', 'is-quick-enter', 'page-transition-enter');
        if (reducedMotion) return;
        void landingEl.offsetWidth;
        landingEl.classList.add('is-reel-entering');
        if (skipped) {
          landingEl.classList.add('is-quick-enter');
        }
      },
      onComplete: () => {
        if (!landingEl) return;
        landingEl.classList.remove('is-reel-staged');
        this.reelCleanupTimerId = window.setTimeout(() => {
          this.reelCleanupTimerId = null;
          if (!landingEl.classList.contains('is-reel-staged')) {
            landingEl.classList.remove('is-reel-entering', 'is-quick-enter');
          }
        }, 1100);
      }
    });
    this.launchReel.start();
  }

  private showView(view: 'landing' | 'dashboard' | 'canvas', roomId?: string, templateKey?: string): void {
    const landingEl = document.getElementById('landingView');
    const dashEl = document.getElementById('dashboardView');
    const canvasEl = document.getElementById('canvasView');
    if (!landingEl || !dashEl || !canvasEl) return;

    if (view !== 'landing') {
      landingEl.classList.remove('is-reel-staged', 'is-reel-entering', 'is-quick-enter');
    }

    landingEl.style.display = view === 'landing' ? 'block' : 'none';
    dashEl.style.display = view === 'dashboard' ? 'block' : 'none';
    canvasEl.style.display = view === 'canvas' ? 'flex' : 'none';

    const activeEl = view === 'landing' ? landingEl : view === 'dashboard' ? dashEl : canvasEl;
    activeEl.classList.remove('page-transition-enter');
    void activeEl.offsetWidth;
    activeEl.classList.add('page-transition-enter');

    if (view === 'landing') {
      if (!this.landingPage) {
        this.landingPage = new LandingPage(landingEl, {
          onCreateWorkspace: () => this.showView('dashboard'),
          onOpenDashboard: () => this.showView('dashboard'),
          onOpenTemplate: (tplKey) => {
            const slug = `board-${Math.random().toString(36).slice(2, 7)}`;
            this.showView('canvas', slug, tplKey);
          },
          onReplayIntro: () => this.playLaunchReel()
        });
      }
    } else if (view === 'dashboard') {
      window.location.hash = '#dashboard';
      if (!this.dashboardView) {
        this.dashboardView = new DashboardView(dashEl, {
          onOpenBoard: (id, tplKey) => this.showView('canvas', id, tplKey),
          onGoLanding: () => {
            history.replaceState(null, '', window.location.pathname);
            this.showView('landing');
          }
        });
      } else {
        this.dashboardView.render();
      }
    } else if (view === 'canvas') {
      if (roomId) {
        const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
        const normalizedRoom = roomId.startsWith('board-v1-') ? roomId : `board-v1-${roomId}`;
        if (this.canvasInitialized && this.primaryApp && this.primaryApp.store.roomName !== normalizedRoom) {
          window.location.href = nextUrl;
          return;
        }
        history.replaceState(null, '', nextUrl);
      }
      if (!this.canvasInitialized) {
        this.canvasInitialized = true;
        this.initPrimaryClient();
        this.setupGlobalShortcuts();
      }
      if (templateKey && this.primaryApp) {
        this.workflowGenerator.generate(templateKey, this.primaryApp.store);
        this.primaryApp.engine.fitToContent();
      }
    }
  }

  private syncMergedPeers(target: 'primary' | 'secondary'): void {
    const app = target === 'primary' ? this.primaryApp : this.secondaryApp;
    if (!app) return;
    const base = target === 'primary' ? this.primaryWsPeers : this.secondaryWsPeers;
    const merged = new Map<number, UserPresence>(base);

    if (target === 'primary' && this.isDualMode && this.dualPeerForPrimary) {
      merged.set(1002, this.dualPeerForPrimary);
    }
    if (target === 'secondary' && this.isDualMode && this.dualPeerForSecondary) {
      merged.set(1001, this.dualPeerForSecondary);
    }

    if (target === 'primary' && this.workerSimActive) {
      for (const w of this.simWorkers) {
        merged.set(w.id, {
          name: w.name,
          color: w.color,
          cursor: { x: Math.round(w.x), y: Math.round(w.y) },
          selectedIds: []
        });
      }
    }

    app.engine.setPeers(merged);
  }

  private setupPwaInstall(): void {
    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      this.deferredPwaPrompt = e;
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        window.location.reload();
      });
    }
  }

  private initPrimaryClient(): void {
    const mainContainer = document.getElementById('primaryCanvasContainer')!;
    const toolbarContainer = document.getElementById('primaryToolbarContainer')!;
    const hudContainer = document.getElementById('primaryHudContainer')!;
    const textEditor = document.getElementById('textEditorOverlay') as HTMLTextAreaElement;

    // Parse room name & distinct collaborator identity
    const urlParams = new URLSearchParams(window.location.search);
    const roomParam = urlParams.get('room') || 'hackathon';
    const roleParam = urlParams.get('role') || 'editor';
    const isReadOnlyViewer = roleParam === 'viewer';
    const storedUser = localStorage.getItem('obsidian-studio-user');
    const userNameParam =
      urlParams.get('user') || storedUser || `User-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    if (!storedUser && !urlParams.get('user')) {
      localStorage.setItem('obsidian-studio-user', userNameParam);
    }

    const palette = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
    const colorHash = userNameParam.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const userColor = palette[colorHash % palette.length];

    const primaryNameEl = document.querySelector('#primaryClientPanel .user-name');
    const primaryAvatarEl = document.querySelector('#primaryClientPanel .user-avatar') as HTMLElement | null;
    const primaryOriginEl = document.querySelector('#primaryClientPanel .client-origin-pill');
    if (primaryNameEl) primaryNameEl.textContent = userNameParam;
    if (primaryAvatarEl) {
      primaryAvatarEl.textContent = userNameParam[0]?.toUpperCase() || 'U';
      primaryAvatarEl.style.background = userColor;
    }
    if (primaryOriginEl && isReadOnlyViewer) {
      primaryOriginEl.textContent = 'Read-Only Viewer';
    }

    const store = new CRDTStore({
      roomName: roomParam,
      userName: userNameParam,
      userColor,
      role: roleParam,
      authToken: urlParams.get('token') || '',
      onAuthError: (_code, reason) => {
        this.showToast(`Room access denied: ${reason || 'Invalid or expired invite token'}`, 'danger');
      },
      enableWebrtc: false
    });

    const engine = new CanvasEngine({
      onElementMoved: (id, x, y) => {
        store.updateElementPosition(id, x, y);
      },
      onElementsMoved: (ids, dx, dy) => {
        store.moveElements(ids, dx, dy);
      },
      onElementsMovedBatch: (updates) => {
        store.updateElementsPositions(updates);
      },
      onElementResized: (id, x, y, width, height) => {
        store.updateElement(id, { x, y, width, height });
      },
      onElementRotated: (id, rotation) => {
        store.updateElement(id, { rotation });
      },
      onDragStart: () => store.stopCapturing(),
      onDragEnd: () => store.stopCapturing(),
      onRequestEdit: (id) => this.openTextEditor(this.primaryApp, id),
      onResolveConflict: (id, keepOther) => {
        store.resolveConflict(id, keepOther);
        this.showToast(keepOther ? 'Restored local alternative value' : 'Kept merged value', 'info');
      },
      onStatsUpdate: (stats) => {
        this.primaryApp?.hud.setStats(stats);
      },
      onFrameTick: (drawTimeMs) => {
        this.primaryApp?.hud.setDrawTimeMs(drawTimeMs);
      },
      onCursorMove: (x, y, sel) => {
        store.updateCursor(x, y, sel);
        if (this.isDualMode && this.secondaryApp) {
          this.dualPeerForSecondary = {
            name: userNameParam,
            color: '#3b82f6',
            cursor: { x: Math.round(x), y: Math.round(y) },
            selectedIds: sel
          };
          this.syncMergedPeers('secondary');
        }
      },
      onCreateConnector: (fromId, toId) => {
        store.createElement('connector', 0, 0, '', '#60a5fa', 0, 0, fromId, toId);
        engine.setTool('select');
        this.primaryApp?.toolbar.setTool('select');
      },
      onSelectionChange: (selectedIds) => {
        this.primaryApp?.toolbar.updateSelectionState(selectedIds.length > 0, selectedIds.length);
        this.collabUi?.setActiveElement(selectedIds[0] || null);
      }
    });

    const primaryPane = document.getElementById('primaryClientPanel');
    primaryPane?.addEventListener('pointerenter', () => { this.activeClient = 'primary'; });
    primaryPane?.addEventListener('pointerdown', () => { this.activeClient = 'primary'; });

    this.syncDrawer = new SyncDebuggerDrawer(store);
    this.collabUi = new CollaborationUi(store, {
      onSelectElement: (id) => engine.setSelectedId(id),
      onFocusCamera: (x, y) => engine.setCamera(x, y, engine.getCamera().zoom)
    });
    this.layersPanel = new LayersPanel(store, {
      onSelectElement: (id) => engine.setSelectedId(id),
      onFocusElement: (id) => engine.fitToContent([id])
    });
    this.presentationMode = new PresentationMode(engine, store);
    this.aiAssistant = new AIAssistant(store);
    this.aiDrawer = new AiDrawer(store, this.aiAssistant, {
      onShowToast: (msg, type) => this.showToast(msg, type),
      onGenerateWorkflow: async (prompt) => {
        this.showToast('Generating AI workflow on canvas...', 'info');
        const template = await this.aiAssistant.generateWorkflowFromAI(prompt);
        const ids = this.workflowGenerator.generateFromPrompt(prompt, store, template);
        engine.fitToContent(ids);
        this.showToast(`Generated workflow with ${ids.length} elements!`, 'success');
      }
    });

    const toolbar = new CollaborativeToolbar(toolbarContainer, {
      onToolSelect: (tool) => engine.setTool(tool),
      onAddElement: (type, color) => this.handleAddElement(store, engine, type, color),
      onColorChange: (color) => {
        const selIds = engine.getSelectedIds();
        selIds.forEach((id) => store.updateElementColor(id, color));
      },
      onUndo: () => store.undo(),
      onRedo: () => store.redo(),
      onDeleteSelected: () => {
        const selIds = engine.getSelectedIds();
        if (selIds.length > 0) {
          store.deleteElements(selIds);
          engine.setSelectedIds([]);
        }
      },
      onDuplicateSelected: () => {
        const selIds = engine.getSelectedIds();
        if (selIds.length > 0) {
          const newIds = store.duplicateElements(selIds);
          engine.setSelectedIds(newIds);
          this.showToast(`Duplicated ${newIds.length} element(s)`, 'success');
        }
      },
      onGroupSelected: () => {
        const selIds = engine.getSelectedIds();
        if (selIds.length > 1) {
          const gid = store.groupElements(selIds);
          this.showToast(`Grouped ${selIds.length} items (ID: ${gid.slice(0, 8)})`, 'success');
        }
      },
      onUngroupSelected: () => {
        const selId = engine.getSelectedId();
        if (selId) {
          const el = store.getAllElements().get(selId);
          if (el?.groupId) {
            store.ungroupElements(el.groupId);
            this.showToast('Elements ungrouped', 'info');
          }
        }
      },
      onAlign: (alignment) => {
        const selIds = engine.getSelectedIds();
        if (selIds.length > 1) {
          store.alignElements(selIds, alignment);
          this.showToast(`Aligned ${alignment}`, 'info');
        }
      },
      onDistribute: (dir) => {
        const selIds = engine.getSelectedIds();
        if (selIds.length > 2) {
          store.distributeElements(selIds, dir);
          this.showToast(`Distributed ${dir}`, 'info');
        }
      },
      onBringToFront: () => {
        const selId = engine.getSelectedId();
        if (selId) store.bringToFront(selId);
      },
      onSendToBack: () => {
        const selId = engine.getSelectedId();
        if (selId) store.sendToBack(selId);
      },
      onLockToggle: () => {
        const selIds = engine.getSelectedIds();
        if (selIds.length === 0) return;
        const elements = store.getAllElements();
        const firstEl = elements.get(selIds[0]);
        const nextLocked = !firstEl?.locked;
        store.transact(() => {
          selIds.forEach((id) => store.updateElement(id, { locked: nextLocked }));
        });
        this.showToast(nextLocked ? `Locked ${selIds.length} element(s)` : `Unlocked ${selIds.length} element(s)`, 'info');
      },
      onToggleSnapGrid: () => {
        const on = engine.toggleSnapToGrid();
        this.showToast(on ? 'Snap to Grid: ON (20px)' : 'Snap to Grid: OFF', 'info');
        return on;
      },
      onToggleLayers: () => this.layersPanel.toggle(),
      onToggleAi: () => this.aiDrawer.toggle(),
      onToggleComments: () => this.collabUi.togglePanel('comments'),
      onToggleVoting: () => this.collabUi.togglePanel('voting'),
      onToggleTasks: () => this.collabUi.togglePanel('tasks'),
      onToggleTimeline: () => this.collabUi.togglePanel('timeline'),
      onStartPresentation: () => this.presentationMode.startPresentation(),
      onSpawn500: (count) => {
        const cam = engine.getCamera();
        store.spawnStressTest(count, cam.x, cam.y);
      },
      onSimulate1000Workers: () => this.toggle1000WorkersSimulation(),
      onClearBoard: () => {
        store.clearAll();
        engine.setSelectedIds([]);
        toolbar.updateSelectionState(false, 0);
      },
      onToggleDualClient: () => this.toggleDualMode(),
      onResetView: () => engine.setCamera(0, 0, 1.0),
      onToggleDebugger: () => this.syncDrawer.toggle(),
      onFitContent: () => engine.fitToContent(),
      onToggleMinimap: () => {
        const on = engine.toggleMinimap();
        this.showToast(on ? 'Minimap Enabled' : 'Minimap Hidden', 'info');
      },
      onExportPNG: async () => {
        const url = await engine.exportToPNG();
        const a = document.createElement('a');
        a.href = url;
        a.download = `canvas_export_${Date.now()}.png`;
        a.click();
        this.showToast('Canvas Exported to PNG', 'success');
      },
      onExportSVG: () => {
        const svg = ExportImportManager.exportToSVG(Array.from(store.getAllElements().values()));
        ExportImportManager.triggerDownload(svg, `canvas_vector_${Date.now()}.svg`, 'image/svg+xml');
        this.showToast('Canvas Exported to SVG Vector', 'success');
      },
      onExportPDF: () => {
        window.print();
      },
      onExportMarkdown: () => {
        const md = store.exportToMarkdown();
        ExportImportManager.triggerDownload(md, `canvas_notes_${Date.now()}.md`, 'text/markdown');
        this.showToast('Notes Exported to Markdown', 'success');
      },
      onExportJSON: () => {
        const json = ExportImportManager.exportToJSON(store);
        ExportImportManager.triggerDownload(json, `canvas_board_${Date.now()}.json`, 'application/json');
        this.showToast('Board Exported to JSON', 'success');
      },
      onExportCSV: () => {
        const csv = ExportImportManager.exportTasksToCSV(Array.from(store.getAllElements().values()));
        ExportImportManager.triggerDownload(csv, `canvas_tasks_${Date.now()}.csv`, 'text/csv');
        this.showToast('Tasks Exported to CSV', 'success');
      },
      onImportJSON: () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.onchange = (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (file) {
            const reader = new FileReader();
            reader.onload = (loadEvt) => {
              const content = loadEvt.target?.result as string;
              if (content) {
                const res = ExportImportManager.importFromJSON(content, store, false);
                if (res.success) {
                  this.showToast(`Imported ${res.importedCount} elements onto canvas!`, 'success');
                } else {
                  this.showToast(`Import error: ${res.error}`, 'danger');
                }
              }
            };
            reader.readAsText(file);
          }
        };
        input.click();
      },
      onShare: () => {
        void this.openShareModal();
      },
      onBackToDashboard: () => {
        this.showView('dashboard');
      },
      onToggleTheme: () => {
        const next = toggleTheme();
        this.showToast(`Switched to ${next === 'dark' ? 'Obsidian Dark' : 'Studio Light'} mode`, 'info');
      },
      onInstallApp: () => {
        if (this.deferredPwaPrompt) {
          this.deferredPwaPrompt.prompt();
          this.deferredPwaPrompt.userChoice.then((choice: any) => {
            if (choice.outcome === 'accepted') {
              this.showToast('CollabCanvas installed as native app!', 'success');
            }
            this.deferredPwaPrompt = null;
          });
        } else {
          this.showToast('App is ready! Use your browser address bar icon or Menu to install.', 'info');
        }
      }
    });

    // Workflow Engine & UI Subsystem
    this.workflowUi = new WorkflowUi(
      this.workflowEngine,
      this.workflowGenerator,
      {
        onRunSimulation: async (mode) => {
          this.showToast(
            `Starting ${mode === 'dry-run' ? 'Dry-Run Simulation' : 'Live Run'} across DAG nodes...`,
            'info'
          );
          const elements = Array.from(store.getAllElements().values());
          const result = await this.workflowEngine.runSimulation(mode, elements, (elId, status) => {
            const color = status === 'completed' ? '#34d399' : status === 'failed' ? '#ef4444' : '#60a5fa';
            store.updateElementColor(elId, color);
          });

          this.workflowUi.setExecutionResult(result);

          if (result.success) {
            this.showToast(`Execution succeeded! ${result.stepsCompleted}/${result.totalSteps} steps completed.`, 'success');
          } else {
            this.showToast(`Step failed: ${result.error}. Routed to Dead-Letter Inbox.`, 'danger');
            this.workflowUi.updateDlqBadge();
          }
        },
        onToggleChaos: (enabled) => {
          this.showToast(`Chaos Fault Injection: ${enabled ? 'ENABLED' : 'DISABLED'}`, enabled ? 'danger' : 'info');
        },
        onReplayDlq: async (dlqId) => {
          this.showToast('Replaying failed execution step with real backend retry...', 'info');
          const outcome = await this.workflowEngine.replayDeadLetter(dlqId, (elId, status) => {
            const color = status === 'completed' ? '#34d399' : '#ef4444';
            store.updateElementColor(elId, color);
          });
          if (outcome.success) {
            this.showToast('Dead-letter action replayed and recovered successfully!', 'success');
          } else {
            this.showToast(`Replay failed: ${outcome.error}`, 'danger');
          }
          this.workflowUi.updateDlqBadge();
          return outcome.success;
        },
        onGenerateTemplate: (key) => {
          this.workflowGenerator.generate(key, store);
          this.showToast(`Generated ${key} template non-destructively on canvas!`, 'success');
        },
        onGenerateAiPrompt: (prompt) => {
          this.workflowGenerator.generateFromPrompt(prompt, store);
          this.showToast('Generated connected workflow pipeline from prompt!', 'success');
        }
      },
      this.aiAssistant
    );

    window.addEventListener('restore-snapshot', (e: Event) => {
      const { id } = (e as CustomEvent).detail;
      const ok = store.restoreSnapshot(id);
      if (ok) this.showToast('Snapshot Restored (Undoable via Ctrl+Z)', 'success');
    });

    const hud = new TelemetryHUD(hudContainer, {
      onToggleConnection: () => store.toggleConnection(),
      onToggleCulling: (enabled) => engine.setCullingEnabled(enabled)
    });

    this.primaryApp = {
      store,
      engine,
      toolbar,
      hud,
      container: mainContainer,
      textEditorOverlay: textEditor,
      activeEditingId: null
    };

    engine.init(mainContainer);
    engine.setLocalUser(userNameParam, userColor);
    engine.setReadOnly(isReadOnlyViewer);

    document.getElementById('btnFitFooter')?.addEventListener('click', () => {
      engine.fitToContent();
      this.showToast('Framed whole process to screen', 'info');
    });

    // Bind Yjs changes to Engine incrementally (O(changed) per frame instead of full rebuild)
    store.onElementsChange((elements, changedIds, removedIds) => {
      engine.patchElements(elements, changedIds, removedIds);
      if (this.primaryApp.activeEditingId && !elements.has(this.primaryApp.activeEditingId)) {
        this.closeTextEditor(this.primaryApp);
      }
    });

    store.onStatusChange((status) => {
      hud.setConnectionStatus(status);
    });
    hud.setConnectionStatus(store.connectionStatus);

    store.onAwarenessChange((peers) => {
      this.primaryWsPeers = peers;
      this.syncMergedPeers('primary');
    });

    window.addEventListener('create-connector', (e: Event) => {
      const { fromId, toId } = (e as CustomEvent).detail;
      const app = this.getActiveApp();
      app.store.createElement('connector', 0, 0, '', '#60a5fa', 0, 0, fromId, toId);
      app.engine.setTool('select');
      if (app === this.primaryApp) toolbar.setTool('select');
    });

    window.addEventListener('insert-image-element', (e: Event) => {
      const { x, y, imageUrl, caption } = (e as CustomEvent).detail;
      const app = this.getActiveApp();
      if (app.store.isReadOnly) return;
      const safeImage = sanitizeImageDataUrl(imageUrl);
      if (!safeImage) {
        this.showToast('Rejected unsafe or oversized image payload', 'danger');
        return;
      }
      app.store.createElement('image', x, y, String(caption || 'Image').slice(0, 120), '#ffffff', 280, 200, undefined, undefined, {
        imageUrl: safeImage,
        imageCaption: String(caption || 'Image').slice(0, 120)
      });
      this.showToast('Image inserted onto canvas', 'success');
    });

    engine.onCameraChange(() => {
      this.updateEditorPosition(this.primaryApp);
      const readout = document.getElementById('zoomReadout');
      if (readout) {
        readout.textContent = `${Math.round(engine.getCamera().zoom * 100)}%`;
      }
    });

    document.getElementById('btnZoomIn')?.addEventListener('click', () => engine.zoomBy(1.2));
    document.getElementById('btnZoomOut')?.addEventListener('click', () => engine.zoomBy(1 / 1.2));
    document.getElementById('btnZoomFit')?.addEventListener('click', () => engine.fitToContent());

    // Seed starter content if board is completely empty (skip for read-only viewers)
    store.whenSynced().then((synced) => {
      this.updateBrandBadge(synced);
      if (!isReadOnlyViewer && store.getAllElements().size === 0) {
        const id1 = store.createElement(
          'sticky',
          -260,
          -100,
          'CollabCanvas 2.0 — AI-Powered Collaborative Workspace',
          '#fef08a',
          260,
          140
        );
        const id2 = store.createElement(
          'sticky',
          80,
          -100,
          'Offline-First CRDT: Edit concurrently offline for ~5 mins — character diffs merge without data loss!',
          '#bfdbfe',
          270,
          140
        );
        const id3 = store.createElement(
          'rectangle',
          -260,
          100,
          '⚡ Automated Workflow Node',
          '#bbf7d0',
          260,
          110,
          undefined,
          undefined,
          {
            workflowNode: { nodeType: 'trigger', label: 'Start Trigger' }
          }
        );
        const id4 = store.createElement(
          'circle',
          140,
          90,
          'Outcome State',
          '#fbcfe8',
          140,
          140
        );
        store.createElement('connector', 0, 0, 'data link', '#60a5fa', 0, 0, id1, id3, {
          connectorType: 'elbow'
        });
        store.createElement('connector', 0, 0, 'dispatch', '#ec4899', 0, 0, id2, id4, {
          connectorType: 'curved'
        });
      }

      // Automatically frame & fit the entire process cleanly on screen at 100% zoom!
      setTimeout(() => {
        engine.fitToContent();
      }, 150);
    });
  }

  private updateBrandBadge(isSynced: boolean): void {
    const badge = document.getElementById('brandPersistenceBadge');
    if (badge) {
      badge.textContent = isSynced ? 'IndexedDB Persistent' : 'Syncing Storage...';
      badge.className = isSynced ? 'badge-offline-first synced' : 'badge-offline-first pending';
    }
  }

  private handleAddElement(store: CRDTStore, engine: CanvasEngine, type: ElementType, color: string): void {
    const cam = engine.getCamera();
    const offset = (this.spawnCounter++ % 5) * 24;
    const x = cam.x - 110 + offset;
    const y = cam.y - 70 + offset;
    const defaultText =
      type === 'sticky'
        ? 'Note text...'
        : type === 'circle'
        ? 'Circle'
        : type === 'text'
        ? 'Heading text'
        : type === 'frame'
        ? 'Slide Frame'
        : 'Box';
    const id = store.createElement(
      type,
      x,
      y,
      defaultText,
      color,
      type === 'circle' ? 140 : type === 'frame' ? 480 : 220,
      type === 'circle' ? 140 : type === 'frame' ? 320 : 120
    );
    engine.setSelectedId(id);
    engine.setTool('select');
    this.primaryApp.toolbar.setTool('select');
  }

  private openTextEditor(app: AppInstance, id: string): void {
    const el = app.store.getAllElements().get(id);
    if (!el) return;

    app.activeEditingId = id;
    const overlay = app.textEditorOverlay;
    overlay.value = el.text;
    overlay.style.display = 'block';

    this.updateEditorPosition(app);

    overlay.focus();
    overlay.select();

    overlay.oninput = () => {
      if (app.activeEditingId === id) {
        app.store.updateElementTextDiff(id, overlay.value);
      }
    };

    const commit = () => {
      if (app.activeEditingId === id) {
        app.store.updateElementTextDiff(id, overlay.value);
        this.closeTextEditor(app);
      }
    };

    overlay.onblur = commit;
    overlay.onkeydown = (e) => {
      if (e.key === 'Escape') {
        this.closeTextEditor(app);
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        commit();
      }
    };
  }

  private updateEditorPosition(app: AppInstance): void {
    if (!app.activeEditingId) return;
    const el = app.store.getAllElements().get(app.activeEditingId);
    if (!el) return;

    const s = app.engine.worldToScreen(el.x, el.y);
    const cam = app.engine.getCamera();
    const overlay = app.textEditorOverlay;

    const pad = Math.max(8, 14 * cam.zoom);
    overlay.style.left = `${s.x + pad}px`;
    overlay.style.top = `${s.y + pad}px`;
    overlay.style.width = `${Math.max(80, (el.width - 28) * cam.zoom)}px`;
    overlay.style.height = `${Math.max(40, (el.height - 38) * cam.zoom)}px`;
    overlay.style.fontSize = `${Math.max(11, 14 * cam.zoom)}px`;
  }

  private closeTextEditor(app: AppInstance): void {
    app.activeEditingId = null;
    app.textEditorOverlay.style.display = 'none';
    app.textEditorOverlay.oninput = null;
    app.textEditorOverlay.onblur = null;
    app.textEditorOverlay.onkeydown = null;
  }

  private toggleDualMode(): void {
    this.isDualMode = !this.isDualMode;
    const splitWorkspace = document.getElementById('splitWorkspace')!;
    const secondaryPanel = document.getElementById('secondaryClientPanel')!;

    if (this.isDualMode) {
      splitWorkspace.classList.add('dual-mode');
      secondaryPanel.style.display = 'flex';
      this.primaryApp.toolbar.setDualMode(true);

      if (!this.secondaryApp) {
        this.initSecondaryClient();
      } else {
        setTimeout(() => {
          this.primaryApp.engine.resizeCanvas();
          this.secondaryApp?.engine.resizeCanvas();
        }, 80);
      }
    } else {
      splitWorkspace.classList.remove('dual-mode');
      secondaryPanel.style.display = 'none';
      this.primaryApp.toolbar.setDualMode(false);
      this.activeClient = 'primary';
      setTimeout(() => {
        this.primaryApp.engine.resizeCanvas();
      }, 80);
    }
  }

  private initSecondaryClient(): void {
    const secContainer = document.getElementById('secondaryCanvasContainer')!;
    const secHudContainer = document.getElementById('secondaryHudContainer')!;
    const secOverlay = document.getElementById('secondaryTextEditorOverlay') as HTMLTextAreaElement;
    const secondaryPanel = document.getElementById('secondaryClientPanel');

    secondaryPanel?.addEventListener('pointerenter', () => { this.activeClient = 'secondary'; });
    secondaryPanel?.addEventListener('pointerdown', () => { this.activeClient = 'secondary'; });

    const store = new CRDTStore({
      roomName: this.primaryApp.store.roomName,
      userName: 'Bob (Client B)',
      userColor: '#ec4899',
      enableWebrtc: false
    });

    const engine = new CanvasEngine({
      onElementMoved: (id, x, y) => store.updateElementPosition(id, x, y),
      onElementsMoved: (ids, dx, dy) => store.moveElements(ids, dx, dy),
      onElementsMovedBatch: (updates) => store.updateElementsPositions(updates),
      onElementResized: (id, x, y, width, height) => store.updateElement(id, { x, y, width, height }),
      onElementRotated: (id, rotation) => store.updateElement(id, { rotation }),
      onDragStart: () => store.stopCapturing(),
      onDragEnd: () => store.stopCapturing(),
      onRequestEdit: (id) => this.openTextEditor(this.secondaryApp!, id),
      onResolveConflict: (id, keepOther) => {
        store.resolveConflict(id, keepOther);
        this.showToast(keepOther ? 'Restored local alternative value' : 'Kept merged value', 'info');
      },
      onStatsUpdate: (stats) => this.secondaryApp?.hud.setStats(stats),
      onCursorMove: (x, y, sel) => {
        store.updateCursor(x, y, sel);
        if (this.isDualMode && this.primaryApp) {
          this.dualPeerForPrimary = {
            name: 'Bob (Client B)',
            color: '#ec4899',
            cursor: { x: Math.round(x), y: Math.round(y) },
            selectedIds: sel
          };
          this.syncMergedPeers('primary');
        }
      },
      onCreateConnector: (fromId, toId) => {
        store.createElement('connector', 0, 0, '', '#ec4899', 0, 0, fromId, toId);
        engine.setTool('select');
      },
      onSelectionChange: (selectedIds) => {
        store.updateCursor(
          store.wsProvider?.awareness.getLocalState()?.user?.cursor?.x || 0,
          store.wsProvider?.awareness.getLocalState()?.user?.cursor?.y || 0,
          selectedIds
        );
      }
    });

    const hud = new TelemetryHUD(secHudContainer, {
      onToggleConnection: () => store.toggleConnection(),
      onToggleCulling: (enabled) => engine.setCullingEnabled(enabled)
    });

    this.secondaryApp = {
      store,
      engine,
      toolbar: this.primaryApp.toolbar,
      hud,
      container: secContainer,
      textEditorOverlay: secOverlay,
      activeEditingId: null
    };

    engine.init(secContainer);
    engine.setLocalUser('Bob (Client B)', '#ec4899');
    // Stagger secondary engine to draw on odd rAF frames only —
    // halves CPU load in dual mode so both canvases stay at 60 FPS.
    engine.setFrameOffset(1);

    store.onElementsChange((elements, changedIds, removedIds) => {
      engine.patchElements(elements, changedIds, removedIds);
      if (this.secondaryApp?.activeEditingId && !elements.has(this.secondaryApp.activeEditingId)) {
        this.closeTextEditor(this.secondaryApp);
      }
    });

    store.onStatusChange((status) => {
      hud.setConnectionStatus(status);
    });
    hud.setConnectionStatus(store.connectionStatus);

    store.onAwarenessChange((peers) => {
      this.secondaryWsPeers = peers;
      this.syncMergedPeers('secondary');
    });

    engine.onCameraChange(() => {
      if (this.secondaryApp) {
        this.updateEditorPosition(this.secondaryApp);
      }
    });

    // Auto-frame Bob's canvas once elements are synced
    setTimeout(() => {
      engine.fitToContent();
    }, 180);

    // Bind Bob's toolbar action buttons
    document.getElementById('secBtnAddNote')?.addEventListener('click', () => {
      this.handleAddElement(store, engine, 'sticky', '#fbcfe8');
    });
    document.getElementById('secBtnAddBox')?.addEventListener('click', () => {
      this.handleAddElement(store, engine, 'rectangle', '#f472b6');
    });
    document.getElementById('secBtnAddCircle')?.addEventListener('click', () => {
      this.handleAddElement(store, engine, 'circle', '#ec4899');
    });
    document.getElementById('secBtnAddText')?.addEventListener('click', () => {
      this.handleAddElement(store, engine, 'text', '#ffffff');
    });
    document.getElementById('secBtnConnect')?.addEventListener('click', () => {
      engine.setTool('connector');
      this.showToast('Bob: Click an element then another to connect', 'info');
    });
    document.getElementById('secBtnDelete')?.addEventListener('click', () => {
      const selIds = engine.getSelectedIds();
      if (selIds.length > 0) {
        store.deleteElements(selIds);
        engine.setSelectedIds([]);
      }
    });
    document.getElementById('secBtnUndo')?.addEventListener('click', () => store.undo());
    document.getElementById('secBtnRedo')?.addEventListener('click', () => store.redo());
    document.getElementById('secBtnFit')?.addEventListener('click', () => {
      engine.fitToContent();
      this.showToast("Framed Bob's view to content", 'info');
    });
  }

  private toggle1000WorkersSimulation(): void {
    const btn = document.getElementById('btnSimulate1000Workers');
    if (this.workerSimActive) {
      this.workerSimActive = false;
      if (this.workerSimRafId !== null) {
        cancelAnimationFrame(this.workerSimRafId);
        this.workerSimRafId = null;
      }
      this.simWorkers = [];
      this.syncMergedPeers('primary');
      if (btn) {
        btn.classList.remove('btn-accent-active');
        btn.innerHTML = '<span>1000 Workers</span>';
      }
      this.showToast('Stopped 1,000-worker simulation', 'info');
      return;
    }

    this.workerSimActive = true;
    const store = this.primaryApp.store;
    const cam = this.primaryApp.engine.getCamera();

    // Ensure board has enough objects for 1,000 workers to collaborate on
    if (store.getAllElements().size < 200) {
      store.spawnStressTest(250, cam.x, cam.y);
    }

    this.simElementIds = Array.from(store.getAllElements().keys()).filter((id) => {
      const el = store.getAllElements().get(id);
      return Boolean(el && !el.deleted && el.type !== 'connector');
    });

    const colors = ['#3b82f6', '#ec4899', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#f43f5e'];
    this.simWorkers = [];
    const simPeerEntries: Array<{ id: number; presence: UserPresence }> = [];
    for (let i = 0; i < 1000; i++) {
      const angle = (i / 1000) * Math.PI * 2;
      const dist = 120 + ((i * 73) % 1400);
      const sx = cam.x + Math.cos(angle) * dist;
      const sy = cam.y + Math.sin(angle) * (dist * 0.65);
      const color = colors[i % colors.length];
      const name = `Worker-${i + 1}`;
      const id = 50000 + i;
      this.simWorkers.push({
        id,
        name,
        color,
        x: sx,
        y: sy,
        vx: ((i % 7) - 3) * 1.4 || 1.2,
        vy: (((i * 3) % 7) - 3) * 1.2 || -1.1
      });
      simPeerEntries.push({
        id,
        presence: {
          name,
          color,
          cursor: { x: Math.round(sx), y: Math.round(sy) },
          selectedIds: []
        }
      });
    }

    const persistentSimPeers = new Map<number, UserPresence>(this.primaryWsPeers);
    for (const entry of simPeerEntries) {
      persistentSimPeers.set(entry.id, entry.presence);
    }

    if (btn) {
      btn.classList.add('btn-accent-active');
      btn.innerHTML = '<span>Stop 1000</span>';
    }
    this.showToast('Live 1,000-worker simulation active (60 FPS)', 'success');

    this.workerSimLastCrdtTick = performance.now();
    let lastSimFrameAt = 0;
    const step = (now: number) => {
      if (!this.workerSimActive) return;

      // Cap simulation updates at ~60 Hz so 120Hz/144Hz monitors don't over-render 2.4x
      if (now - lastSimFrameAt < 15.5) {
        this.workerSimRafId = requestAnimationFrame(step);
        return;
      }
      lastSimFrameAt = now;

      const minX = cam.x - 1600;
      const maxX = cam.x + 1600;
      const minY = cam.y - 1000;
      const maxY = cam.y + 1000;

      // Zero-allocation in-place coordinate update for all 1,000 workers
      for (let i = 0; i < this.simWorkers.length; i++) {
        const w = this.simWorkers[i];
        w.x += w.vx;
        w.y += w.vy;
        if (w.x < minX || w.x > maxX) w.vx = -w.vx;
        if (w.y < minY || w.y > maxY) w.vy = -w.vy;
        const c = simPeerEntries[i].presence.cursor!;
        c.x = w.x;
        c.y = w.y;
      }

      this.primaryApp.engine.setPeers(persistentSimPeers);
      // Keep secondary engine painted too when dual-mode is active
      if (this.isDualMode && this.secondaryApp) {
        this.secondaryApp.engine.markDirty();
      }

      // Periodically apply real batched CRDT mutations from simulated workers
      if (now - this.workerSimLastCrdtTick >= 250 && this.simElementIds.length > 0) {
        this.workerSimLastCrdtTick = now;
        const batch: Array<{ id: string; x: number; y: number }> = [];
        const all = store.getAllElements();
        const baseIdx = Math.floor(now / 250) % this.simElementIds.length;
        for (let k = 0; k < Math.min(16, this.simElementIds.length); k++) {
          const id = this.simElementIds[(baseIdx + k * 13) % this.simElementIds.length];
          const el = all.get(id);
          if (el && !el.locked) {
            batch.push({
              id,
              x: el.x + ((k % 2 === 0 ? 1 : -1) * 4),
              y: el.y + ((k % 3 === 0 ? 1 : -1) * 3)
            });
          }
        }
        if (batch.length > 0) {
          store.updateElementsPositions(batch);
        }
      }

      this.workerSimRafId = requestAnimationFrame(step);
    };

    this.workerSimRafId = requestAnimationFrame(step);
  }

  private async openShareModal(): Promise<void> {
    const app = this.getActiveApp();
    const room = app.store.roomName || 'hackathon';
    let baseOrigin = window.location.origin;

    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      try {
        const res = await fetch('/api/network-info');
        if (res.ok) {
          const info = await res.json();
          if (info.primaryIp && info.primaryIp !== 'localhost') {
            baseOrigin = `${window.location.protocol}//${info.primaryIp}:${info.port || window.location.port || 3000}`;
          }
        }
      } catch {
        // Offline or unreachable; keep current origin
      }
    }

    let editorUrl = `${baseOrigin}${window.location.pathname}?room=${encodeURIComponent(room)}`;
    let viewerUrl = `${editorUrl}&role=viewer`;
    let canShareEditor = !app.store.isReadOnly;

    try {
      await ensureAuthSession();
      const shareRes = await fetch(`/api/rooms/${encodeURIComponent(room)}/share-links`, {
        credentials: 'same-origin'
      });
      if (shareRes.ok) {
        const shareData = await shareRes.json();
        if (shareData.editorToken) {
          editorUrl = `${baseOrigin}${window.location.pathname}?room=${encodeURIComponent(room)}&token=${encodeURIComponent(shareData.editorToken)}`;
        } else {
          canShareEditor = false;
        }
        if (shareData.viewerToken) {
          viewerUrl = `${baseOrigin}${window.location.pathname}?room=${encodeURIComponent(room)}&role=viewer&token=${encodeURIComponent(shareData.viewerToken)}`;
        }
      }
    } catch {
      // Offline or unreachable; keep base URLs
    }

    const qrTargetUrl = canShareEditor ? editorUrl : viewerUrl;
    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(qrTargetUrl, { width: 156, margin: 1 });
    } catch {
      qrDataUrl = '';
    }

    document.getElementById('collabShareModal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'collabShareModal';
    modal.className = 'share-modal-backdrop';
    modal.innerHTML = `
      <div class="share-modal-card" role="dialog" aria-modal="true" aria-label="Collaborate and Share Board">
        <div class="share-modal-header">
          <div>
            <h3>Collaborate on this Board</h3>
            <p class="share-modal-sub">Share over local Wi-Fi / hotspot (no internet needed) or online.</p>
          </div>
          <button id="btnCloseShareModal" class="share-modal-close" aria-label="Close">✕</button>
        </div>

        <div class="share-modal-body">
          <div class="share-identity-row">
            <label for="shareUserNameInput">Your display name</label>
            <div class="share-input-group">
              <input id="shareUserNameInput" type="text" maxlength="64" value="${escapeHtml(app.store.userName)}" />
              <button id="btnSaveShareName" class="btn-obs-ghost">Update</button>
            </div>
          </div>

          ${
            canShareEditor
              ? `<div class="share-link-block">
                  <label>Editor link (signed capability, simultaneous editing)</label>
                  <div class="share-input-group">
                    <input id="shareEditorUrlInput" type="text" readonly value="${escapeHtml(editorUrl)}" />
                    <button id="btnCopyEditorUrl" class="btn-obs-primary">Copy</button>
                  </div>
                </div>`
              : ''
          }

          <div class="share-link-block">
            <label>Viewer link (signed read-only RBAC)</label>
            <div class="share-input-group">
              <input id="shareViewerUrlInput" type="text" readonly value="${escapeHtml(viewerUrl)}" />
              <button id="btnCopyViewerUrl" class="btn-obs-ghost">Copy</button>
            </div>
          </div>

          ${
            qrDataUrl
              ? `<div class="share-qr-row">
                  <img src="${qrDataUrl}" alt="QR Code to join room ${escapeHtml(room)}" width="128" height="128" />
                  <div class="share-qr-meta">
                    <strong>Scan to join on another device</strong>
                    <span>Room ID: <code>${escapeHtml(room)}</code></span>
                    <span>Connect both devices to the same Wi-Fi or hotspot.</span>
                  </div>
                </div>`
              : ''
          }
        </div>

        <div class="share-modal-footer">
          <button id="btnShareDualView" class="btn-obs-ghost">Open 2-User Split View</button>
          <button id="btnDoneShareModal" class="btn-obs-primary">Done</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    const closeModal = () => {
      window.removeEventListener('keydown', onEsc);
      modal.remove();
    };
    window.addEventListener('keydown', onEsc);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    modal.querySelector('#btnCloseShareModal')?.addEventListener('click', closeModal);
    modal.querySelector('#btnDoneShareModal')?.addEventListener('click', closeModal);

    modal.querySelector('#btnCopyEditorUrl')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(editorUrl);
      this.showToast('LAN / Editor link copied!', 'success');
    });
    modal.querySelector('#btnCopyViewerUrl')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(viewerUrl);
      this.showToast('Read-only Viewer link copied!', 'success');
    });

    modal.querySelector('#btnSaveShareName')?.addEventListener('click', () => {
      const input = modal.querySelector('#shareUserNameInput') as HTMLInputElement | null;
      const nextName = input?.value.trim().slice(0, 64);
      if (!nextName) return;
      localStorage.setItem('obsidian-studio-user', nextName);
      void updateServerDisplayName(nextName);
      app.store.setUserIdentity(nextName);
      app.engine.setLocalUser(nextName, app.store.userColor);
      const nameEl = document.querySelector('#primaryClientPanel .user-name');
      const avatarEl = document.querySelector('#primaryClientPanel .user-avatar') as HTMLElement | null;
      if (nameEl) nameEl.textContent = nextName;
      if (avatarEl) avatarEl.textContent = nextName[0]?.toUpperCase() || 'U';
      this.showToast(`Display name updated to ${nextName}`, 'success');
    });

    modal.querySelector('#btnShareDualView')?.addEventListener('click', () => {
      closeModal();
      if (!this.isDualMode) this.toggleDualMode();
    });
  }

  private showToast(message: string, type: 'info' | 'success' | 'danger' = 'info'): void {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 2800);
  }

  private getActiveApp(): AppInstance {
    if (this.isDualMode && this.activeClient === 'secondary' && this.secondaryApp) {
      return this.secondaryApp;
    }
    return this.primaryApp;
  }

  private setupGlobalShortcuts(): void {
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.primaryApp?.engine.setSpacePan(false);
        this.secondaryApp?.engine.setSpacePan(false);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      const app = this.getActiveApp();
      const isBob = app === this.secondaryApp;
      const key = e.key.toLowerCase();

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        app.engine.setSpacePan(true);
        return;
      }

      // Undo / Redo
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) app.store.redo();
        else app.store.undo();
        return;
      } else if ((e.ctrlKey || e.metaKey) && key === 'y') {
        e.preventDefault();
        app.store.redo();
        return;
      }

      // Duplicate (Ctrl+D)
      if ((e.ctrlKey || e.metaKey) && key === 'd') {
        e.preventDefault();
        const selIds = app.engine.getSelectedIds();
        if (selIds.length > 0) {
          const dup = app.store.duplicateElements(selIds);
          app.engine.setSelectedIds(dup);
          this.showToast(`Duplicated ${dup.length} element(s)`, 'success');
        }
        return;
      }

      // Select All (Ctrl+A)
      if ((e.ctrlKey || e.metaKey) && key === 'a') {
        e.preventDefault();
        app.engine.selectAll();
        return;
      }

      // Group (Ctrl+G)
      if ((e.ctrlKey || e.metaKey) && key === 'g') {
        e.preventDefault();
        const selIds = app.engine.getSelectedIds();
        if (e.shiftKey) {
          // Ungroup
          const selId = app.engine.getSelectedId();
          if (selId) {
            const el = app.store.getAllElements().get(selId);
            if (el?.groupId) {
              app.store.ungroupElements(el.groupId);
              this.showToast('Ungrouped elements', 'info');
            }
          }
        } else if (selIds.length > 1) {
          app.store.groupElements(selIds);
          this.showToast(`Grouped ${selIds.length} elements`, 'success');
        }
        return;
      }

      // Delete selected
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const selIds = app.engine.getSelectedIds();
        if (selIds.length > 0) {
          e.preventDefault();
          app.store.deleteElements(selIds);
          app.engine.setSelectedIds([]);
        }
        return;
      }

      // Escape -> Deselect & return to select tool
      if (e.key === 'Escape') {
        e.preventDefault();
        app.engine.setSelectedId(null);
        app.engine.setTool('select');
        if (!isBob) this.primaryApp.toolbar.setTool('select');
        return;
      }

      // '0' or Shift+1 -> Fit whole process to screen
      if (key === '0' || (e.shiftKey && (key === '1' || e.key === '!'))) {
        e.preventDefault();
        app.engine.fitToContent();
        this.showToast(`Framed ${isBob ? "Bob's" : "whole"} process to screen`, 'info');
        return;
      }

      // Single-key Tool Shortcuts
      if (!e.ctrlKey && !e.altKey && !e.metaKey) {
        if (key === 'v') {
          app.engine.setTool('select');
          if (!isBob) this.primaryApp.toolbar.setTool('select');
        } else if (key === 'n') {
          app.engine.setTool('sticky');
          if (!isBob) this.primaryApp.toolbar.setTool('sticky');
          this.handleAddElement(app.store, app.engine, 'sticky', isBob ? '#fbcfe8' : '#fef08a');
        } else if (key === 'r') {
          app.engine.setTool('rectangle');
          if (!isBob) this.primaryApp.toolbar.setTool('rectangle');
          this.handleAddElement(app.store, app.engine, 'rectangle', isBob ? '#f472b6' : '#bbf7d0');
        } else if (key === 'c') {
          app.engine.setTool('circle');
          if (!isBob) this.primaryApp.toolbar.setTool('circle');
          this.handleAddElement(app.store, app.engine, 'circle', isBob ? '#ec4899' : '#fbcfe8');
        } else if (key === 't') {
          app.engine.setTool('text');
          if (!isBob) this.primaryApp.toolbar.setTool('text');
          this.handleAddElement(app.store, app.engine, 'text', '#ffffff');
        } else if (key === 'l') {
          app.engine.setTool('connector');
          if (!isBob) this.primaryApp.toolbar.setTool('connector');
        } else if (key === 'f') {
          app.engine.setTool('frame');
          if (!isBob) this.primaryApp.toolbar.setTool('frame');
          this.handleAddElement(app.store, app.engine, 'frame', '#334155');
        } else if (key === 'h') {
          app.engine.setTool('pan');
          if (!isBob) this.primaryApp.toolbar.setTool('pan');
        }
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new CollaborativeCanvasApp();
});
