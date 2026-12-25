import React, { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Edit3, IndianRupee, Plus, Printer, UsersRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches } from '../../services/erpService.ts';
import {
  listAttendance,
  listEmployees,
  listPayroll,
  recordAttendance,
  saveEmployee,
  savePayrollRecord,
} from '../../services/partyService.ts';
import type {
  AttendanceRecord,
  Branch,
  Employee,
  PayrollRecord,
  RecordStatus,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface EmployeesPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const EmployeesPage: React.FC<EmployeesPageProps> = ({ onNotify }) => {
  const { actor, profile } = useAuth();
  const [tab, setTab] = useState<'master' | 'attendance' | 'payroll'>('master');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [payroll, setPayroll] = useState<PayrollRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [empModal, setEmpModal] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);
  const [empForm, setEmpForm] = useState({
    branchId: '',
    code: '',
    name: '',
    department: 'Assembly',
    designation: 'Assembly Technician',
    phone: '',
    email: '',
    joiningDate: new Date().toISOString().slice(0, 10),
    basicSalary: '15000',
    hra: '3000',
    allowances: '2000',
    linkedUserUid: '',
    status: 'active' as RecordStatus,
  });

  const [attForm, setAttForm] = useState({
    employeeId: '',
    date: new Date().toISOString().slice(0, 10),
    attendanceStatus: 'Present' as AttendanceRecord['attendanceStatus'],
    shift: 'Day Shift',
    remarks: '',
  });

  const [payForm, setPayForm] = useState({
    employeeId: '',
    month: new Date().toISOString().slice(0, 7),
    daysWorked: '26',
    deductions: '0',
    paymentStatus: 'Pending' as PayrollRecord['paymentStatus'],
  });

  const canAdd = hasPermission(profile, 'employees', 'add');
  const canEdit = hasPermission(profile, 'employees', 'edit');
  const canPrint = hasPermission(profile, 'employees', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [emp, br, att, pay] = await Promise.all([
        listEmployees(actor),
        listBranches(actor),
        listAttendance(actor),
        listPayroll(actor),
      ]);
      setEmployees(emp);
      setBranches(br);
      setAttendance(att);
      setPayroll(pay);
      if (!empForm.branchId && br.length > 0) {
        setEmpForm((f) => ({ ...f, branchId: br[0].id }));
      }
      if (!attForm.employeeId && emp.length > 0) {
        setAttForm((f) => ({ ...f, employeeId: emp[0].id }));
        setPayForm((f) => ({ ...f, employeeId: emp[0].id }));
      }
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setSaving(true);
    try {
      await saveEmployee(
        actor,
        {
          branchId: empForm.branchId,
          code: empForm.code,
          name: empForm.name,
          department: empForm.department,
          designation: empForm.designation,
          phone: empForm.phone,
          email: empForm.email,
          joiningDate: empForm.joiningDate,
          basicSalary: Number(empForm.basicSalary) || 0,
          hra: Number(empForm.hra) || 0,
          allowances: Number(empForm.allowances) || 0,
          linkedUserUid: empForm.linkedUserUid,
          status: empForm.status,
        },
        editing?.id,
      );
      onNotify('success', editing ? 'Employee updated.' : 'Employee added.');
      setEmpModal(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRecordAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const emp = employees.find((x) => x.id === attForm.employeeId);
    if (!emp) return onNotify('error', 'Select an employee first.');
    try {
      await recordAttendance(actor, {
        employeeId: emp.id,
        employeeName: emp.name,
        date: attForm.date,
        attendanceStatus: attForm.attendanceStatus,
        shift: attForm.shift,
        remarks: attForm.remarks,
      });
      onNotify('success', `Attendance logged for ${emp.name}`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const handleGeneratePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const emp = employees.find((x) => x.id === payForm.employeeId);
    if (!emp) return onNotify('error', 'Select an employee first.');
    const days = Math.max(0, Math.min(31, Number(payForm.daysWorked) || 0));
    const monthly = (emp.basicSalary || 0) + (emp.hra || 0) + (emp.allowances || 0);
    const grossSalary = Math.round((monthly / 26) * days);
    const deductions = Number(payForm.deductions) || 0;
    const netSalary = Math.max(0, grossSalary - deductions);

    try {
      await savePayrollRecord(actor, {
        employeeId: emp.id,
        employeeName: emp.name,
        month: payForm.month,
        daysWorked: days,
        grossSalary,
        deductions,
        netSalary,
        paymentStatus: payForm.paymentStatus,
      });
      onNotify('success', `Payroll generated for ${emp.name} (${formatInr(netSalary)})`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const markPayrollPaid = async (row: PayrollRecord) => {
    if (!actor) return;
    try {
      await savePayrollRecord(actor, { ...row, paymentStatus: 'Paid' }, row.id);
      onNotify('success', `Marked ${row.employeeName} payroll as Paid.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const empCols: TableColumn<Employee>[] = [
    {
      key: 'code',
      header: 'Emp Code',
      render: (r) => <span className="font-mono-tabular font-semibold">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Employee',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.name}</div>
          <div className="text-xs text-slate-500">{r.department} · {r.designation}</div>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact',
      render: (r) => <span className="text-xs text-slate-600">{r.phone}</span>,
    },
    {
      key: 'salary',
      header: 'Monthly CTC',
      align: 'right',
      render: (r) => (
        <span className="font-mono-tabular font-semibold">
          {formatInr((r.basicSalary || 0) + (r.hra || 0) + (r.allowances || 0))}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) =>
        canEdit ? (
          <button
            type="button"
            onClick={() => {
              setEditing(r);
              setEmpForm({
                branchId: r.branchId,
                code: r.code,
                name: r.name,
                department: r.department,
                designation: r.designation,
                phone: r.phone,
                email: r.email,
                joiningDate: r.joiningDate,
                basicSalary: String(r.basicSalary),
                hra: String(r.hra),
                allowances: String(r.allowances),
                linkedUserUid: r.linkedUserUid,
                status: r.status,
              });
              setEmpModal(true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
          >
            <Edit3 className="w-3.5 h-3.5" /> Edit
          </button>
        ) : null,
    },
  ];

  return (
    <div id="print-employees-register" className="space-y-5">
      <PrintHeader
        title={
          tab === 'master'
            ? 'Employee Directory'
            : tab === 'attendance'
              ? 'Attendance Register'
              : 'Payroll Register'
        }
        subtitle={`${employees.length} Staff · ${attendance.length} Attendance · ${payroll.length} Payroll`}
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <UsersRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Employee, Attendance & Payroll</h1>
            <p className="text-xs text-slate-500">
              {employees.length} staff members · {attendance.length} attendance logs · {payroll.length} salary slips
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-employees-register"
              documentTitle={`NOVAN-Employees-${tab.toUpperCase()}`}
              label="Print"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canAdd && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setEmpForm((f) => ({
                  ...f,
                  code: `EMP-${String(employees.length + 1).padStart(3, '0')}`,
                  name: '',
                  phone: '',
                  email: '',
                }));
                setEmpModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Add Employee
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-4 text-sm no-print">
        <button
          type="button"
          onClick={() => setTab('master')}
          className={`pb-2.5 font-medium border-b-2 transition-colors ${
            tab === 'master' ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Employee Master ({employees.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('attendance')}
          className={`pb-2.5 font-medium border-b-2 transition-colors ${
            tab === 'attendance' ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Attendance Register ({attendance.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('payroll')}
          className={`pb-2.5 font-medium border-b-2 transition-colors ${
            tab === 'payroll' ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Salary & Payroll ({payroll.length})
        </button>
      </div>

      {tab === 'master' && (
        <DataTable
          data={employees}
          columns={empCols}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search employee code, name, department..."
          searchFilter={(r, q) =>
            r.code.toLowerCase().includes(q) ||
            r.name.toLowerCase().includes(q) ||
            r.department.toLowerCase().includes(q)
          }
        />
      )}

      {tab === 'attendance' && (
        <div className="space-y-4">
          {canAdd && (
            <form
              onSubmit={handleRecordAttendance}
              className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Employee</label>
                <select
                  value={attForm.employeeId}
                  onChange={(e) => setAttForm({ ...attForm, employeeId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {employees.map((em) => (
                    <option key={em.id} value={em.id}>
                      {em.code} · {em.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={attForm.date}
                  onChange={(e) => setAttForm({ ...attForm, date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={attForm.attendanceStatus}
                  onChange={(e) =>
                    setAttForm({
                      ...attForm,
                      attendanceStatus: e.target.value as AttendanceRecord['attendanceStatus'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="Present">Present</option>
                  <option value="Half Day">Half Day</option>
                  <option value="Leave">Leave</option>
                  <option value="Absent">Absent</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Shift / Remarks</label>
                <input
                  type="text"
                  value={attForm.remarks}
                  onChange={(e) => setAttForm({ ...attForm, remarks: e.target.value })}
                  placeholder="Day Shift"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
              >
                <CalendarCheck className="w-4 h-4" /> Log Attendance
              </button>
            </form>
          )}

          <DataTable
            data={attendance}
            keyExtractor={(r) => r.id}
            columns={[
              { key: 'date', header: 'Date', render: (r) => <span className="font-mono-tabular">{r.date}</span> },
              { key: 'name', header: 'Employee', render: (r) => <span className="font-medium">{r.employeeName}</span> },
              { key: 'st', header: 'Attendance', render: (r) => <StatusBadge status={r.attendanceStatus === 'Present' ? 'active' : r.attendanceStatus === 'Absent' ? 'failed' : 'pending'} label={r.attendanceStatus} /> },
              { key: 'rem', header: 'Shift / Remarks', render: (r) => <span className="text-xs text-slate-500">{r.shift} · {r.remarks || '—'}</span> },
            ]}
          />
        </div>
      )}

      {tab === 'payroll' && (
        <div className="space-y-4">
          {canAdd && (
            <form
              onSubmit={handleGeneratePayroll}
              className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Employee</label>
                <select
                  value={payForm.employeeId}
                  onChange={(e) => setPayForm({ ...payForm, employeeId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {employees.map((em) => (
                    <option key={em.id} value={em.id}>
                      {em.code} · {em.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payroll Month</label>
                <input
                  type="month"
                  value={payForm.month}
                  onChange={(e) => setPayForm({ ...payForm, month: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Days Worked (of 26)</label>
                <input
                  type="number"
                  min={0}
                  max={31}
                  value={payForm.daysWorked}
                  onChange={(e) => setPayForm({ ...payForm, daysWorked: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Deductions (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={payForm.deductions}
                  onChange={(e) => setPayForm({ ...payForm, deductions: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
              >
                <IndianRupee className="w-4 h-4" /> Generate Slip
              </button>
            </form>
          )}

          <DataTable
            data={payroll}
            keyExtractor={(r) => r.id}
            columns={[
              { key: 'month', header: 'Month', render: (r) => <span className="font-mono-tabular">{r.month}</span> },
              { key: 'emp', header: 'Employee', render: (r) => <span className="font-medium">{r.employeeName}</span> },
              { key: 'days', header: 'Days', align: 'right', render: (r) => <span className="font-mono-tabular">{r.daysWorked}</span> },
              { key: 'gross', header: 'Gross', align: 'right', render: (r) => <span className="font-mono-tabular">{formatInr(r.grossSalary)}</span> },
              { key: 'net', header: 'Net Payable', align: 'right', render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.netSalary)}</span> },
              { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.paymentStatus === 'Paid' ? 'accepted' : 'pending'} label={r.paymentStatus} /> },
              {
                key: 'act',
                header: 'Action',
                align: 'right',
                render: (r) =>
                  r.paymentStatus === 'Pending' && canEdit ? (
                    <button
                      type="button"
                      onClick={() => void markPayrollPaid(r)}
                      className="px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-50"
                    >
                      Mark Paid
                    </button>
                  ) : null,
              },
            ]}
          />
        </div>
      )}

      <Modal
        open={empModal}
        onClose={() => setEmpModal(false)}
        title={editing ? `Edit Employee · ${editing.code}` : 'New Employee'}
      >
        <form onSubmit={handleSaveEmployee} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Employee Code *</label>
            <input
              type="text"
              required
              value={empForm.code}
              onChange={(e) => setEmpForm({ ...empForm, code: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={empForm.name}
              onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Branch *</label>
            <select
              required
              value={empForm.branchId}
              onChange={(e) => setEmpForm({ ...empForm, branchId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Select Branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
            <input
              type="text"
              value={empForm.department}
              onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Designation</label>
            <input
              type="text"
              value={empForm.designation}
              onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
            <input
              type="text"
              required
              value={empForm.phone}
              onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Basic Salary (INR)</label>
            <input
              type="number"
              min={0}
              value={empForm.basicSalary}
              onChange={(e) => setEmpForm({ ...empForm, basicSalary: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">HRA + Allowances (INR)</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                value={empForm.hra}
                onChange={(e) => setEmpForm({ ...empForm, hra: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
              <input
                type="number"
                min={0}
                value={empForm.allowances}
                onChange={(e) => setEmpForm({ ...empForm, allowances: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setEmpModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Employee'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
