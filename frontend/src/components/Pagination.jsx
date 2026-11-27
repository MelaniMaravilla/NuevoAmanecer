import { useEffect, useMemo, useState } from 'react';

export const DEFAULT_PAGE_SIZE = 20;

/**
 * Client-side page slice helper. Resets to page 1 when `resetKey` changes.
 */
export function useClientPagination(items, { pageSize = DEFAULT_PAGE_SIZE, resetKey } = {}) {
  const [page, setPage] = useState(1);
  const list = items || [];
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);

  useEffect(() => {
    setPage(1);
  }, [resetKey, pageSize]);

  const safePage = Math.min(Math.max(1, page), totalPages);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return list.slice(start, start + pageSize);
  }, [list, safePage, pageSize]);

  return {
    page: safePage,
    setPage,
    pageSize,
    total,
    totalPages,
    pageItems
  };
}

export default function Pagination({ page, totalPages, total, pageSize, onPageChange }) {
  if (!total || total <= pageSize) return null;
  return (
    <div className="pagination" role="navigation" aria-label="Paginación">
      <button
        className="btn secondary"
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        Anterior
      </button>
      <span className="pagination-status">
        Página {page} de {totalPages}
        <span className="muted"> · {total} en total</span>
      </span>
      <button
        className="btn secondary"
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        Siguiente
      </button>
    </div>
  );
}
