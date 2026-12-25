import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, Download, Printer, Save } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildTabularReportDocument } from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr } from '../../lib/validators.ts';
import {
  calculateVehicleCosting,
  resolveCostingSettings,
} from '../../lib/integrationRules.ts';
import { listBoms } from '../../services/manufacturingService.ts';
import { listVehicleModels } from '../../services/vehicleConfigService.ts';
import { listCostingSheets, saveCostingSheet } from '../../services/integrationService.ts';
import type { BillOfMaterials, CostingSheet, VehicleModel } from '../../types/erp.ts';

interface CostingCalculatorPanelProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const CostingCalculatorPanel: React.FC<CostingCalculatorPanelProps> = ({ onNotify }) => {
  const { actor, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [boms, setBoms] = useState<BillOfMaterials[]>([]);
  const [sheets, setSheets] = useState<CostingSheet[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const defaults = useMemo(() => resolveCostingSettings(company), [company]);

  const [selectedModelId, setSelectedModelId] = useState('');
  const [selectedBomId, setSelectedBomId] = useState('');
  const [bomMaterialCost, setBomMaterialCost] = useState('0');
  const [overheadPercent, setOverheadPercent] = useState(String(defaults.defaultOverheadPercent));
  const [laborCostPerUnit, setLaborCostPerUnit] = useState(String(defaults.defaultLaborCostPerUnit));
  const [transportCostPerUnit, setTransportCostPerUnit] = useState(String(defaults.defaultTransportCostPerUnit));
  const [warrantyReservePercent, setWarrantyReservePercent] = useState(
    String(defaults.defaultWarrantyReservePercent),
  );
  const [dealerMarginPercent, setDealerMarginPercent] = useState(
    String(defaults.defaultDealerMarginPercent),
  );
  const [targetProfitPercent, setTargetProfitPercent] = useState(
    String(defaults.defaultTargetProfitPercent),
  );
  const [gstPercent, setGstPercent] = useState('5');
  const [remarks, setRemarks] = useState('');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [m, b, s] = await Promise.all([
        listVehicleModels(actor),
        listBoms(actor),
        listCostingSheets(actor),
      ]);
      setModels(m);
      setBoms(b);
      setSheets(s);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSelectModel = (modelId: string) => {
    setSelectedModelId(modelId);
    const model = models.find((m) => m.id === modelId);
    if (!model) return;
    const matchedBom =
      boms.find(
        (b) =>
          b.vlModelId === model.id ||
          (b.vehicleModel &&
            model.modelName &&
            b.vehicleModel.toLowerCase().includes(model.modelName.toLowerCase())),
      ) ?? null;
    if (matchedBom) {
      setSelectedBomId(matchedBom.id);
      setBomMaterialCost(String(matchedBom.totalStandardCost || 0));
    } else {
      setSelectedBomId('');
    }
  };

  const handleSelectBom = (bomId: string) => {
    setSelectedBomId(bomId);
    const bom = boms.find((b) => b.id === bomId);
    if (bom) {
      setBomMaterialCost(String(bom.totalStandardCost || 0));
    }
  };

  const calc = useMemo(
    () =>
      calculateVehicleCosting({
        bomMaterialCost: Number(bomMaterialCost) || 0,
        overheadPercent: Number(overheadPercent) || 0,
        laborCostPerUnit: Number(laborCostPerUnit) || 0,
        transportCostPerUnit: Number(transportCostPerUnit) || 0,
        warrantyReservePercent: Number(warrantyReservePercent) || 0,
        dealerMarginPercent: Number(dealerMarginPercent) || 0,
        targetProfitPercent: Number(targetProfitPercent) || 0,
        gstPercent: Number(gstPercent) || 0,
      }),
    [
      bomMaterialCost,
      overheadPercent,
      laborCostPerUnit,
      transportCostPerUnit,
      warrantyReservePercent,
      dealerMarginPercent,
      targetProfitPercent,
      gstPercent,
    ],
  );

  const selectedModel = models.find((m) => m.id === selectedModelId);
  const selectedBom = boms.find((b) => b.id === selectedBomId);

  const handleSaveSheet = async () => {
    if (!actor) return;
    if (!selectedModel && !selectedBom) {
      return onNotify('error', 'Select a VL Model or BOM before saving a costing sheet.');
    }
    setSaving(true);
    try {
      const sheetNumber = `CST-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
      const id = `cst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      await saveCostingSheet(
        actor,
        {
          id,
          sheetNumber,
          costingDate: new Date().toISOString().slice(0, 10),
          vlModelId: selectedModel?.id || '',
          vlModelCode: selectedModel?.modelCode || '',
          vlModelName: selectedModel?.modelName || selectedBom?.vehicleModel || 'EV Model',
          bomId: selectedBom?.id || '',
          bomVersion: selectedBom?.revision || '',
          ...calc,
          remarks,
          status: 'Active',
        },
        true,
      );
      onNotify('success', `Costing sheet ${sheetNumber} saved.`);
      setRemarks('');
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handlePrintBreakdown = () => {
    openPrintPreview(
      buildTabularReportDocument({
        id: `costing-${selectedModel?.id || 'manual'}-${Date.now()}`,
        filenamePrefix: `NOVAN-Costing-${selectedModel?.modelCode || 'Sheet'}`,
        title: `Vehicle Costing Sheet — ${selectedModel?.modelName || selectedBom?.vehicleModel || 'EV Model'}`,
        subtitle: `BOM: ${selectedBom?.bomCode || 'Manual'} · Profit Margin: ${calc.netProfitMarginPercent}%`,
        companyLegalName: company?.legalName || company?.name,
        columns: [
          { key: 'component', label: 'Cost Component', align: 'left' },
          { key: 'rate', label: 'Rate / Basis', align: 'right' },
          { key: 'amount', label: 'Amount (INR)', align: 'right' },
        ],
        rows: [
          { cells: { component: 'BOM Material Cost', rate: 'BOM Standard', amount: formatInr(calc.bomMaterialCost) } },
          { cells: { component: 'Factory Overhead', rate: `${calc.overheadPercent}%`, amount: formatInr(calc.overheadAmount) } },
          { cells: { component: 'Assembly Labour Cost', rate: 'Per Unit', amount: formatInr(calc.laborCostPerUnit) } },
          { cells: { component: 'Transport / Logistics', rate: 'Per Unit', amount: formatInr(calc.transportCostPerUnit) } },
          { cells: { component: 'Warranty Reserve', rate: `${calc.warrantyReservePercent}%`, amount: formatInr(calc.warrantyReserveAmount) } },
          { cells: { component: 'Total Factory Cost', rate: 'Subtotal', amount: formatInr(calc.totalFactoryCost) } },
          { cells: { component: 'Target Company Profit', rate: `${calc.targetProfitPercent}%`, amount: formatInr(calc.targetProfitAmount) } },
          { cells: { component: 'Dealer Margin', rate: `${calc.dealerMarginPercent}%`, amount: formatInr(calc.dealerMarginAmount) } },
          { cells: { component: 'Ex-Showroom Base Price', rate: 'Taxable', amount: formatInr(calc.exShowroomBasePrice) } },
          { cells: { component: 'GST', rate: `${calc.gstPercent}%`, amount: formatInr(calc.gstAmount) } },
          { cells: { component: 'Final Selling Price', rate: 'MRP / On-Invoice', amount: formatInr(calc.finalSellingPrice) } },
        ],
      }),
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#5B1026]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Vehicle Costing Calculator & Margin Simulator
              </h2>
              <p className="text-xs text-slate-500">
                Connected directly to VL Model Master, BOM standard costs, and Master Admin margin defaults.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handlePrintBreakdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD6]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Sheet
            </button>
            <button
              type="button"
              onClick={() => void handleSaveSheet()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#460B1D] rounded-lg disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Costing Sheet'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">VL Vehicle Model</label>
              <select
                value={selectedModelId}
                onChange={(e) => handleSelectModel(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Select VL Model --</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.modelCode} · {m.modelName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Linked BOM</label>
              <select
                value={selectedBomId}
                onChange={(e) => handleSelectBom(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Manual / Select BOM --</option>
                {boms.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bomCode} ({b.vehicleModel}) — {formatInr(b.totalStandardCost)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">BOM Material Cost (₹)</label>
              <input
                type="number"
                min={0}
                value={bomMaterialCost}
                onChange={(e) => setBomMaterialCost(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Overhead (%)</label>
              <input
                type="number"
                min={0}
                step="0.1"
                value={overheadPercent}
                onChange={(e) => setOverheadPercent(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Labour / Unit (₹)</label>
              <input
                type="number"
                min={0}
                value={laborCostPerUnit}
                onChange={(e) => setLaborCostPerUnit(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Transport / Unit (₹)</label>
              <input
                type="number"
                min={0}
                value={transportCostPerUnit}
                onChange={(e) => setTransportCostPerUnit(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warranty Reserve (%)</label>
              <input
                type="number"
                min={0}
                step="0.1"
                value={warrantyReservePercent}
                onChange={(e) => setWarrantyReservePercent(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Profit (%)</label>
              <input
                type="number"
                min={0}
                step="0.1"
                value={targetProfitPercent}
                onChange={(e) => setTargetProfitPercent(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dealer Margin (%)</label>
              <input
                type="number"
                min={0}
                step="0.1"
                value={dealerMarginPercent}
                onChange={(e) => setDealerMarginPercent(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GST Rate (%)</label>
              <select
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="5">5% (EV Vehicle)</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Remarks / Pricing Notes</label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="e.g. Festive batch pricing, lithium pack update..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#D4AF75]/70 bg-[#FAF6F5] p-4 space-y-2 text-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#5B1026] pb-1 border-b border-[#D4AF75]/50">
              Live Cost & Margin Summary
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">BOM Material</span>
              <span className="font-mono-tabular font-medium">{formatInr(calc.bomMaterialCost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Overhead ({calc.overheadPercent}%)</span>
              <span className="font-mono-tabular">{formatInr(calc.overheadAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Labour + Transport</span>
              <span className="font-mono-tabular">
                {formatInr(calc.laborCostPerUnit + calc.transportCostPerUnit)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Warranty Reserve ({calc.warrantyReservePercent}%)</span>
              <span className="font-mono-tabular">{formatInr(calc.warrantyReserveAmount)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-200 font-semibold text-slate-900">
              <span>Total Factory Cost</span>
              <span className="font-mono-tabular">{formatInr(calc.totalFactoryCost)}</span>
            </div>
            <div className="flex justify-between text-emerald-700 font-medium">
              <span>Target Profit ({calc.targetProfitPercent}%)</span>
              <span className="font-mono-tabular">{formatInr(calc.targetProfitAmount)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>Dealer Margin ({calc.dealerMarginPercent}%)</span>
              <span className="font-mono-tabular">{formatInr(calc.dealerMarginAmount)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-200 font-semibold">
              <span>Ex-Showroom Base</span>
              <span className="font-mono-tabular">{formatInr(calc.exShowroomBasePrice)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>GST ({calc.gstPercent}%)</span>
              <span className="font-mono-tabular">{formatInr(calc.gstAmount)}</span>
            </div>
            <div className="flex justify-between p-2.5 mt-2 rounded-lg bg-[#5B1026] text-white font-bold text-sm">
              <span>Selling Price</span>
              <span className="font-mono-tabular">{formatInr(calc.finalSellingPrice)}</span>
            </div>
            <div className="text-center text-[11px] font-semibold text-emerald-700 pt-1">
              Net Margin on Base Price: {calc.netProfitMarginPercent}%
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Saved Costing Sheets ({sheets.length})
          </h3>
          {sheets.length > 0 && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-costing-sheets',
                  [
                    { key: 'sheetNumber', label: 'Sheet No' },
                    { key: 'costingDate', label: 'Date' },
                    { key: 'vlModelName', label: 'Model' },
                    { key: 'bomMaterialCost', label: 'BOM Cost' },
                    { key: 'totalFactoryCost', label: 'Factory Cost' },
                    { key: 'targetProfitAmount', label: 'Profit' },
                    { key: 'exShowroomBasePrice', label: 'Ex-Showroom' },
                    { key: 'finalSellingPrice', label: 'Final Price' },
                    { key: 'netProfitMarginPercent', label: 'Margin %' },
                  ],
                  sheets as unknown as Record<string, unknown>[],
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
        </div>
        {loading ? (
          <div className="p-6 text-xs text-slate-500 text-center">Loading costing sheets...</div>
        ) : sheets.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 text-center">
            No saved costing sheets yet. Select a VL Model above and click Save Costing Sheet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 text-left">Sheet No.</th>
                  <th className="px-4 py-2.5 text-left">Model & BOM</th>
                  <th className="px-4 py-2.5 text-right">Factory Cost</th>
                  <th className="px-4 py-2.5 text-right">Ex-Showroom</th>
                  <th className="px-4 py-2.5 text-right">Final Price</th>
                  <th className="px-4 py-2.5 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sheets.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold text-slate-900">
                      {s.sheetNumber}
                      <div className="text-[10px] text-slate-500 font-normal">{s.costingDate}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{s.vlModelName}</div>
                      <div className="text-[10px] text-slate-500">{s.bomVersion || 'Manual BOM'}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">{formatInr(s.totalFactoryCost)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular">{formatInr(s.exShowroomBasePrice)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular font-bold text-[#5B1026]">
                      {formatInr(s.finalSellingPrice)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular text-emerald-700 font-semibold">
                      {s.netProfitMarginPercent}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
