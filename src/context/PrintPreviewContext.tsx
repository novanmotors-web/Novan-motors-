import React, { createContext, useCallback, useContext, useState } from 'react';
import type { PrintableDocument } from '../types/printDocument.ts';

interface PrintPreviewContextValue {
  activeDocument: PrintableDocument | null;
  openPrintPreview: (doc: PrintableDocument) => void;
  closePrintPreview: () => void;
}

const PrintPreviewContext = createContext<PrintPreviewContextValue | null>(null);

export const PrintPreviewProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeDocument, setActiveDocument] = useState<PrintableDocument | null>(null);

  const openPrintPreview = useCallback((doc: PrintableDocument) => {
    setActiveDocument(doc);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const closePrintPreview = useCallback(() => {
    setActiveDocument(null);
  }, []);

  return (
    <PrintPreviewContext.Provider
      value={{ activeDocument, openPrintPreview, closePrintPreview }}
    >
      {children}
    </PrintPreviewContext.Provider>
  );
};

export function usePrintPreview(): PrintPreviewContextValue {
  const ctx = useContext(PrintPreviewContext);
  if (!ctx) {
    throw new Error('usePrintPreview must be used within PrintPreviewProvider');
  }
  return ctx;
}
