import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  listInvoiceSettings,
  resetInvoiceSettingsToDefault,
  saveInvoiceSettings,
} from '../services/invoiceSettingsService.ts';
import {
  resolveInvoiceSettings,
  type EditableInvoiceSettings,
} from '../lib/invoiceSettings.ts';
import type { InvoiceSettings } from '../types/erp.ts';

interface InvoiceSettingsContextValue {
  allSettings: InvoiceSettings[];
  globalSettings: InvoiceSettings | null;
  loading: boolean;
  refreshSettings: () => Promise<void>;
  getEffective: (branchId?: string) => EditableInvoiceSettings;
  saveSettings: (draft: EditableInvoiceSettings) => Promise<InvoiceSettings>;
  resetSettings: (branchId?: string, scopeLabel?: string) => Promise<InvoiceSettings>;
}

const InvoiceSettingsContext = createContext<InvoiceSettingsContextValue | null>(null);

export const InvoiceSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { actor, company } = useAuth();
  const [allSettings, setAllSettings] = useState<InvoiceSettings[]>([]);
  const [loading, setLoading] = useState(false);

  const refreshSettings = useCallback(async () => {
    if (!actor?.companyId) {
      setAllSettings([]);
      return;
    }
    setLoading(true);
    try {
      const list = await listInvoiceSettings(actor);
      setAllSettings(list);
    } catch {
      // Keep graceful defaults if collection isn't populated yet
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings]);

  const globalSettings = allSettings.find((s) => !s.branchId) ?? null;

  const getEffective = useCallback(
    (branchId?: string): EditableInvoiceSettings => {
      const branchMatch = branchId
        ? allSettings.find((s) => s.branchId === branchId)
        : undefined;
      return resolveInvoiceSettings(branchMatch ?? globalSettings, company);
    },
    [allSettings, globalSettings, company],
  );

  const saveSettings = useCallback(
    async (draft: EditableInvoiceSettings): Promise<InvoiceSettings> => {
      if (!actor) throw new Error('You must be signed in to save invoice settings.');
      const saved = await saveInvoiceSettings(actor, draft);
      setAllSettings((prev) => {
        const idx = prev.findIndex((p) => p.id === saved.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }
        return [...prev, saved];
      });
      return saved;
    },
    [actor],
  );

  const resetSettings = useCallback(
    async (branchId = '', scopeLabel = 'All Branches (Global Default)'): Promise<InvoiceSettings> => {
      if (!actor) throw new Error('You must be signed in to reset invoice settings.');
      const saved = await resetInvoiceSettingsToDefault(actor, branchId, scopeLabel);
      setAllSettings((prev) => {
        const idx = prev.findIndex((p) => p.id === saved.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }
        return [...prev, saved];
      });
      return saved;
    },
    [actor],
  );

  return (
    <InvoiceSettingsContext.Provider
      value={{
        allSettings,
        globalSettings,
        loading,
        refreshSettings,
        getEffective,
        saveSettings,
        resetSettings,
      }}
    >
      {children}
    </InvoiceSettingsContext.Provider>
  );
};

export function useOptionalInvoiceSettings(): InvoiceSettingsContextValue | null {
  return useContext(InvoiceSettingsContext);
}

export function useInvoiceSettings(): InvoiceSettingsContextValue {
  const ctx = useContext(InvoiceSettingsContext);
  if (!ctx) {
    throw new Error('useInvoiceSettings must be used within InvoiceSettingsProvider');
  }
  return ctx;
}
