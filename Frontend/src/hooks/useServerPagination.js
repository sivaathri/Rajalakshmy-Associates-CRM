import { useState, useEffect, useCallback, useRef } from 'react';
import { subscribeLiveDomains } from '../utils/liveSync';

export const useServerPagination = (
  fetchFn,
  { pageSize = 15, params = {}, enabled = true, syncKey = null, transform = null, domains = [] } = {}
) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [liveRevision, setLiveRevision] = useState(0);

  const paramsKey = JSON.stringify(params || {});
  const domainsKey = JSON.stringify(domains || []);
  const prevParamsKeyRef = useRef(paramsKey);
  const skipPageFetchRef = useRef(null);
  const requestSeqRef = useRef(0);
  const retryTimerRef = useRef(null);
  const mountedRef = useRef(true);
  const fetchFnRef = useRef(fetchFn);
  const transformRef = useRef(transform);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  fetchFnRef.current = fetchFn;
  transformRef.current = transform;

  // Auto-trigger live background refresh when matching domain data changes
  useEffect(() => {
    const parsedDomains = JSON.parse(domainsKey);
    if (!enabled || !Array.isArray(parsedDomains) || parsedDomains.length === 0) return;

    let timer = null;
    const unsubscribe = subscribeLiveDomains(parsedDomains, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setLiveRevision((r) => r + 1);
      }, 150);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [domainsKey, enabled]);

  const loadPage = useCallback(async (targetPage = currentPage, { silent = false, retryCount = 0 } = {}) => {
    const fn = fetchFnRef.current;
    if (!enabled || typeof fn !== 'function') return;
    const seq = ++requestSeqRef.current;
    if (!silent) setLoading(true);
    setError(null);
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    try {
      const parsedParams = JSON.parse(paramsKey);
      const res = await fn({
        ...parsedParams,
        page: targetPage,
        limit: pageSize
      });
      if (seq !== requestSeqRef.current) return;
      if (res && res.success && Array.isArray(res.data)) {
        const total = typeof res.total === 'number' ? res.total : res.data.length;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const serverPage = typeof res.page === 'number'
          ? Math.min(Math.max(1, res.page), totalPages)
          : Math.min(targetPage, totalPages);
        if (res.data.length === 0 && targetPage > 1 && total > 0) {
          setTotalItems(total);
          setCurrentPage(totalPages);
          return;
        }
        const transformer = transformRef.current;
        const nextRows = typeof transformer === 'function' ? transformer(res.data) : res.data;
        setRows(nextRows);
        setTotalItems(total);
        if (serverPage !== targetPage) {
          skipPageFetchRef.current = serverPage;
          setCurrentPage(serverPage);
        }
      }
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    } catch (err) {
      if (seq === requestSeqRef.current) {
        const msg = String(err?.message || '').toLowerCase();
        const isAuthErr = msg.includes('401') || msg.includes('403') || msg.includes('forbidden') || msg.includes('session') || msg.includes('unauthorized');
        if (retryCount < 1 && !isAuthErr) {
          retryTimerRef.current = setTimeout(() => {
            if (mountedRef.current && seq === requestSeqRef.current) {
              loadPage(targetPage, { silent: true, retryCount: retryCount + 1 });
            }
          }, 900);
          return;
        }
        console.warn('[Pagination API]', err?.message || err);
        setError(err?.message || 'Failed to load data');
        setLoading(false);
      }
    }
  }, [enabled, pageSize, paramsKey, currentPage]);

  useEffect(() => {
    if (!enabled) {
      prevParamsKeyRef.current = paramsKey;
      setLoading(false);
      return;
    }
    if (prevParamsKeyRef.current !== paramsKey) {
      prevParamsKeyRef.current = paramsKey;
      skipPageFetchRef.current = null;
      if (currentPage !== 1) {
        setCurrentPage(1);
        return;
      }
    }
    if (skipPageFetchRef.current === currentPage) {
      skipPageFetchRef.current = null;
      return;
    }
    loadPage(currentPage, { silent: liveRevision > 0 });
  }, [enabled, paramsKey, currentPage, loadPage, syncKey, liveRevision]);

  return {
    rows,
    totalItems,
    currentPage,
    setCurrentPage,
    itemsPerPage: pageSize,
    loading,
    error,
    reload: () => loadPage(currentPage)
  };
};
