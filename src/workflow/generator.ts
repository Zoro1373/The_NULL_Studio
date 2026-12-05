import type { CRDTStore } from '../store/crdt';
import type { ElementType, WorkflowNodeType } from '../types/canvas';
import { TEMPLATES_GALLERY } from '../templates/gallery';

export interface WorkflowTemplateNode {
  type: ElementType;
  title: string;
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
  workflowNode?: {
    nodeType: WorkflowNodeType;
    label?: string;
    url?: string;
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    channel?: 'slack' | 'discord' | 'email' | 'webhook';
  };
}

export interface WorkflowTemplate {
  title: string;
  description: string;
  category?: string;
  nodes: WorkflowTemplateNode[];
  connections: Array<{ fromIndex: number; toIndex: number; label?: string }>;
}

export class WorkflowGenerator {
  public static PRESETS: Record<string, WorkflowTemplate> = TEMPLATES_GALLERY;

  /**
   * Calculates a safe non-overlapping origin (x, y) to place newly generated elements.
   * Never overwrites or destroys existing elements unless explicitly requested!
   */
  public calculatePlacementOrigin(store: CRDTStore, offsetX = 0, offsetY = 0): { x: number; y: number } {
    const existing = Array.from(store.getAllElements().values()).filter(e => !e.deleted && e.type !== 'connector');
    if (existing.length === 0) {
      return { x: -350 + offsetX, y: -50 + offsetY };
    }

    // Place below or to the right of all existing items
    let maxY = -Infinity;
    let minX = Infinity;
    for (const el of existing) {
      maxY = Math.max(maxY, el.y + el.height);
      minX = Math.min(minX, el.x);
    }

    return {
      x: (isFinite(minX) ? minX : -200) + offsetX,
      y: (isFinite(maxY) ? maxY + 140 : 100) + offsetY
    };
  }

  /**
   * Generates a template on the canvas.
   * NON-DESTRUCTIVE BY DEFAULT: Appends to an empty area without clearing the board.
   */
  public generate(
    templateKey: string,
    store: CRDTStore,
    options: { replaceExisting?: boolean; originX?: number; originY?: number } = {}
  ): string[] {
    const template = WorkflowGenerator.PRESETS[templateKey] || WorkflowGenerator.PRESETS.onboarding;
    const createdIds: string[] = [];

    // Explicit confirmation required for board clearing
    if (options.replaceExisting) {
      store.clearAll();
    }

    const origin = (options.originX !== undefined && options.originY !== undefined)
      ? { x: options.originX, y: options.originY }
      : this.calculatePlacementOrigin(store);

    // Create nodes inside a single transaction to guarantee atomic insertion & single undo!
    store.transact(() => {
      template.nodes.forEach((n) => {
        const id = store.createElement(
          n.type,
          origin.x + n.x,
          origin.y + n.y,
          n.title,
          n.color,
          n.w,
          n.h
        );
        createdIds.push(id);
      });

      // Create connecting arrows
      template.connections.forEach((conn) => {
        const fromId = createdIds[conn.fromIndex];
        const toId = createdIds[conn.toIndex];
        if (fromId && toId) {
          store.createElement(
            'connector',
            0,
            0,
            conn.label || '',
            '#60a5fa',
            0,
            0,
            fromId,
            toId
          );
        }
      });
    });

    return createdIds;
  }

  /**
   * Generate connected workflow nodes from natural language or custom structured data.
   * If a custom template is supplied, uses it; otherwise chooses best matching archetype.
   */
  public generateFromPrompt(
    prompt: string,
    store: CRDTStore,
    customTemplate?: WorkflowTemplate,
    options: { replaceExisting?: boolean } = {}
  ): string[] {
    if (customTemplate) {
      const key = 'custom_' + Date.now();
      WorkflowGenerator.PRESETS[key] = customTemplate;
      return this.generate(key, store, options);
    }

    const lower = prompt.toLowerCase();
    if (lower.includes('food') || lower.includes('delivery') || lower.includes('restaurant')) {
      return this.generate('food_delivery', store, options);
    } else if (lower.includes('incident') || lower.includes('alert') || lower.includes('error') || lower.includes('pagerduty')) {
      return this.generate('incident', store, options);
    } else if (lower.includes('payment') || lower.includes('stripe') || lower.includes('invoice') || lower.includes('billing')) {
      return this.generate('payment', store, options);
    }
    return this.generate('onboarding', store, options);
  }
}
