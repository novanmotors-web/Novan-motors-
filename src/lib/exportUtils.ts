export function exportToCsv<T extends Record<string, unknown>>(
  filename: string,
  headers: { key: keyof T; label: string }[],
  rows: T[],
): void {
  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerLine = headers.map((h) => escapeCell(h.label)).join(',');
  const dataLines = rows.map((row) =>
    headers.map((h) => escapeCell(row[h.key])).join(','),
  );

  // Prefix UTF-8 BOM so Excel opens INR ₹ and Bengali characters cleanly
  const csvContent = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
