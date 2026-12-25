import React, { useCallback, useEffect, useState } from 'react';
import { CloudOff, Download, Palette, RefreshCw, Save, Settings, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import {
  enqueueOfflineDraft,
  listOfflineDrafts,
  removeOfflineDraft,
  subscribeOfflineQueue,
  syncPendingOfflineDrafts,
  type OfflineDraft,
} from '../../lib/offlineSync.ts';
import {
  DEFAULT_CATALOG_CONFIG,
  getOrInitCatalogConfig,
  saveCatalogConfig,
} from '../../services/partyService.ts';
import { listBranches, listProducts, listWarehouses, updateCompanySettings } from '../../services/erpService.ts';
import { resolveCostingSettings } from '../../lib/integrationRules.ts';
import type { CatalogConfig } from '../../types/erp.ts';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';
import { InvoiceCustomizerPanel } from './InvoiceCustomizerPanel.tsx';

interface SystemSettingsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const SystemSettingsPage: React.FC<SystemSettingsPageProps> = ({ onNotify }) => {
  const { actor, profile, company, setCompanyState } = useAuth();
  const [section, setSection] = useState<'general' | 'invoice_template'>('general');
  const [marginForm, setMarginForm] = useState(() => resolveCostingSettings(company));
  const [savingMargins, setSavingMargins] = useState(false);

  useEffect(() => {
    setMarginForm(resolveCostingSettings(company));
  }, [company]);

  const handleSaveMargins = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !company) return;
    setSavingMargins(true);
    try {
      const updated = { ...company, ...marginForm };
      await updateCompanySettings(actor, company.id, updated);
      setCompanyState(updated);
      onNotify('success', 'Profit margin & discount approval threshold settings saved.');
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSavingMargins(false);
    }
  };
  const [config, setConfig] = useState<Omit<CatalogConfig, 'id' | 'companyId' | 'updatedAt' | 'updatedBy'>>(
    DEFAULT_CATALOG_CONFIG,
  );
  const [categoriesText, setCategoriesText] = useState('');
  const [modelsText, setModelsText] = useState('');
  const [coloursText, setColoursText] = useState('');
  const [unitsText, setUnitsText] = useState('');
  const [expenseCatsText, setExpenseCatsText] = useState('');
  const [drafts, setDrafts] = useState<OfflineDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);

  const [offlineNote, setOfflineNote] = useState({
    category: 'Assembly Consumables',
    description: '',
    amount: '500',
  });

  const canEdit = hasPermission(profile, 'settings', 'edit') || Boolean(profile?.isAdmin);

  const loadDrafts = useCallback(async () => {
    const list = await listOfflineDrafts();
    setDrafts(list);
  }, []);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const cfg = await getOrInitCatalogConfig(actor);
      setConfig({
        categories: cfg.categories,
        models: cfg.models,
        colours: cfg.colours,
        units: cfg.units,
        expenseCategories: cfg.expenseCategories,
        warrantyRules: cfg.warrantyRules,
      });
      setCategoriesText(cfg.categories.join(', '));
      setModelsText(cfg.models.join(', '));
      setColoursText(cfg.colours.join(', '));
      setUnitsText(cfg.units.join(', '));
      setExpenseCatsText(cfg.expenseCategories.join(', '));
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
    await loadDrafts();
  }, [actor, onNotify, loadDrafts]);

  useEffect(() => {
    void load();
    const unsub = subscribeOfflineQueue(() => {
      void loadDrafts();
    });
    return unsub;
  }, [load, loadDrafts]);

  const splitList = (text: string) =>
    text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setSaving(true);
    try {
      await saveCatalogConfig(actor, {
        categories: splitList(categoriesText),
        models: splitList(modelsText),
        colours: splitList(coloursText),
        units: splitList(unitsText).map((u) => u.toUpperCase()),
        expenseCategories: splitList(expenseCatsText),
        warrantyRules: config.warrantyRules,
      });
      onNotify('success', 'Configurable catalog lists & warranty rules saved.');
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleQueueOfflineExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offlineNote.description.trim()) {
      return onNotify('error', 'Enter expense description.');
    }
    await enqueueOfflineDraft({
      module: 'expenses',
      entityType: 'ExpenseRecord',
      label: `Offline Expense · ${offlineNote.category} (₹${offlineNote.amount})`,
      payload: {
        voucherNumber: `OFF-EXP-${Date.now().toString().slice(-6)}`,
        expenseDate: new Date().toISOString().slice(0, 10),
        category: offlineNote.category,
        description: offlineNote.description.trim(),
        amount: Number(offlineNote.amount) || 0,
        gstAmount: 0,
        totalAmount: Number(offlineNote.amount) || 0,
        paymentMode: 'Cash',
      },
    });
    setOfflineNote({ ...offlineNote, description: '' });
    onNotify('success', 'Draft saved in IndexedDB offline queue.');
  };

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      const res = await syncPendingOfflineDrafts();
      onNotify(
        'success',
        `Sync complete: ${res.syncedCount} synced, ${res.failedCount} failed.`,
      );
      await loadDrafts();
    } finally {
      setSyncing(false);
    }
  };

  const handleJsonBackup = async () => {
    if (!actor) return;
    setExportingBackup(true);
    try {
      const [branches, warehouses, products] = await Promise.all([
        listBranches(actor),
        listWarehouses(actor),
        listProducts(actor),
      ]);
      const payload = {
        exportedAt: new Date().toISOString(),
        company,
        catalogConfig: config,
        branches,
        warehouses,
        products,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `novan-motors-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('success', 'Company configuration & master JSON backup exported.');
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setExportingBackup(false);
    }
  };

  return (
    <div id="print-system-settings" className="space-y-6">
      <PrintHeader title="System Configuration Summary" subtitle="Catalog Lists, Warranty Rules & Sync Queue" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">System Settings, Configurable Lists & Offline Queue</h1>
            <p className="text-xs text-slate-500">
              Manage EV models, colours, units, warranty months, IndexedDB sync queue & JSON backup
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasPermission(profile, 'settings', 'print') && (
            <PrintButton
              targetId="print-system-settings"
              documentTitle="NOVAN-System-Settings"
              label="Print Settings"
              orientation="portrait"
              onNotify={onNotify}
            />
          )}
          <button
            type="button"
            onClick={() => void handleJsonBackup()}
            disabled={exportingBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingBackup ? 'Exporting...' : 'Export Master JSON Backup'}
          </button>
        </div>
      </div>

      {/* Settings Section Switcher */}
      <div className="no-print flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSection('general')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors ${
            section === 'general'
              ? 'bg-[#5B1026] text-white border-[#5B1026]'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
          }`}
        >
          <Settings className="w-3.5 h-3.5" /> Catalog, Margins & Offline Sync
        </button>
        <button
          type="button"
          onClick={() => setSection('invoice_template')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors ${
            section === 'invoice_template'
              ? 'bg-[#812238] text-white border-[#812238]'
              : 'bg-white text-[#812238] border-[#C8CDD4] hover:bg-[#F4F6F9]'
          }`}
        >
          <Palette className="w-3.5 h-3.5" /> Document Design (Global Templates)
        </button>
      </div>

      {section === 'invoice_template' ? (
        <InvoiceCustomizerPanel onNotify={onNotify} />
      ) : (
        <>
      {/* Configurable Catalog & Warranty Rules */}
      <form onSubmit={handleSaveConfig} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Configurable Product Lists & Warranty Duration Rules
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Product Categories (comma separated)
            </label>
            <textarea
              rows={2}
              value={categoriesText}
              onChange={(e) => setCategoriesText(e.target.value)}
              disabled={!canEdit}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              EV Vehicle Models (comma separated)
            </label>
            <textarea
              rows={2}
              value={modelsText}
              onChange={(e) => setModelsText(e.target.value)}
              disabled={!canEdit}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Colours (comma separated)
            </label>
            <input
              type="text"
              value={coloursText}
              onChange={(e) => setColoursText(e.target.value)}
              disabled={!canEdit}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Units of Measure (comma separated)
            </label>
            <input
              type="text"
              value={unitsText}
              onChange={(e) => setUnitsText(e.target.value)}
              disabled={!canEdit}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Expense Categories (comma separated)
            </label>
            <input
              type="text"
              value={expenseCatsText}
              onChange={(e) => setExpenseCatsText(e.target.value)}
              disabled={!canEdit}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-200">
          {(
            [
              ['vehicleMonths', 'Vehicle (Months)'],
              ['batteryMonths', 'Battery (Months)'],
              ['motorMonths', 'Motor (Months)'],
              ['controllerMonths', 'Controller (Months)'],
              ['chargerMonths', 'Charger (Months)'],
            ] as [keyof CatalogConfig['warrantyRules'], string][]
          ).map(([k, label]) => (
            <div key={k}>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">{label}</label>
              <input
                type="number"
                min={1}
                disabled={!canEdit}
                value={config.warrantyRules[k]}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    warrantyRules: {
                      ...config.warrantyRules,
                      [k]: Math.max(1, Number(e.target.value) || 1),
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          ))}
        </div>

        {canEdit && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        )}
      </form>

      {/* Offline Draft Queue & Replay */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleQueueOfflineExpense} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CloudOff className="w-4 h-4 text-[#7A0C1B]" /> Queue Offline Expense Draft
          </div>
          <p className="text-xs text-slate-500">
            Drafts are stored safely in IndexedDB with an idempotency key and auto-sync to Firestore when online.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select
              value={offlineNote.category}
              onChange={(e) => setOfflineNote({ ...offlineNote, category: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              {config.expenseCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
            <input
              type="text"
              required
              value={offlineNote.description}
              onChange={(e) => setOfflineNote({ ...offlineNote, description: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Amount (INR)</label>
            <input
              type="number"
              min={1}
              value={offlineNote.amount}
              onChange={(e) => setOfflineNote({ ...offlineNote, amount: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
          >
            Save to Offline Queue
          </button>
        </form>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              IndexedDB Offline Sync Queue ({drafts.length})
            </h2>
            <button
              type="button"
              onClick={() => void handleSyncAll()}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync Pending Now
            </button>
          </div>
          {drafts.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No offline drafts queued in this browser.
            </p>
          ) : (
            <div className="divide-y divide-slate-200">
              {drafts.map((d) => (
                <div key={d.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900">{d.label}</div>
                    <div className="text-[11px] text-slate-500 font-mono-tabular truncate">
                      Key: {d.idempotencyKey} · {d.createdAt.slice(0, 19).replace('T', ' ')}
                    </div>
                    {d.errorMessage && (
                      <div className="text-[11px] text-red-600">{d.errorMessage}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge
                      status={
                        d.status === 'synced'
                          ? 'accepted'
                          : d.status === 'failed'
                            ? 'failed'
                            : 'pending'
                      }
                      label={d.status}
                    />
                    <button
                      type="button"
                      onClick={() => void removeOfflineDraft(d.id).then(loadDrafts)}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Profit Margin & Sales Discount Approval Settings */}
      <form
        onSubmit={(e) => void handleSaveMargins(e)}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Profit Margin & Sales Discount Approval Settings
            </h2>
            <p className="text-xs text-slate-500">
              Shared defaults for the Accounts Costing Calculator and automatic HQ Sales Discount Approval gate.
            </p>
          </div>
          {canEdit && (
            <button
              type="submit"
              disabled={savingMargins || !company}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#460B1D] rounded-lg disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingMargins ? 'Saving...' : 'Save Margin Policy'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Default Overhead (%)</label>
            <input
              type="number"
              min={0}
              step="0.1"
              disabled={!canEdit}
              value={marginForm.defaultOverheadPercent}
              onChange={(e) => setMarginForm((p) => ({ ...p, defaultOverheadPercent: Number(e.target.value) || 0 }))}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Default Labour / Unit (₹)</label>
            <input
              type="number"
              min={0}
              disabled={!canEdit}
              value={marginForm.defaultLaborCostPerUnit}
              onChange={(e) => setMarginForm((p) => ({ ...p, defaultLaborCostPerUnit: Number(e.target.value) || 0 }))}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Default Transport / Unit (₹)</label>
            <input
              type="number"
              min={0}
              disabled={!canEdit}
              value={marginForm.defaultTransportCostPerUnit}
              onChange={(e) => setMarginForm((p) => ({ ...p, defaultTransportCostPerUnit: Number(e.target.value) || 0 }))}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Warranty Reserve (%)</label>
            <input
              type="number"
              min={0}
              step="0.1"
              disabled={!canEdit}
              value={marginForm.defaultWarrantyReservePercent}
              onChange={(e) => setMarginForm((p) => ({ ...p, defaultWarrantyReservePercent: Number(e.target.value) || 0 }))}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Default Dealer Margin (%)</label>
            <input
              type="number"
              min={0}
              step="0.1"
              disabled={!canEdit}
              value={marginForm.defaultDealerMarginPercent}
              onChange={(e) => setMarginForm((p) => ({ ...p, defaultDealerMarginPercent: Number(e.target.value) || 0 }))}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Company Profit (%)</label>
            <input
              type="number"
              min={0}
              step="0.1"
              disabled={!canEdit}
              value={marginForm.defaultTargetProfitPercent}
              onChange={(e) => setMarginForm((p) => ({ ...p, defaultTargetProfitPercent: Number(e.target.value) || 0 }))}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Max Auto-Approved Sales Discount (%) — Higher Discounts Require HQ Approval
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.5"
              disabled={!canEdit}
              value={marginForm.maxAutoDiscountPercent}
              onChange={(e) => setMarginForm((p) => ({ ...p, maxAutoDiscountPercent: Number(e.target.value) || 0 }))}
              className="w-full px-3 py-2 text-xs font-mono-tabular border border-[#D4AF75] bg-[#FAF5F0]/50 rounded-lg disabled:bg-slate-50"
            />
          </div>
        </div>
      </form>
        </>
      )}
    </div>
  );
};
