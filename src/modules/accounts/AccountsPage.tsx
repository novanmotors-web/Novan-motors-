import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Download, Plus, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildJournalVoucherDocument } from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { round2 } from '../../lib/gstEngine.ts';
import { formatInr } from '../../lib/validators.ts';
import {
  listAccountsAndInit,
  listJournalEntries,
  postJournalEntry,
  reverseJournalEntry,
  saveAccountHead,
} from '../../services/salesFinanceService.ts';
import { listServiceJobs } from '../../services/dispatchServiceWarrantyService.ts';
import { approveOrRejectServiceBill } from '../../services/integrationService.ts';
import { CostingCalculatorPanel } from './CostingCalculatorPanel.tsx';
import type { AccountHead, JournalEntry, JournalEntryLine, ServiceJob } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface AccountsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const AccountsPage: React.FC<AccountsPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [tab, setTab] = useState<'journals' | 'trial' | 'pnl' | 'bs' | 'coa' | 'costing' | 'service_bills'>('journals');
  const [accounts, setAccounts] = useState<AccountHead[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [serviceJobs, setServiceJobs] = useState<ServiceJob[]>([]);
  const [loading, setLoading] = useState(true);

  const [jModal, setJModal] = useState(false);
  const [coaModal, setCoaModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [jForm, setJForm] = useState({
    voucherNumber: '',
    voucherType: 'Journal' as JournalEntry['voucherType'],
    entryDate: new Date().toISOString().slice(0, 10),
    narration: '',
  });
  const [jLines, setJLines] = useState<JournalEntryLine[]>([]);

  const [coaForm, setCoaForm] = useState({
    code: '',
    name: '',
    accountType: 'Asset' as AccountHead['accountType'],
    openingBalance: '0',
  });

  const canPost = hasPermission(profile, 'accounts', 'add') || hasPermission(profile, 'accounts', 'post');
  const canExport = hasPermission(profile, 'accounts', 'export');
  const canPrint = hasPermission(profile, 'accounts', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [coa, jrn, jobs] = await Promise.all([
        listAccountsAndInit(actor),
        listJournalEntries(actor),
        listServiceJobs(actor).catch(() => [] as ServiceJob[]),
      ]);
      setAccounts(coa);
      setJournals(jrn);
      setServiceJobs(jobs);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const trialBalance = useMemo(() => {
    const map = new Map<string, { account: AccountHead; debit: number; credit: number }>();
    for (const acc of accounts) {
      map.set(acc.id, {
        account: acc,
        debit: acc.openingBalance > 0 ? acc.openingBalance : 0,
        credit: acc.openingBalance < 0 ? Math.abs(acc.openingBalance) : 0,
      });
    }
    for (const j of journals) {
      for (const l of j.lines) {
        const entry = map.get(l.accountId);
        if (entry) {
          entry.debit = round2(entry.debit + (l.debit || 0));
          entry.credit = round2(entry.credit + (l.credit || 0));
        }
      }
    }
    return Array.from(map.values()).map((row) => ({
      ...row,
      netDebit: row.debit > row.credit ? round2(row.debit - row.credit) : 0,
      netCredit: row.credit > row.debit ? round2(row.credit - row.debit) : 0,
    }));
  }, [accounts, journals]);

  const pnlSummary = useMemo(() => {
    const incomes = trialBalance.filter((t) => t.account.accountType === 'Income');
    const expenses = trialBalance.filter((t) => t.account.accountType === 'Expense');
    const totalIncome = round2(incomes.reduce((s, r) => s + (r.credit - r.debit), 0));
    const totalExpense = round2(expenses.reduce((s, r) => s + (r.debit - r.credit), 0));
    return {
      incomes,
      expenses,
      totalIncome,
      totalExpense,
      netProfit: round2(totalIncome - totalExpense),
    };
  }, [trialBalance]);

  const bsSummary = useMemo(() => {
    const assets = trialBalance.filter((t) => t.account.accountType === 'Asset');
    const liabilities = trialBalance.filter((t) => t.account.accountType === 'Liability');
    const equity = trialBalance.filter((t) => t.account.accountType === 'Equity');
    const totalAssets = round2(assets.reduce((s, r) => s + (r.debit - r.credit), 0));
    const totalLiab = round2(liabilities.reduce((s, r) => s + (r.credit - r.debit), 0));
    const totalEquity = round2(
      equity.reduce((s, r) => s + (r.credit - r.debit), 0) + pnlSummary.netProfit,
    );
    return { assets, liabilities, equity, totalAssets, totalLiab, totalEquity };
  }, [trialBalance, pnlSummary.netProfit]);

  const openJournalModal = () => {
    const a1 = accounts[0];
    const a2 = accounts[1] ?? accounts[0];
    setJForm({
      voucherNumber: `JV-${String(journals.length + 1).padStart(4, '0')}`,
      voucherType: 'Journal',
      entryDate: new Date().toISOString().slice(0, 10),
      narration: '',
    });
    setJLines(
      a1 && a2
        ? [
            { accountId: a1.id, accountCode: a1.code, accountName: a1.name, debit: 0, credit: 0 },
            { accountId: a2.id, accountCode: a2.code, accountName: a2.name, debit: 0, credit: 0 },
          ]
        : [],
    );
    setJModal(true);
  };

  const jTotalDebit = round2(jLines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const jTotalCredit = round2(jLines.reduce((s, l) => s + (Number(l.credit) || 0), 0));

  const handlePostJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setSaving(true);
    try {
      await postJournalEntry(actor, {
        voucherNumber: jForm.voucherNumber.trim().toUpperCase(),
        voucherType: jForm.voucherType,
        entryDate: jForm.entryDate,
        referenceType: 'ManualVoucher',
        referenceId: '',
        referenceNumber: jForm.voucherNumber.trim().toUpperCase(),
        narration: jForm.narration.trim(),
        lines: jLines.filter((l) => l.debit > 0 || l.credit > 0),
      });
      onNotify('success', `Journal Voucher ${jForm.voucherNumber} posted.`);
      setJModal(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setSaving(true);
    try {
      await saveAccountHead(actor, {
        code: coaForm.code,
        name: coaForm.name,
        accountType: coaForm.accountType,
        openingBalance: Number(coaForm.openingBalance) || 0,
        status: 'active',
      });
      onNotify('success', `Account head ${coaForm.code} added.`);
      setCoaModal(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReversal = async (entry: JournalEntry) => {
    if (!actor) return;
    try {
      await reverseJournalEntry(actor, entry);
      onNotify('success', `Reversal entry posted for ${entry.voucherNumber}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const jCols: TableColumn<JournalEntry>[] = [
    {
      key: 'v',
      header: 'Voucher & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.voucherNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.entryDate} · {r.voucherType}</div>
        </div>
      ),
    },
    {
      key: 'nar',
      header: 'Narration & Ledger Lines',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.narration}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.lines.map((l) => `${l.accountCode} (${l.debit > 0 ? `Dr ${formatInr(l.debit)}` : `Cr ${formatInr(l.credit)}`})`).join(' · ')}
          </div>
        </div>
      ),
    },
    {
      key: 'amt',
      header: 'Balanced Total',
      align: 'right',
      render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.totalDebit)}</span>,
    },
    {
      key: 'act',
      header: 'Actions',
      align: 'right',
      hideOnPrint: true,
      render: (r) => (
        <div className="inline-flex items-center gap-1.5 justify-end">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildJournalVoucherDocument(r, {
                    companyLegalName: company?.legalName || company?.name,
                  }),
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {canPost && r.voucherType !== 'Reversal' && (
            <button
              type="button"
              onClick={() => void handleReversal(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reverse
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-accounts-report" className="space-y-5">
      <PrintHeader
        title={
          tab === 'journals'
            ? 'Journal Ledger'
            : tab === 'trial'
              ? 'Trial Balance'
              : tab === 'pnl'
                ? 'Profit & Loss Statement'
                : tab === 'bs'
                  ? 'Balance Sheet'
                  : 'Chart of Accounts'
        }
        subtitle="Double-Entry Financial Accounts"
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Double-Entry Accounts & Financial Reports</h1>
            <p className="text-xs text-slate-500">
              {accounts.length} ledger heads · {journals.length} immutable balanced vouchers (Debit == Credit)
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-accounts-report"
              documentTitle={`NOVAN-Accounts-${tab.toUpperCase()}`}
              label="Print"
              orientation={tab === 'journals' || tab === 'trial' ? 'landscape' : 'portrait'}
              onNotify={onNotify}
            />
          )}
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-trial-balance',
                  [
                    { key: 'code', label: 'Account Code' },
                    { key: 'name', label: 'Account Name' },
                    { key: 'type', label: 'Type' },
                    { key: 'debit', label: 'Net Debit' },
                    { key: 'credit', label: 'Net Credit' },
                  ],
                  trialBalance.map((t) => ({
                    code: t.account.code,
                    name: t.account.name,
                    type: t.account.accountType,
                    debit: t.netDebit,
                    credit: t.netCredit,
                  })),
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export Trial Balance
            </button>
          )}
          {canPost && (
            <>
              <button
                type="button"
                onClick={() => setCoaModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" /> Account Head
              </button>
              <button
                type="button"
                onClick={openJournalModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
              >
                <Plus className="w-4 h-4" /> Post Journal Voucher
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap border-b border-slate-200 gap-4 text-sm no-print">
        {(
          [
            ['journals', `Journal Ledger (${journals.length})`],
            ['trial', 'Trial Balance'],
            ['pnl', 'Profit & Loss'],
            ['bs', 'Balance Sheet'],
            ['coa', `Chart of Accounts (${accounts.length})`],
            ['costing', 'Costing Calculator'],
            ['service_bills', `Service Bills (${serviceJobs.filter((j) => j.billApprovalStatus === 'Pending').length})`],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`pb-2.5 font-medium border-b-2 transition-colors ${
              tab === k ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {tab === 'journals' && (
        <DataTable
          data={journals}
          columns={jCols}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search voucher number, narration..."
          searchFilter={(r, q) =>
            r.voucherNumber.toLowerCase().includes(q) ||
            r.narration.toLowerCase().includes(q)
          }
        />
      )}

      {tab === 'trial' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3 text-left">Code</th>
                <th className="p-3 text-left">Account Head</th>
                <th className="p-3 text-left">Type</th>
                <th className="p-3 text-right">Debit Balance</th>
                <th className="p-3 text-right">Credit Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {trialBalance.map((t) => (
                <tr key={t.account.id}>
                  <td className="p-3 font-mono-tabular font-semibold">{t.account.code}</td>
                  <td className="p-3 font-medium text-slate-900">{t.account.name}</td>
                  <td className="p-3 text-slate-500">{t.account.accountType}</td>
                  <td className="p-3 text-right font-mono-tabular">{t.netDebit > 0 ? formatInr(t.netDebit) : '—'}</td>
                  <td className="p-3 text-right font-mono-tabular">{t.netCredit > 0 ? formatInr(t.netCredit) : '—'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold font-mono-tabular">
              <tr>
                <td colSpan={3} className="p-3 text-right">Totals</td>
                <td className="p-3 text-right">
                  {formatInr(trialBalance.reduce((s, r) => s + r.netDebit, 0))}
                </td>
                <td className="p-3 text-right">
                  {formatInr(trialBalance.reduce((s, r) => s + r.netCredit, 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {tab === 'pnl' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Revenue / Income Accounts</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {pnlSummary.incomes.map((r) => (
                <div key={r.account.id} className="py-2 flex justify-between">
                  <span>{r.account.code} · {r.account.name}</span>
                  <span className="font-mono-tabular font-semibold">{formatInr(r.credit - r.debit)}</span>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold font-mono-tabular">
              <span>Total Income</span>
              <span>{formatInr(pnlSummary.totalIncome)}</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Cost & Expense Accounts</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {pnlSummary.expenses.map((r) => (
                <div key={r.account.id} className="py-2 flex justify-between">
                  <span>{r.account.code} · {r.account.name}</span>
                  <span className="font-mono-tabular font-semibold">{formatInr(r.debit - r.credit)}</span>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold font-mono-tabular">
              <span>Net Profit / (Loss)</span>
              <span className={pnlSummary.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                {formatInr(pnlSummary.netProfit)}
              </span>
            </div>
          </div>
        </div>
      )}

      {tab === 'bs' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Assets</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {bsSummary.assets.map((r) => (
                <div key={r.account.id} className="py-2 flex justify-between">
                  <span>{r.account.code} · {r.account.name}</span>
                  <span className="font-mono-tabular font-semibold">{formatInr(r.debit - r.credit)}</span>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold font-mono-tabular">
              <span>Total Assets</span>
              <span>{formatInr(bsSummary.totalAssets)}</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Liabilities & Equity</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {bsSummary.liabilities.map((r) => (
                <div key={r.account.id} className="py-2 flex justify-between">
                  <span>{r.account.code} · {r.account.name}</span>
                  <span className="font-mono-tabular font-semibold">{formatInr(r.credit - r.debit)}</span>
                </div>
              ))}
              {bsSummary.equity.map((r) => (
                <div key={r.account.id} className="py-2 flex justify-between">
                  <span>{r.account.code} · {r.account.name}</span>
                  <span className="font-mono-tabular font-semibold">{formatInr(r.credit - r.debit)}</span>
                </div>
              ))}
              <div className="py-2 flex justify-between text-[#7A0C1B]">
                <span>Current Period Net Profit / (Loss)</span>
                <span className="font-mono-tabular font-semibold">{formatInr(pnlSummary.netProfit)}</span>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold font-mono-tabular">
              <span>Total Liabilities + Equity</span>
              <span>{formatInr(round2(bsSummary.totalLiab + bsSummary.totalEquity))}</span>
            </div>
          </div>
        </div>
      )}

      {tab === 'coa' && (
        <DataTable
          data={accounts}
          keyExtractor={(r) => r.id}
          columns={[
            { key: 'code', header: 'Code', render: (r) => <span className="font-mono-tabular font-semibold">{r.code}</span> },
            { key: 'name', header: 'Account Name', render: (r) => <span className="font-medium">{r.name}</span> },
            { key: 'type', header: 'Account Type', render: (r) => <span className="text-xs text-slate-600">{r.accountType}</span> },
            { key: 'ob', header: 'Opening Balance', align: 'right', render: (r) => <span className="font-mono-tabular">{formatInr(r.openingBalance)}</span> },
            { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
      )}

      {tab === 'costing' && <CostingCalculatorPanel onNotify={onNotify} />}

      {tab === 'service_bills' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Service Bill Approvals</h2>
              <p className="text-xs text-slate-500">
                Review and approve/reject job card bills submitted by Service Department.
              </p>
            </div>
          </div>
          {serviceJobs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No service job cards found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Job Card</th>
                    <th className="px-4 py-2.5 text-left">Customer & Vehicle</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-left">Bill Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {serviceJobs.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono-tabular font-semibold">
                        {j.jobCardNumber}
                        <div className="text-[10px] text-slate-500 font-normal">{j.serviceDate}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900">{j.customerName}</div>
                        <div className="text-[10px] text-slate-500">{j.vehicleModel} · {j.chassisNumber || '—'}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                        {formatInr(j.grandTotal)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge
                          status={
                            j.billApprovalStatus === 'Approved'
                              ? 'accepted'
                              : j.billApprovalStatus === 'Rejected'
                                ? 'failed'
                                : 'pending'
                          }
                          label={j.billApprovalStatus || 'Not Submitted'}
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {(profile?.isAdmin || hasPermission(profile, 'accounts', 'approve')) &&
                          j.billApprovalStatus === 'Pending' && (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!actor) return;
                                  try {
                                    await approveOrRejectServiceBill(actor, j, 'APPROVED', 'Approved by Accounts');
                                    onNotify('success', `Service bill ${j.jobCardNumber} approved.`);
                                    await load();
                                  } catch (err) {
                                    onNotify('error', extractFriendlyError(err));
                                  }
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-700 text-white rounded hover:bg-emerald-800"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!actor) return;
                                  try {
                                    await approveOrRejectServiceBill(actor, j, 'REJECTED', 'Rejected by Accounts');
                                    onNotify('success', `Service bill ${j.jobCardNumber} rejected.`);
                                    await load();
                                  } catch (err) {
                                    onNotify('error', extractFriendlyError(err));
                                  }
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-red-600 text-white rounded hover:bg-red-700"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Journal Voucher Modal */}
      <Modal open={jModal} onClose={() => setJModal(false)} title="Post Balanced Journal Voucher" maxWidthClass="max-w-3xl">
        <form onSubmit={handlePostJournal} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Voucher No. *</label>
              <input
                type="text"
                required
                value={jForm.voucherNumber}
                onChange={(e) => setJForm({ ...jForm, voucherNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Voucher Type</label>
              <select
                value={jForm.voucherType}
                onChange={(e) => setJForm({ ...jForm, voucherType: e.target.value as JournalEntry['voucherType'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Journal">Journal</option>
                <option value="Payment">Payment</option>
                <option value="Receipt">Receipt</option>
                <option value="Contra">Contra</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
              <input
                type="date"
                required
                value={jForm.entryDate}
                onChange={(e) => setJForm({ ...jForm, entryDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Narration *</label>
              <input
                type="text"
                required
                value={jForm.narration}
                onChange={(e) => setJForm({ ...jForm, narration: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between text-xs font-semibold">
              <span>Debit / Credit Lines</span>
              <button
                type="button"
                onClick={() => {
                  const a = accounts[0];
                  if (a)
                    setJLines((prev) => [
                      ...prev,
                      { accountId: a.id, accountCode: a.code, accountName: a.name, debit: 0, credit: 0 },
                    ]);
                }}
                className="text-[#7A0C1B] hover:underline"
              >
                + Add Line
              </button>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-2 text-left">Account Head</th>
                  <th className="p-2 text-right">Debit (₹)</th>
                  <th className="p-2 text-right">Credit (₹)</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {jLines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={l.accountId}
                        onChange={(e) => {
                          const acc = accounts.find((x) => x.id === e.target.value);
                          if (!acc) return;
                          setJLines((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? { ...x, accountId: acc.id, accountCode: acc.code, accountName: acc.name }
                                : x,
                            ),
                          );
                        }}
                        className="w-full px-2 py-1 border border-slate-300 rounded"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={l.debit}
                        onChange={(e) =>
                          setJLines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, debit: Number(e.target.value) || 0 } : x)),
                          )
                        }
                        className="w-28 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={l.credit}
                        onChange={(e) =>
                          setJLines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, credit: Number(e.target.value) || 0 } : x)),
                          )
                        }
                        className="w-28 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => setJLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <div className={`text-xs font-mono-tabular font-semibold ${jTotalDebit > 0 && jTotalDebit === jTotalCredit ? 'text-emerald-700' : 'text-red-700'}`}>
              Dr {formatInr(jTotalDebit)} · Cr {formatInr(jTotalCredit)}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setJModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || jTotalDebit <= 0 || jTotalDebit !== jTotalCredit}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-50"
              >
                {saving ? 'Posting...' : 'Post Balanced Voucher'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <Modal open={coaModal} onClose={() => setCoaModal(false)} title="New Ledger Account Head" maxWidthClass="max-w-md">
        <form onSubmit={handleSaveAccount} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account Code *</label>
            <input
              type="text"
              required
              value={coaForm.code}
              onChange={(e) => setCoaForm({ ...coaForm, code: e.target.value })}
              placeholder="e.g., 1005"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account Name *</label>
            <input
              type="text"
              required
              value={coaForm.name}
              onChange={(e) => setCoaForm({ ...coaForm, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account Type</label>
            <select
              value={coaForm.accountType}
              onChange={(e) => setCoaForm({ ...coaForm, accountType: e.target.value as AccountHead['accountType'] })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="Asset">Asset</option>
              <option value="Liability">Liability</option>
              <option value="Equity">Equity</option>
              <option value="Income">Income</option>
              <option value="Expense">Expense</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Opening Balance (INR)</label>
            <input
              type="number"
              step="0.01"
              value={coaForm.openingBalance}
              onChange={(e) => setCoaForm({ ...coaForm, openingBalance: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCoaModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              {saving ? 'Saving...' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
