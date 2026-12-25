import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, Plus, Printer, QrCode, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { listVehicleSerials } from '../../services/manufacturingService.ts';
import { getOrInitCatalogConfig } from '../../services/partyService.ts';
import {
  createSmartCard,
  listSmartCards,
  recordSmartCardPrint,
} from '../../services/dispatchServiceWarrantyService.ts';
import {
  buildSmartCardSheetDocument,
  buildTabularReportDocument,
} from '../../utils/printAdapters.ts';
import type { SmartCardRecord, VehicleSerial } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { BrandLogo } from '../../components/common/BrandLogo.tsx';
import { QrCodeDisplay } from '../../components/common/QrCodeDisplay.tsx';

interface SmartCardPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr || Date.now());
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

export const SmartCardPage: React.FC<SmartCardPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [cards, setCards] = useState<SmartCardRecord[]>([]);
  const [serials, setSerials] = useState<VehicleSerial[]>([]);
  const [vehicleWarrantyMonths, setVehicleWarrantyMonths] = useState(12);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [previewCard, setPreviewCard] = useState<SmartCardRecord | null>(null);
  const [qrLookup, setQrLookup] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    cardNumber: '',
    vehicleSerialId: '',
    dealerName: '',
    customerName: '',
    invoiceNumber: '',
    saleDate: new Date().toISOString().slice(0, 10),
    warrantyStartDate: new Date().toISOString().slice(0, 10),
    warrantyEndDate: addMonths(new Date().toISOString().slice(0, 10), 12),
  });

  const canAdd = hasPermission(profile, 'smart_card', 'add');
  const canPrint = hasPermission(profile, 'smart_card', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [sc, ser, cfg] = await Promise.all([
        listSmartCards(actor),
        listVehicleSerials(actor),
        getOrInitCatalogConfig(actor),
      ]);
      setCards(sc);
      setSerials(ser);
      setVehicleWarrantyMonths(cfg.warrantyRules.vehicleMonths || 12);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    const first = serials[0];
    const start = first?.saleDate || new Date().toISOString().slice(0, 10);
    setForm({
      cardNumber: `NM-SC-${new Date().getFullYear()}-${String(cards.length + 1).padStart(4, '0')}`,
      vehicleSerialId: first?.id ?? '',
      dealerName: first?.dealerName ?? '',
      customerName: first?.customerName ?? '',
      invoiceNumber: first?.invoiceNumber ?? '',
      saleDate: start,
      warrantyStartDate: start,
      warrantyEndDate: addMonths(start, vehicleWarrantyMonths),
    });
    setCreateOpen(true);
  };

  const handleSerialSelect = (serialId: string) => {
    const ser = serials.find((s) => s.id === serialId);
    const start = ser?.saleDate || form.saleDate;
    setForm((f) => ({
      ...f,
      vehicleSerialId: serialId,
      dealerName: ser?.dealerName ?? '',
      customerName: ser?.customerName ?? '',
      invoiceNumber: ser?.invoiceNumber ?? '',
      saleDate: start,
      warrantyStartDate: start,
      warrantyEndDate: addMonths(start, vehicleWarrantyMonths),
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const ser = serials.find((s) => s.id === form.vehicleSerialId);
    if (!ser) return onNotify('error', 'Select a registered vehicle chassis serial.');

    setSaving(true);
    try {
      await createSmartCard(actor, {
        cardNumber: form.cardNumber.trim().toUpperCase(),
        vehicleSerialId: ser.id,
        vehicleNumber: ser.vehicleNumber,
        chassisNumber: ser.chassisNumber,
        motorNumber: ser.motorNumber,
        controllerDetails: `${ser.controllerNumber} ${ser.controllerDetails}`.trim(),
        batteryDetails: `${ser.batteryNumber} ${ser.batteryDetails}`.trim(),
        vehicleModel: ser.vehicleModel,
        colour: ser.colour,
        dealerName: form.dealerName.trim() || ser.dealerName || 'NOVAN Authorized Dealer',
        customerName: form.customerName.trim() || ser.customerName || 'Registered Owner',
        invoiceNumber: form.invoiceNumber.trim() || ser.invoiceNumber || '—',
        saleDate: form.saleDate,
        warrantyStartDate: form.warrantyStartDate,
        warrantyEndDate: form.warrantyEndDate,
        reprintCount: 0,
      });
      onNotify('success', `CR80 Smart Card ${form.cardNumber} generated.`);
      setCreateOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const logSmartCardPrint = (card: SmartCardRecord) => {
    if (actor && canPrint) {
      void recordSmartCardPrint(actor, card)
        .then(() => load())
        .catch((err) => {
          onNotify('error', extractFriendlyError(err));
        });
    }
  };

  const verifiedCard = useMemo(() => {
    const q = qrLookup.trim().toUpperCase();
    if (!q) return null;
    return cards.find(
      (c) =>
        c.cardNumber.toUpperCase() === q ||
        c.chassisNumber.toUpperCase() === q ||
        c.vehicleNumber.toUpperCase() === q ||
        q.includes(c.chassisNumber.toUpperCase()),
    );
  }, [cards, qrLookup]);

  const columns: TableColumn<SmartCardRecord>[] = [
    {
      key: 'card',
      header: 'Smart Card & Model',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.cardNumber}</div>
          <div className="text-xs text-slate-500">
            {r.vehicleModel} ({r.colour})
          </div>
        </div>
      ),
    },
    {
      key: 'serials',
      header: 'Vehicle / Chassis / Motor',
      render: (r) => (
        <div className="font-mono-tabular text-xs">
          <div className="font-semibold text-slate-900">CH: {r.chassisNumber}</div>
          <div className="text-slate-500">VEH: {r.vehicleNumber} · MOT: {r.motorNumber}</div>
        </div>
      ),
    },
    {
      key: 'owner',
      header: 'Customer / Dealer',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.customerName}</div>
          <div className="text-xs text-slate-500">{r.dealerName} · Inv: {r.invoiceNumber}</div>
        </div>
      ),
    },
    {
      key: 'war',
      header: 'Warranty & Prints',
      render: (r) => (
        <div className="font-mono-tabular text-xs">
          <div>{r.warrantyStartDate} → {r.warrantyEndDate}</div>
          <div className="text-slate-500">Prints: {r.reprintCount || 0}</div>
        </div>
      ),
    },
    {
      key: 'act',
      header: 'CR80 Card',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5 justify-end">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildSmartCardSheetDocument(r, {
                    companyLegalName: company?.legalName || company?.name,
                  }),
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75] rounded-md hover:bg-[#FAF5F0]"
              title="Open A4 Verification Sheet Print Preview & PDF"
            >
              <Printer className="w-3.5 h-3.5" /> A4 Sheet
            </button>
          )}
          <button
            type="button"
            onClick={() => setPreviewCard(r)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#7A0C1B] border border-[#7A0C1B]/30 rounded-md hover:bg-[#7A0C1B]/5"
          >
            <Printer className="w-3.5 h-3.5" /> CR80 Card
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Vehicle PVC Smart Card (CR80)</h1>
            <p className="text-xs text-slate-500">
              {cards.length} smart cards · Standard CR80 (85.60 × 53.98 mm) Front & Back with QR Verification
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildTabularReportDocument({
                    id: 'smart-cards-register',
                    title: 'EV Smart Card Issuance Register',
                    subtitle: `${cards.length} Issued CR80 Ownership Cards`,
                    filenamePrefix: 'NOVAN_SMART_CARDS_REGISTER',
                    orientation: 'landscape',
                    columns: [
                      { key: 'card', label: 'Card No.', align: 'left', widthPct: 16, mono: true },
                      { key: 'ch', label: 'Chassis No.', align: 'left', widthPct: 18, mono: true },
                      { key: 'mod', label: 'Model & Colour', align: 'left', widthPct: 18 },
                      { key: 'owner', label: 'Owner / Dealer', align: 'left', widthPct: 22 },
                      { key: 'war', label: 'Warranty Valid', align: 'center', widthPct: 16, mono: true },
                      { key: 'pr', label: 'Prints', align: 'right', widthPct: 10, mono: true },
                    ],
                    rows: cards.map((c) => ({
                      cells: {
                        card: c.cardNumber,
                        ch: c.chassisNumber,
                        mod: `${c.vehicleModel} (${c.colour})`,
                        owner: `${c.customerName} / ${c.dealerName}`,
                        war: `${c.warrantyStartDate} to ${c.warrantyEndDate}`,
                        pr: c.reprintCount || 0,
                      },
                    })),
                    companyLegalName: company?.legalName || company?.name,
                  }),
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD9]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Issue Smart Card
            </button>
          )}
        </div>
      </div>

      {/* QR / Serial Instant Lookup Box */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 shrink-0">
            <QrCode className="w-4 h-4 text-[#7A0C1B]" /> QR / Chassis Verification Lookup:
          </div>
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={qrLookup}
              onChange={(e) => setQrLookup(e.target.value)}
              placeholder="Scan or enter Card No, Chassis No, or Vehicle No..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          {qrLookup.trim() && (
            <div className="text-xs">
              {verifiedCard ? (
                <span className="text-emerald-700 font-semibold">
                  Verified: {verifiedCard.cardNumber} · {verifiedCard.customerName} (Warranty till{' '}
                  {verifiedCard.warrantyEndDate})
                </span>
              ) : (
                <span className="text-red-600 font-medium">No matching Smart Card found.</span>
              )}
            </div>
          )}
        </div>
      </div>

      <DataTable
        data={cards}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search card number, chassis, motor, customer, dealer..."
        searchFilter={(r, q) =>
          r.cardNumber.toLowerCase().includes(q) ||
          r.chassisNumber.toLowerCase().includes(q) ||
          r.motorNumber.toLowerCase().includes(q) ||
          r.customerName.toLowerCase().includes(q) ||
          r.dealerName.toLowerCase().includes(q)
        }
      />

      {/* Issue Smart Card Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Generate Vehicle CR80 Smart Card" maxWidthClass="max-w-2xl">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Smart Card No. *</label>
              <input
                type="text"
                required
                value={form.cardNumber}
                onChange={(e) => setForm({ ...form, cardNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Chassis Serial *</label>
              <select
                required
                value={form.vehicleSerialId}
                onChange={(e) => handleSerialSelect(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Registered Vehicle</option>
                {serials.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.chassisNumber} · {s.vehicleModel} ({s.vehicleNumber})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer / Owner Name</label>
              <input
                type="text"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Authorized Dealer</label>
              <input
                type="text"
                value={form.dealerName}
                onChange={(e) => setForm({ ...form, dealerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number</label>
              <input
                type="text"
                value={form.invoiceNumber}
                onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sale Date</label>
              <input
                type="date"
                value={form.saleDate}
                onChange={(e) => setForm({ ...form, saleDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warranty Start</label>
              <input
                type="date"
                value={form.warrantyStartDate}
                onChange={(e) => setForm({ ...form, warrantyStartDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warranty Valid Until</label>
              <input
                type="date"
                value={form.warrantyEndDate}
                onChange={(e) => setForm({ ...form, warrantyEndDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Generating...' : 'Generate Smart Card'}
            </button>
          </div>
        </form>
      </Modal>

      {/* CR80 PVC Smart Card Preview (85.60 x 53.98 mm Front & Back) */}
      <Modal
        open={Boolean(previewCard)}
        onClose={() => setPreviewCard(null)}
        title={`CR80 Smart Card · ${previewCard?.cardNumber ?? ''}`}
        maxWidthClass="max-w-4xl"
        printable
        footer={
          previewCard && canPrint ? (
            <PrintButton
              targetId="print-cr80-smart-card"
              documentTitle={`Smart-Card-${previewCard.cardNumber}`}
              label="Print CR80 Card (Front & Back)"
              variant="primary"
              paperSize="cr80"
              orientation="landscape"
              onNotify={onNotify}
              onAfterPrint={() => logSmartCardPrint(previewCard)}
            />
          ) : null
        }
      >
        {previewCard && (
          <div id="print-cr80-smart-card" className="flex flex-wrap items-center justify-center gap-6 py-2">
            {/* FRONT SIDE: 85.60mm x 53.98mm */}
            <div className="cr80-card relative overflow-hidden rounded-xl border border-slate-300 bg-gradient-to-br from-[#111827] via-[#1f2937] to-[#4a0812] text-white p-3.5 shadow-md flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BrandLogo src={company?.logoUrl} width={36} height={36} />
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold tracking-wide truncate">
                      {company?.name || 'NOVAN MOTORS'}
                    </div>
                    <div className="text-[9px] text-slate-300 uppercase tracking-wider">
                      EV Ownership Smart Card
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono-tabular">
                  <div className="text-[9px] text-slate-300">CARD NO.</div>
                  <div className="text-[10px] font-bold text-amber-300">{previewCard.cardNumber}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[9.5px] my-1">
                <div>
                  <div className="text-slate-400 text-[8px] uppercase">Model / Colour</div>
                  <div className="font-semibold truncate">{previewCard.vehicleModel} · {previewCard.colour}</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[8px] uppercase">Vehicle No.</div>
                  <div className="font-mono-tabular font-semibold truncate">{previewCard.vehicleNumber}</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[8px] uppercase">Chassis Number</div>
                  <div className="font-mono-tabular font-bold text-white truncate">{previewCard.chassisNumber}</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[8px] uppercase">Motor Number</div>
                  <div className="font-mono-tabular truncate">{previewCard.motorNumber || '—'}</div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-white/15 pt-1.5 text-[9px]">
                <div className="truncate pr-2">
                  <span className="text-slate-400">Owner: </span>
                  <span className="font-semibold">{previewCard.customerName}</span>
                </div>
                <div className="font-mono-tabular text-emerald-300 shrink-0">
                  Valid: {previewCard.warrantyEndDate}
                </div>
              </div>
            </div>

            {/* BACK SIDE: 85.60mm x 53.98mm */}
            <div className="cr80-card relative overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 p-3.5 shadow-md flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1 text-[9px] min-w-0 flex-1">
                  <div className="text-[10px] font-bold text-[#7A0C1B] uppercase">
                    Technical & Warranty Record
                  </div>
                  <div className="truncate">
                    <strong>Battery:</strong> <span className="font-mono-tabular">{previewCard.batteryDetails || '—'}</span>
                  </div>
                  <div className="truncate">
                    <strong>Controller:</strong> <span className="font-mono-tabular">{previewCard.controllerDetails || '—'}</span>
                  </div>
                  <div className="truncate">
                    <strong>Dealer:</strong> {previewCard.dealerName}
                  </div>
                  <div className="font-mono-tabular">
                    <strong>Invoice:</strong> {previewCard.invoiceNumber} ({previewCard.saleDate})
                  </div>
                  <div className="font-mono-tabular">
                    <strong>Warranty:</strong> {previewCard.warrantyStartDate} to {previewCard.warrantyEndDate}
                  </div>
                </div>
                <QrCodeDisplay
                  value={`NOVAN|${previewCard.cardNumber}|${previewCard.chassisNumber}|${previewCard.motorNumber}|${previewCard.warrantyEndDate}`}
                  size={74}
                />
              </div>

              <div className="border-t border-slate-200 pt-1.5 flex items-center justify-between text-[8px] text-slate-500">
                <span className="truncate">
                  {company?.name || 'NOVAN MOTORS'} · {company?.phone || ''}
                </span>
                <span className="font-mono-tabular shrink-0">Reprint #{previewCard.reprintCount || 0}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
