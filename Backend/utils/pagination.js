const parsePagination = (req) => {
  const rawPage = req?.query?.page;
  const rawLimit = req?.query?.limit;
  if (rawPage === undefined && rawLimit === undefined) return null;
  const page = Math.max(1, parseInt(rawPage || '1', 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(rawLimit || '15', 10) || 15));
  return { page, limit, offset: (page - 1) * limit };
};

const paginateRows = (rows = [], pagination = null) => {
  const list = Array.isArray(rows) ? rows : [];
  if (!pagination) {
    return { success: true, count: list.length, total: list.length, data: list };
  }
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pagination.limit));
  const safePage = Math.min(Math.max(1, pagination.page), totalPages);
  const start = (safePage - 1) * pagination.limit;
  const slice = start >= total ? [] : list.slice(start, start + pagination.limit);
  return {
    success: true,
    count: slice.length,
    total,
    page: safePage,
    limit: pagination.limit,
    totalPages,
    data: slice
  };
};

const matchesTextQuery = (item, search, fields = []) => {
  if (!search || !String(search).trim()) return true;
  const q = String(search).trim().toLowerCase();
  const isPhoneLike = !/[a-z]/i.test(q);
  const qDigits = isPhoneLike ? q.replace(/\D/g, '') : '';
  return fields.some((field) => {
    const val = item?.[field];
    if (val === null || val === undefined) return false;
    const str = String(val).toLowerCase();
    if (str.includes(q)) return true;
    if (qDigits.length >= 4 && (field === 'mobile' || field === 'altMobile' || field === 'customerMobile')) {
      return String(val).replace(/\D/g, '').includes(qDigits);
    }
    return false;
  });
};

module.exports = {
  parsePagination,
  paginateRows,
  matchesTextQuery
};
