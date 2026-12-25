import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  render: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number;
  hideOnPrint?: boolean;
}

interface DataTableProps<T> {
  data: T[];
  columns: TableColumn<T>[];
  keyExtractor: (row: T) => string;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  toolbarExtra?: React.ReactNode;
  pageSize?: number;
}

export function DataTable<T>({
  data,
  columns,
  keyExtractor,
  searchPlaceholder = 'Search...',
  searchFilter,
  loading = false,
  emptyTitle = 'No records found',
  emptyDescription = 'Add a new record or adjust your search filters.',
  emptyAction,
  toolbarExtra,
  pageSize = 10,
}: DataTableProps<T>) {
  const [queryText, setQueryText] = useState('');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q || !searchFilter) return data;
    return data.filter((row) => searchFilter(row, q));
  }, [data, queryText, searchFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);

  return (
    <div className="novan-3d-surface rounded-2xl overflow-hidden">
      {(searchFilter || toolbarExtra) && (
        <div className="px-4 py-3 border-b border-[#EAE1E4] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F7F5F6]/85 no-print">
          {searchFilter ? (
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#801C3A]/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={queryText}
                onChange={(e) => {
                  setQueryText(e.target.value);
                  setPage(1);
                }}
                placeholder={searchPlaceholder}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#DCD2D6] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#D4AF75]/35 focus:border-[#801C3A]"
              />
            </div>
          ) : (
            <div />
          )}
          {toolbarExtra && (
            <div className="flex flex-wrap items-center gap-2">{toolbarExtra}</div>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#D4AF75]/35 bg-gradient-to-r from-[#5B1026] to-[#741633] text-xs font-semibold text-[#F6E8C8]">
              {columns.map((col) => {
                const skipPrint =
                  col.hideOnPrint ?? col.key === 'actions';
                return (
                  <th
                    key={col.key}
                    className={`px-4 py-3 whitespace-nowrap ${
                      skipPrint ? 'no-print' : ''
                    } ${
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                    }`}
                  >
                    {col.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE8EB] text-sm">
            {loading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse">
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-3.5">
                      <div className="h-4 bg-[#EAE1E4] rounded w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-6 py-12 text-center">
                  <p className="text-sm font-semibold text-[#3B0818]">{emptyTitle}</p>
                  <p className="text-xs text-[#6B505A] mt-1">{emptyDescription}</p>
                  {emptyAction && <div className="mt-4">{emptyAction}</div>}
                </td>
              </tr>
            ) : (
              filtered.map((row, rowIndex) => {
                const startIdx = (safePage - 1) * pageSize;
                const onCurrentPage = rowIndex >= startIdx && rowIndex < startIdx + pageSize;
                return (
                  <tr
                    key={keyExtractor(row)}
                    className={`hover:bg-[#FAF5F0] transition-colors ${
                      onCurrentPage ? '' : 'hidden print-table-row'
                    }`}
                  >
                    {columns.map((col) => {
                      const skipPrint =
                        col.hideOnPrint ?? col.key === 'actions';
                      return (
                        <td
                          key={col.key}
                          className={`px-4 py-3 text-[#2E1A21] ${
                            skipPrint ? 'no-print' : ''
                          } ${
                            col.align === 'right'
                              ? 'text-right tabular-nums'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          }`}
                        >
                          {col.render(row)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {!loading && filtered.length > 0 && (
        <div className="px-4 py-3 border-t border-[#EAE1E4] bg-[#F7F5F6]/80 flex items-center justify-between text-xs text-[#5E424C] no-print">
          <span className="tabular-nums">
            Showing {(safePage - 1) * pageSize + 1}–
            {Math.min(safePage * pageSize, filtered.length)} of {filtered.length} records
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8CCD0] bg-white rounded-lg hover:bg-[#FAF5F0] hover:border-[#D4AF75] disabled:opacity-40 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="px-2 tabular-nums font-semibold text-[#5B1026]">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8CCD0] bg-white rounded-lg hover:bg-[#FAF5F0] hover:border-[#D4AF75] disabled:opacity-40 transition-colors"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
