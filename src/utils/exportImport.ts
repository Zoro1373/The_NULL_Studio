import type { CanvasElement, ElementType } from '../types/canvas';
import type { CRDTStore } from '../store/crdt';
import {
  escapeHtml,
  sanitizeCssColor,
  sanitizeCsvCell,
  sanitizeImageDataUrl,
  stripPrototypePollution
} from './sanitize';

const ALLOWED_ELEMENT_TYPES = new Set<ElementType>([
  'sticky',
  'rectangle',
  'circle',
  'text',
  'connector',
  'frame',
  'image'
]);
const MAX_IMPORT_JSON_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ELEMENTS = 20000;

function finiteOr(val: unknown, fallback: number, min = -1000000, max = 1000000): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export class ExportImportManager {
  /**
   * Export Canvas to Scalable Vector Graphics (SVG)
   */
  public static exportToSVG(elements: CanvasElement[]): string {
    const active = elements.filter((e) => !e.deleted);
    if (active.length === 0) {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><text x="50" y="50" fill="#fff">Canvas is empty</text></svg>`;
    }

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const el of active) {
      if (el.type === 'connector') continue;
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    }

    const padding = 60;
    const width = maxX - minX + padding * 2;
    const height = maxY - minY + padding * 2;
    const viewBox = `${minX - padding} ${minY - padding} ${width} ${height}`;

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}">\n`;
    svg += `  <rect x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="#0a0f1d"/>\n`;

    // Connectors first
    active
      .filter((e) => e.type === 'connector')
      .forEach((conn) => {
        const from = elements.find((e) => e.id === conn.fromId);
        const to = elements.find((e) => e.id === conn.toId);
        if (from && to) {
          const x1 = finiteOr(from.x, 0) + finiteOr(from.width, 0);
          const y1 = finiteOr(from.y, 0) + finiteOr(from.height, 0) / 2;
          const x2 = finiteOr(to.x, 0);
          const y2 = finiteOr(to.y, 0) + finiteOr(to.height, 0) / 2;
          const safeStroke = sanitizeCssColor(conn.color, '#60a5fa');
          svg += `  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${safeStroke}" stroke-width="2.5" />\n`;
        }
      });

    // Shapes & Text
    active
      .filter((e) => e.type !== 'connector')
      .forEach((el) => {
        const escaped = escapeHtml(el.text || '');
        const safeFill = sanitizeCssColor(el.color, '#fef08a');
        const ex = finiteOr(el.x, 0);
        const ey = finiteOr(el.y, 0);
        const ew = finiteOr(el.width, 220, 1, 50000);
        const eh = finiteOr(el.height, 140, 1, 50000);

        if (el.type === 'circle') {
          const r = ew / 2;
          svg += `  <circle cx="${ex + r}" cy="${ey + r}" r="${r}" fill="${safeFill}" stroke="rgba(0,0,0,0.15)" stroke-width="1.5" />\n`;
        } else {
          svg += `  <rect x="${ex}" y="${ey}" width="${ew}" height="${eh}" rx="8" fill="${safeFill}" stroke="rgba(0,0,0,0.15)" stroke-width="1.5" />\n`;
        }
        svg += `  <text x="${ex + 16}" y="${ey + 28}" fill="#0f172a" font-family="system-ui, sans-serif" font-size="14" font-weight="600">${escaped.slice(0, 30)}</text>\n`;
      });

    svg += `</svg>`;
    return svg;
  }

  /**
   * Export to JSON with Schema Versioning
   */
  public static exportToJSON(store: CRDTStore): string {
    const elements = Array.from(store.getAllElements().values()).filter((e) => !e.deleted);
    const data = {
      version: '2.0.0',
      exportedAt: new Date().toISOString(),
      roomName: store.roomName,
      elementsCount: elements.length,
      elements,
      votingSession: store.getVotingSession(),
      activityLog: store.getActivityLog().slice(0, 50)
    };
    return JSON.stringify(data, null, 2);
  }

  /**
   * Import from JSON with schema validation, bounds checks, and prototype-pollution protection
   */
  public static importFromJSON(
    jsonStr: string,
    store: CRDTStore,
    replaceExisting = false
  ): { success: boolean; importedCount: number; error?: string } {
    try {
      if (typeof jsonStr !== 'string' || jsonStr.length === 0) {
        return { success: false, importedCount: 0, error: 'Empty import payload' };
      }
      if (jsonStr.length > MAX_IMPORT_JSON_BYTES) {
        return { success: false, importedCount: 0, error: 'Import file exceeds 5 MB limit' };
      }

      const raw = JSON.parse(jsonStr);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { success: false, importedCount: 0, error: 'Invalid JSON root object' };
      }
      const data = stripPrototypePollution(raw);
      if (!data.elements || !Array.isArray(data.elements)) {
        return { success: false, importedCount: 0, error: 'Invalid file format: missing elements array' };
      }
      if (data.elements.length > MAX_IMPORT_ELEMENTS) {
        return { success: false, importedCount: 0, error: `Import exceeds ${MAX_IMPORT_ELEMENTS} element limit` };
      }

      if (replaceExisting) {
        store.clearAll();
      }

      let count = 0;
      store.transact(() => {
        data.elements.forEach((el: any) => {
          if (!el || typeof el !== 'object' || el.deleted) return;
          const elType: ElementType = ALLOWED_ELEMENT_TYPES.has(el.type) ? el.type : 'sticky';
          const safeText = typeof el.text === 'string' ? el.text.slice(0, 10000) : '';
          const safeColor = el.color ? sanitizeCssColor(el.color, '#fef08a') : undefined;
          const safeImageUrl = elType === 'image' ? sanitizeImageDataUrl(el.imageUrl) : undefined;
          if (elType === 'image' && el.imageUrl && !safeImageUrl) {
            return; // Reject unsafe image URLs (e.g. SVG script or external URL)
          }

          store.createElement(
            elType,
            finiteOr(el.x, 0),
            finiteOr(el.y, 0),
            safeText,
            safeColor,
            finiteOr(el.width, 220, 10, 10000),
            finiteOr(el.height, 140, 10, 10000),
            typeof el.fromId === 'string' ? el.fromId.slice(0, 128) : undefined,
            typeof el.toId === 'string' ? el.toId.slice(0, 128) : undefined,
            {
              task: el.task && typeof el.task === 'object' ? el.task : undefined,
              comments: Array.isArray(el.comments) ? el.comments.slice(0, 200) : undefined,
              reactions: el.reactions && typeof el.reactions === 'object' ? el.reactions : undefined,
              votes: el.votes && typeof el.votes === 'object' ? el.votes : undefined,
              rotation: el.rotation !== undefined ? finiteOr(el.rotation, 0, -360, 360) : undefined,
              opacity: el.opacity !== undefined ? finiteOr(el.opacity, 1, 0, 1) : undefined,
              locked: Boolean(el.locked),
              imageUrl: safeImageUrl || undefined,
              imageCaption: typeof el.imageCaption === 'string' ? el.imageCaption.slice(0, 200) : undefined
            }
          );
          count++;
        });
      });

      return { success: true, importedCount: count };
    } catch (e: any) {
      return { success: false, importedCount: 0, error: e?.message || 'Malformed JSON file' };
    }
  }

  /**
   * Export Tasks to CSV format (with spreadsheet formula-injection protection)
   */
  public static exportTasksToCSV(elements: CanvasElement[]): string {
    const tasks = elements.filter((e) => !e.deleted && e.task);
    let csv = 'ID,Title,Assignee,Priority,Status,DueDate,Completed,Color,X,Y\n';

    tasks.forEach((t) => {
      const id = sanitizeCsvCell(t.id);
      const title = sanitizeCsvCell(t.task?.title || t.text);
      const assignee = sanitizeCsvCell(t.task?.assignee || 'Unassigned');
      const priority = sanitizeCsvCell(t.task?.priority || 'medium');
      const status = sanitizeCsvCell(t.task?.status || 'todo');
      const dueDate = sanitizeCsvCell(t.task?.dueDate || '');
      const completed = t.task?.completed ? 'true' : 'false';
      const color = sanitizeCsvCell(sanitizeCssColor(t.color, '#fef08a'));
      const x = finiteOr(t.x, 0);
      const y = finiteOr(t.y, 0);
      csv += `${id},${title},${assignee},${priority},${status},${dueDate},${completed},${color},${x},${y}\n`;
    });

    return csv;
  }

  /**
   * Trigger Download of any blob/text content in browser
   */
  public static triggerDownload(content: string, filename: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}
