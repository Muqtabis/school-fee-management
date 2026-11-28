// Audit logs — paginated, filterable view of the audit trail.
// Financial actions stay hidden from roles that cannot see them on the
// dashboard either.
const { allQuery } = require("../db");

const FINANCIAL_ACTIONS = new Set([
    "PAYMENT_CREATED", "PAYMENT_EDITED", "PAYMENT_REVERSED", "PAYMENT_REVERSE_REQUESTED",
    "PAYMENT_REVERSE_APPROVED", "EXPENSE_CREATED", "EXPENSE_UPDATED", "REVERSED",
    "REVERSE_REQUESTED", "REVERSE_APPROVED", "INCOME_CREATED", "INCOME_UPDATED"
]);

// Actions worth surfacing as high-risk in the audit UI.
const HIGH_RISK_ACTIONS = new Set([
    "PAYMENT_REVERSED", "PAYMENT_EDITED", "PAYMENT_REVERSE_APPROVED",
    "EXPENSE_EDIT_APPROVED", "INCOME_EDIT_APPROVED",
    "USER_PROFILE_UPDATED", "PASSWORD_RESET", "USER_DELETED",
    "EXAM_DELETED", "TC_ISSUED", "TC_UPDATED", "HOLIDAY_CREATED", "HOLIDAY_DELETED",
    "timetable_saved"
]);

const SORTABLE = {
    action: "a.action",
    user: "u.name",
    module: "a.entityType",
    when: "a.createdAt"
};

const buildWhere = (req) => {
    const clauses = [];
    const params = [];
    const q = String(req.query.q || "").trim();
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();
    const action = String(req.query.action || "").trim();
    const module = String(req.query.module || "").trim();
    const userId = Number(req.query.userId) || null;
    const fullAccess = req.user.role === "admin" || req.user.role === "accountant";
    if (!fullAccess) {
        clauses.push(`a.action NOT IN (${[...FINANCIAL_ACTIONS].map(() => "?").join(",")})`);
        params.push(...FINANCIAL_ACTIONS);
    }
    if (from) { clauses.push("a.createdAt >= ?"); params.push(from); }
    if (to) { clauses.push("a.createdAt <= ?"); params.push(`${to} 23:59:59`); }
    if (action) { clauses.push("a.action = ?"); params.push(action); }
    if (module) { clauses.push("a.entityType = ?"); params.push(module); }
    if (userId) { clauses.push("a.userId = ?"); params.push(userId); }
    if (String(req.query.risk || "") === "true" || String(req.query.risk || "") === "1") {
        clauses.push(`a.action IN (${[...HIGH_RISK_ACTIONS].map(() => "?").join(",")})`);
        params.push(...HIGH_RISK_ACTIONS);
    }
    if (q) {
        clauses.push("(LOWER(a.action) LIKE ? OR LOWER(COALESCE(u.name,'')) LIKE ? OR LOWER(a.entityType) LIKE ? OR LOWER(COALESCE(a.details,'')) LIKE ?)");
        const like = `%${q.toLowerCase()}%`;
        params.push(like, like, like, like);
    }
    return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
};

exports.listAuditLogs = async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
    const sortKey = String(req.query.sort || "when");
    const sort = SORTABLE[sortKey] ? sortKey : "when";
    const dir = String(req.query.dir || "desc").toLowerCase() === "asc" ? "ASC" : "DESC";
    const { where, params } = buildWhere(req);

    try {
        const countRows = await allQuery(
            `SELECT COUNT(*) AS total FROM audit_logs a LEFT JOIN users u ON u.id = a.userId ${where}`,
            params
        );
        const total = Number(countRows[0]?.total || 0);
        const rows = await allQuery(
            `SELECT a.id, a.action, a.entityType, a.entityId, a.details, a.createdAt,
                    a.userId, u.name AS userName, u.role AS userRole
             FROM audit_logs a
             LEFT JOIN users u ON u.id = a.userId
             ${where}
             ORDER BY ${SORTABLE[sort]} ${dir}, a.id DESC
             LIMIT ? OFFSET ?`,
            [...params, limit, (page - 1) * limit]
        );
        const [actionRows, moduleRows, actorRows] = await Promise.all([
            allQuery("SELECT DISTINCT action FROM audit_logs ORDER BY action"),
            allQuery("SELECT DISTINCT entityType FROM audit_logs ORDER BY entityType"),
            allQuery("SELECT DISTINCT u.id, u.name FROM users u INNER JOIN audit_logs a ON a.userId = u.id ORDER BY u.name")
        ]);
        res.json({
            success: true,
            rows, total, page, limit,
            pages: Math.max(1, Math.ceil(total / limit)),
            facets: {
                actions: actionRows.map((r) => r.action),
                modules: moduleRows.map((r) => r.entityType),
                actors: actorRows
            }
        });
    } catch (error) {
        console.error("Audit Logs Error:", error);
        res.status(500).json({ success: false, message: "Unable to load audit logs." });
    }
};

// CSV export of the filtered audit trail (no pagination limit).
exports.exportAuditLogs = async (req, res) => {
    const { where, params } = buildWhere(req);
    try {
        const rows = await allQuery(
            `SELECT a.id, a.action, a.entityType, a.entityId, a.details, a.createdAt,
                    u.name AS userName, u.role AS userRole
             FROM audit_logs a LEFT JOIN users u ON u.id = a.userId
             ${where} ORDER BY a.createdAt DESC, a.id DESC`,
            params
        );
        const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const lines = [["ID", "Action", "By", "Role", "Module", "Record ID", "When", "Details"].map(esc).join(",")];
        rows.forEach((r) => lines.push([
            r.id, r.action, r.userName || "System", r.userRole || "", r.entityType || "",
            r.entityId ?? "", r.createdAt, r.details || ""
        ].map(esc).join(",")));
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="AuditLogs_${new Date().toISOString().slice(0, 10)}.csv"`);
        res.send(lines.join("\n"));
    } catch (error) {
        console.error("Audit export error:", error);
        res.status(500).json({ success: false, message: "Unable to export audit logs." });
    }
};
