import { useState, useEffect, useCallback, useRef } from 'react';

export const useServerPagination = (
  fetchFn,
  { pageSize = 15, params = {}, enabled = true, syncKey = null, transform = null } = {}
) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(false);

  const paramsKey = JSON.stringify(params || {});
  const prevParamsKeyRef = useRef(paramsKey);
  const requestSeqRef = useRef(0);
  const fetchFnRef = useRef(fetchFn);
  const transformRef = useRef(transform);

  fetchFnRef.current = fetchFn;
  transformRef.current = transform;

  // Reset back to page 1 when filters/search params change
  useEffect(() => {
    if (prevParamsKeyRef.current !== paramsKey) {
      prevParamsKeyRef.current = paramsKey;
      setCurrentPage(1);
    }
  }, [paramsKey]);

  const loadPage = useCallback(async (targetPage = currentPage) => {
    const fn = fetchFnRef.current;
    if (!enabled || typeof fn !== 'function') return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    try {
      const parsedParams = JSON.parse(paramsKey);
      const res = await fn({
        ...parsedParams,
        page: targetPage,
        limit: pageSize
      });
      if (seq !== requestSeqRef.current) return;
      if (res && res.success && Array.isArray(res.data)) {
        const transformer = transformRef.current;
        const nextRows = typeof transformer === 'function' ? transformer(res.data) : res.data;
        setRows(nextRows);
        setTotalItems(typeof res.total === 'number' ? res.total : nextRows.length);
      }
    } catch (err) {
      if (seq === requestSeqRef.current) {
        console.warn('[Pagination API]', err?.message || err);
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [enabled, pageSize, paramsKey, currentPage]);

  useEffect(() => {
    loadPage(currentPage);
  }, [loadPage, syncKey]);

  return {
    rows,
    totalItems,
    currentPage,
    setCurrentPage,
    itemsPerPage: pageSize,
    loading,
    reload: () => loadPage(currentPage)
  };
};
