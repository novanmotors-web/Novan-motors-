import { describe, expect, it } from 'vitest';
import {
  buildPageStyleCss,
  clearStalePrintPortal,
  hasPrintableContent,
  sanitizeDocumentTitle,
} from '../src/utils/printService.ts';

describe('printService utilities', () => {
  it('sanitizes document titles for Save-as-PDF filenames', () => {
    expect(sanitizeDocumentTitle('  GST   Invoice  INV-001 ')).toBe('GST Invoice INV-001');
    expect(sanitizeDocumentTitle('   ')).toBe('NOVAN_MOTORS_DOCUMENT');
    expect(sanitizeDocumentTitle('A'.repeat(200)).length).toBe(120);
  });

  it('builds correct @page CSS for A4 portrait, landscape, thermal 80mm, and CR80', () => {
    expect(buildPageStyleCss({ paperSize: 'A4', orientation: 'portrait' })).toContain(
      'size: A4 portrait; margin: 12mm;',
    );
    expect(buildPageStyleCss({ paperSize: 'A4', orientation: 'landscape' })).toContain(
      'size: A4 landscape; margin: 10mm;',
    );
    expect(buildPageStyleCss({ paperSize: 'thermal80' })).toContain(
      'size: 80mm auto; margin: 2mm;',
    );
    expect(buildPageStyleCss({ paperSize: 'cr80' })).toContain(
      'size: A4 landscape; margin: 4mm;',
    );
    expect(buildPageStyleCss({ paperSize: 'A4', orientation: 'landscape', margin: '8mm' })).toContain(
      'size: A4 landscape; margin: 8mm;',
    );
  });

  it('safely clears stale print portal even outside browser DOM', () => {
    expect(() => clearStalePrintPortal()).not.toThrow();
  });

  it('detects whether an element contains printable content', () => {
    const emptyEl = {
      textContent: '   \n\t  ',
      querySelector: () => null,
    } as unknown as HTMLElement;
    expect(hasPrintableContent(emptyEl)).toBe(false);

    const textEl = {
      textContent: 'NOVAN MOTORS Invoice INV-101',
      querySelector: () => null,
    } as unknown as HTMLElement;
    expect(hasPrintableContent(textEl)).toBe(true);

    const mediaEl = {
      textContent: '',
      querySelector: (selector: string) => (selector.includes('img') ? ({} as Element) : null),
    } as unknown as HTMLElement;
    expect(hasPrintableContent(mediaEl)).toBe(true);
  });
});
