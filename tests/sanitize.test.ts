import { describe, it, expect } from 'vitest';
import {
  escapeHtml,
  sanitizeCssColor,
  sanitizeImageDataUrl,
  stripPrototypePollution,
  sanitizeCsvCell
} from '../src/utils/sanitize';
import { ExportImportManager } from '../src/utils/exportImport';
import { CRDTStore } from '../src/store/crdt';

describe('Client Input Validation, XSS & Import/Export Hardening', () => {
  it('escapes HTML and attribute XSS payloads', () => {
    const xss = '<img src=x onerror="alert(1)">`\'&';
    const escaped = escapeHtml(xss);
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('>');
    expect(escaped).not.toContain('"');
    expect(escaped).not.toContain("'");
    expect(escaped).not.toContain('`');
    expect(escaped).toContain('&lt;img');
  });

  it('restricts CSS colors to hex or rgb/rgba literals', () => {
    expect(sanitizeCssColor('#fef08a')).toBe('#fef08a');
    expect(sanitizeCssColor('rgba(15, 23, 42, 0.5)')).toBe('rgba(15, 23, 42, 0.5)');
    expect(sanitizeCssColor('red; background:url(javascript:alert(1))', '#60a5fa')).toBe('#60a5fa');
    expect(sanitizeCssColor('"><script>alert(1)</script>', '#60a5fa')).toBe('#60a5fa');
  });

  it('blocks SVG script data URLs and non-raster image payloads', () => {
    const validPng = 'data:image/png;base64,iVBORw0KGgo=';
    expect(sanitizeImageDataUrl(validPng)).toBe(validPng);
    expect(sanitizeImageDataUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+')).toBeNull();
    expect(sanitizeImageDataUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeImageDataUrl('https://evil.example/tracker.png')).toBeNull();
  });

  it('strips prototype-pollution keys from imported JSON', () => {
    const evil = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"x":1},"safe":"ok"}');
    const clean = stripPrototypePollution(evil) as any;
    expect(clean.safe).toBe('ok');
    expect(({} as any).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(clean, 'constructor')).toBe(false);
  });

  it('neutralizes CSV formula injection and escapes SVG export attributes', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+1+1')).toBe('"\'+1+1"');
    expect(sanitizeCsvCell('Normal task')).toBe('"Normal task"');

    const svg = ExportImportManager.exportToSVG([
      {
        id: '1',
        type: 'sticky',
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        text: '<script>alert(1)</script>',
        color: '#fff" onclick="alert(1)',
        zIndex: 1,
        deleted: false
      }
    ]);
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('onclick=');
    expect(svg).toContain('fill="#fef08a"');
  });

  it('rejects oversized or malformed JSON imports and unsafe image elements', () => {
    const store = new CRDTStore({ roomName: 'test-sec-import', enableIndexedDB: false });
    const huge = 'x'.repeat(5 * 1024 * 1024 + 10);
    expect(ExportImportManager.importFromJSON(huge, store).success).toBe(false);

    const svgImport = JSON.stringify({
      elements: [{ type: 'image', imageUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }]
    });
    const res = ExportImportManager.importFromJSON(svgImport, store);
    expect(res.success).toBe(true);
    expect(res.importedCount).toBe(0);
    store.destroy();
  });
});
