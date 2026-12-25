export type PrintOrientation = 'portrait' | 'landscape';
export type PrintPaperSize = 'A4' | 'thermal80' | 'cr80';

export interface PrintOptions {
  orientation?: PrintOrientation;
  paperSize?: PrintPaperSize;
  margin?: string;
  onNotify?: (type: 'success' | 'error', text: string) => void;
  onStateChange?: (printing: boolean) => void;
  afterPrint?: () => void;
  fontWaitTimeoutMs?: number;
  imageWaitTimeoutMs?: number;
}

export interface PrintResult {
  ok: boolean;
  elementId: string;
  documentTitle: string;
  error?: string;
}

const PORTAL_ID = 'novan-print-portal';
const DYNAMIC_STYLE_ID = 'novan-dynamic-page-style';
const PRINTING_CLASS = 'novan-printing';
const CLEANUP_SAFETY_TIMEOUT_MS = 30_000;

let activeCleanup: (() => void) | null = null;

/**
 * Removes any stale body-level print portal and printing classes left behind
 * by an earlier interrupted print dialog or browser that skipped `afterprint`.
 */
export function clearStalePrintPortal(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
    return;
  }
  if (typeof document === 'undefined') return;
  document.documentElement.classList.remove(PRINTING_CLASS);
  document.body.classList.remove(PRINTING_CLASS);
  document.getElementById(PORTAL_ID)?.remove();
  document.getElementById(DYNAMIC_STYLE_ID)?.remove();
}

/**
 * Normalizes a document title for browser Save-as-PDF filenames and headers.
 */
export function sanitizeDocumentTitle(rawTitle: string): string {
  const trimmed = rawTitle.replace(/\s+/g, ' ').trim();
  if (!trimmed) return 'NOVAN_MOTORS_DOCUMENT';
  return trimmed.slice(0, 120);
}

/**
 * Builds dynamic @page CSS for the requested paper size and orientation.
 */
export function buildPageStyleCss(options?: {
  orientation?: PrintOrientation;
  paperSize?: PrintPaperSize;
  margin?: string;
}): string {
  const paperSize = options?.paperSize ?? 'A4';
  const orientation = options?.orientation ?? 'portrait';

  if (paperSize === 'thermal80') {
    const margin = options?.margin ?? '2mm';
    return `@media print { @page { size: 80mm auto; margin: ${margin}; } }`;
  }

  if (paperSize === 'cr80') {
    const margin = options?.margin ?? '4mm';
    return `@media print { @page { size: A4 landscape; margin: ${margin}; } }`;
  }

  const margin = options?.margin ?? (orientation === 'landscape' ? '10mm' : '12mm');
  return `@media print { @page { size: A4 ${orientation}; margin: ${margin}; } }`;
}

/**
 * Returns true if the target element has visible printable content
 * (text, image, SVG, or canvas).
 */
export function hasPrintableContent(element: HTMLElement): boolean {
  const text = (element.textContent || '').replace(/\s+/g, '').trim();
  if (text.length > 0) return true;
  if (element.querySelector('img, svg, canvas, table')) return true;
  return false;
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    promise
      .catch(() => undefined)
      .finally(() => {
        window.clearTimeout(timer);
        finish();
      });
  });
}

async function waitForFonts(timeoutMs: number): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const fonts = document.fonts;
  if (!fonts || fonts.status === 'loaded') return;
  await withTimeout(fonts.ready, timeoutMs);
}

async function waitForImages(root: HTMLElement, timeoutMs: number): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  if (imgs.length === 0) return;

  const pending = imgs.filter((img) => !img.complete || img.naturalWidth === 0);
  if (pending.length === 0) return;

  await withTimeout(
    Promise.all(
      pending.map(
        (img) =>
          new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            if (typeof img.decode === 'function') {
              img.decode().then(done).catch(() => undefined);
            }
          }),
      ),
    ),
    timeoutMs,
  );
}

function cloneWithVisualState(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;

  // Strip interactive / screen-only elements so buttons/toolbars never leak onto paper
  clone.querySelectorAll('.no-print').forEach((el) => el.remove());

  // Make print-only sections (such as PrintHeader) visible inside the isolated portal
  clone.querySelectorAll('.print-only').forEach((el) => {
    el.classList.remove('hidden');
    el.classList.remove('print-only');
    (el as HTMLElement).style.display = 'block';
  });

  // Reveal all filtered DataTable rows that were hidden on screen by pagination
  clone.querySelectorAll('.print-table-row').forEach((el) => {
    el.classList.remove('hidden');
    (el as HTMLElement).style.display = 'table-row';
  });

  // Remove clipping/scroll classes inside the cloned printable subtree
  clone
    .querySelectorAll('.overflow-x-auto, .overflow-y-auto, .overflow-hidden, .overflow-auto')
    .forEach((el) => {
      const htmlEl = el as HTMLElement;
      htmlEl.style.overflow = 'visible';
      htmlEl.style.maxHeight = 'none';
      htmlEl.style.height = 'auto';
    });

  // Convert any <canvas> elements to static <img> snapshots so QR/charts print cleanly
  const sourceCanvases = source.querySelectorAll('canvas');
  const clonedCanvases = clone.querySelectorAll('canvas');
  sourceCanvases.forEach((srcCanvas, idx) => {
    const dstCanvas = clonedCanvases[idx];
    if (!dstCanvas || !dstCanvas.parentNode) return;
    try {
      const dataUrl = srcCanvas.toDataURL('image/png');
      const img = document.createElement('img');
      img.src = dataUrl;
      img.width = srcCanvas.width;
      img.height = srcCanvas.height;
      img.className = dstCanvas.className;
      img.style.cssText = dstCanvas.style.cssText;
      img.alt = 'Printable graphic';
      dstCanvas.parentNode.replaceChild(img, dstCanvas);
    } catch {
      // Leave canvas untouched if tainted by cross-origin content
    }
  });

  // Ensure form field values match live React state in the printed copy
  const srcInputs = source.querySelectorAll('input, textarea, select');
  const dstInputs = clone.querySelectorAll('input, textarea, select');
  srcInputs.forEach((srcEl, idx) => {
    const dstEl = dstInputs[idx];
    if (!dstEl) return;
    if (srcEl instanceof HTMLInputElement && dstEl instanceof HTMLInputElement) {
      if (srcEl.type === 'checkbox' || srcEl.type === 'radio') {
        dstEl.checked = srcEl.checked;
        if (srcEl.checked) dstEl.setAttribute('checked', 'checked');
      } else {
        dstEl.value = srcEl.value;
        dstEl.setAttribute('value', srcEl.value);
      }
    } else if (srcEl instanceof HTMLTextAreaElement && dstEl instanceof HTMLTextAreaElement) {
      dstEl.value = srcEl.value;
      dstEl.textContent = srcEl.value;
    } else if (srcEl instanceof HTMLSelectElement && dstEl instanceof HTMLSelectElement) {
      const selectedIdx = srcEl.selectedIndex;
      Array.from(dstEl.options).forEach((opt, optIdx) => {
        opt.selected = optIdx === selectedIdx;
        if (optIdx === selectedIdx) {
          opt.setAttribute('selected', 'selected');
        } else {
          opt.removeAttribute('selected');
        }
      });
    }
  });

  // Ensure eager image decoding in the print portal
  clone.querySelectorAll('img').forEach((img) => {
    img.setAttribute('loading', 'eager');
    img.setAttribute('decoding', 'sync');
  });

  // Avoid duplicate element IDs inside the live document
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));

  return clone;
}

function reportError(message: string, onNotify?: PrintOptions['onNotify']): void {
  console.error('[NOVAN PrintService]', message);
  onNotify?.('error', message);
}

/**
 * Reliable cross-browser print utility for NOVAN MOTORS ERP.
 *
 * Isolates the requested HTML element in a dedicated body-level print portal
 * (`#novan-print-portal`) instead of using popup windows (avoids popup blockers
 * and Android Chrome / Edge / iframe printing issues).
 */
export async function printDocument(
  elementId: string,
  documentTitle: string,
  options: PrintOptions = {},
): Promise<PrintResult> {
  const safeTitle = sanitizeDocumentTitle(documentTitle);
  const {
    orientation = 'portrait',
    paperSize = 'A4',
    margin,
    onNotify,
    onStateChange,
    afterPrint,
    fontWaitTimeoutMs = 2500,
    imageWaitTimeoutMs = 4000,
  } = options;

  // Clean up any stale print portal left behind by an earlier interrupted print
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  onStateChange?.(true);

  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      const error = 'Printing is only available in a browser environment.';
      reportError(error, onNotify);
      onStateChange?.(false);
      return { ok: false, elementId, documentTitle: safeTitle, error };
    }

    if (typeof window.print !== 'function') {
      const error =
        'Your browser does not support printing directly. Please open this page in Chrome or Edge to print or save as PDF.';
      reportError(error, onNotify);
      onStateChange?.(false);
      return { ok: false, elementId, documentTitle: safeTitle, error };
    }

    // 2. Locate printable element (skip unnecessary async waits before checking DOM)
    let sourceEl = document.getElementById(elementId);
    if (!sourceEl) {
      await nextAnimationFrame();
      sourceEl = document.getElementById(elementId);
    }
    if (!sourceEl) {
      const error = `Unable to print "${safeTitle}": printable section "#${elementId}" was not found. Please wait for the document to open and try again.`;
      reportError(error, onNotify);
      onStateChange?.(false);
      return { ok: false, elementId, documentTitle: safeTitle, error };
    }

    // 3. Validate non-empty content
    if (!hasPrintableContent(sourceEl)) {
      const error = `Unable to print "${safeTitle}": the document has no data to print yet. Please wait for records to finish loading.`;
      reportError(error, onNotify);
      onStateChange?.(false);
      return { ok: false, elementId, documentTitle: safeTitle, error };
    }

    const fontWait = Math.min(fontWaitTimeoutMs, 1200);
    const imgWait = Math.min(imageWaitTimeoutMs, 1500);

    // 4. Only wait asynchronously if fonts or images are still pending (keeps the
    // click handler synchronous for window.print() on mobile Chrome/Safari/iframes)
    const needsFontWait =
      typeof document !== 'undefined' &&
      'fonts' in document &&
      document.fonts &&
      document.fonts.status !== 'loaded';
    const pendingImages = Array.from(sourceEl.querySelectorAll('img')).some(
      (img) => !img.complete || img.naturalWidth === 0,
    );
    if (needsFontWait || pendingImages) {
      await Promise.all([
        needsFontWait ? waitForFonts(fontWait) : Promise.resolve(),
        pendingImages ? waitForImages(sourceEl, imgWait) : Promise.resolve(),
      ]);
    }

    // 5. Build isolated print portal directly on <body>
    const existingPortal = document.getElementById(PORTAL_ID);
    if (existingPortal) existingPortal.remove();
    const existingStyle = document.getElementById(DYNAMIC_STYLE_ID);
    if (existingStyle) existingStyle.remove();

    const styleEl = document.createElement('style');
    styleEl.id = DYNAMIC_STYLE_ID;
    styleEl.textContent = buildPageStyleCss({ orientation, paperSize, margin });
    document.head.appendChild(styleEl);

    const portal = document.createElement('div');
    portal.id = PORTAL_ID;
    portal.className = [
      'novan-print-portal',
      paperSize === 'thermal80'
        ? 'novan-print-thermal'
        : paperSize === 'cr80'
          ? 'novan-print-cr80'
          : orientation === 'landscape'
            ? 'novan-print-landscape'
            : 'novan-print-portrait',
    ].join(' ');

    const clonedNode = cloneWithVisualState(sourceEl);
    portal.appendChild(clonedNode);
    document.body.appendChild(portal);

    const originalTitle = document.title;
    document.title = safeTitle;
    document.documentElement.classList.add(PRINTING_CLASS);
    document.body.classList.add(PRINTING_CLASS);

    // Force a synchronous layout pass so we don't have to await requestAnimationFrame
    // (awaiting drops the transient user activation required by window.print()).
    void portal.offsetHeight;

    let cleaned = false;
    let safetyTimer = 0;
    let mediaQuery: MediaQueryList | null = null;
    let onMediaChange: ((e: MediaQueryListEvent) => void) | null = null;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.clearTimeout(safetyTimer);
      window.removeEventListener('afterprint', cleanup);
      if (mediaQuery && onMediaChange) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', onMediaChange);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(onMediaChange);
        }
      }
      document.documentElement.classList.remove(PRINTING_CLASS);
      document.body.classList.remove(PRINTING_CLASS);
      const p = document.getElementById(PORTAL_ID);
      if (p) p.remove();
      const s = document.getElementById(DYNAMIC_STYLE_ID);
      if (s) s.remove();
      document.title = originalTitle;
      if (activeCleanup === cleanup) {
        activeCleanup = null;
      }
      onStateChange?.(false);
      afterPrint?.();
    };

    activeCleanup = cleanup;
    window.addEventListener('afterprint', cleanup, { once: true });
    if (typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('print');
      let sawPrint = mediaQuery.matches;
      onMediaChange = (e: MediaQueryListEvent) => {
        if (e.matches) {
          sawPrint = true;
        } else if (sawPrint) {
          cleanup();
        }
      };
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', onMediaChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(onMediaChange);
      }
    }
    safetyTimer = window.setTimeout(cleanup, CLEANUP_SAFETY_TIMEOUT_MS);

    // 6. Execute browser print preview synchronously
    try {
      window.print();
    } catch (printErr) {
      cleanup();
      const detail = printErr instanceof Error ? printErr.message : String(printErr);
      const error = `Print preview could not be opened for "${safeTitle}": ${detail}`;
      reportError(error, onNotify);
      return { ok: false, elementId, documentTitle: safeTitle, error };
    }

    // Fallback: some mobile/embedded browsers resolve window.print() asynchronously
    // without firing afterprint immediately. Release the button spinner gracefully
    // after a short delay while leaving the portal mounted for the open print dialog.
    window.setTimeout(() => {
      onStateChange?.(false);
    }, 600);

    return { ok: true, elementId, documentTitle: safeTitle };
  } catch (err) {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    } else {
      onStateChange?.(false);
    }
    const detail = err instanceof Error ? err.message : String(err);
    const error = `Failed to prepare "${safeTitle}" for printing: ${detail}`;
    reportError(error, onNotify);
    return { ok: false, elementId, documentTitle: safeTitle, error };
  }
}
