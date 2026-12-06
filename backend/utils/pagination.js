// Shared pagination helpers for list endpoints.
//
// Backward compatible: when a caller does NOT send `page`, endpoints keep
// returning the original plain array. When `page` is present they return
// { success, rows, total, page, limit, pages } instead.
const parse = (query, defaultLimit = 20, maxLimit = 200) => {
    if (query.page === undefined || query.page === "") return null;
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(maxLimit, Math.max(1, Number(query.limit) || defaultLimit));
    return { page, limit, offset: (page - 1) * limit };
};

const envelope = (res, rows, total, pg, extra = {}) => res.json({
    success: true,
    rows,
    total,
    page: pg.page,
    limit: pg.limit,
    pages: Math.max(1, Math.ceil(Number(total || 0) / pg.limit)),
    ...extra
});

module.exports = { parse, envelope };
