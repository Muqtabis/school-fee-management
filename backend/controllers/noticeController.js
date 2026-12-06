// =====================================================
// NOTICE BOARD
// Staff announcements with audience, category, targeting,
// scheduling, attachment, read tracking and acknowledgement.
// =====================================================
const db = require("../db");
const logAudit = require("../utils/auditLogger");
const { syncNoticeAttendance, removeNoticeAttendance } = require("./attendanceController");
const pagination = require("../utils/pagination");

const AUDIENCES = ["all", "admin", "principal", "manager", "accountant", "teacher", "supporting_teacher"];
const CATEGORIES = ["general", "academic", "event", "fee", "holiday", "half_day", "transport"];
const allQ = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => e ? rej(e) : res(r || [])));
const runQ = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
const parseList = (v) => { try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
const today = () => new Date().toISOString().slice(0, 10);

const scopeFromNotice = (p) => {
    const classes = parseList(p.targetClasses);
    if (classes.length) return "both";
    if (parseList(p.targetUsers).length) return "staff";
    if (p.audience === "all") return "both";
    return "staff";
};

const statusOf = (n) => {
    if (n.expiryDate && n.expiryDate < today()) return "expired";
    if (n.publishDate && n.publishDate > today()) return "scheduled";
    return "live";
};

const audienceCanSee = async (n, user) => {
    if (n.audience === "all" || n.audience === user.role) return true;
    if (parseList(n.targetUsers).some((id) => Number(id) === Number(user.id))) return true;
    const classes = parseList(n.targetClasses);
    if (classes.length) {
        const rows = await allQ(
            `SELECT 1 FROM teacher_assignments WHERE teacherId = ? AND className IN (${classes.map(() => "?").join(",")}) LIMIT 1`,
            [user.id, ...classes]
        );
        if (rows.length) return true;
    }
    return false;
};

exports.getRecipients = async (req, res) => {
    try {
        const [users, classes] = await Promise.all([
            allQ(`SELECT id, name, role FROM users WHERE role IN ('admin','principal','manager','accountant','teacher','supporting_teacher') ORDER BY name`),
            allQ(`SELECT className FROM classes ORDER BY CAST(NULLIF(className,'') AS INTEGER), className`)
        ]);
        res.json({ success: true, users, classes: classes.map((c) => c.className) });
    } catch (e) {
        console.error("Notice recipients error:", e);
        res.status(500).json({ success: false, message: "Unable to load recipients." });
    }
};

exports.listNotices = async (req, res) => {
    try {
        const showAll = String(req.query.all || "") === "true";
        const rows = await allQ(`
            SELECT n.*,
                   SUM(CASE WHEN nr.readAt IS NOT NULL THEN 1 ELSE 0 END) AS readCount,
                   SUM(CASE WHEN na.noticeId IS NOT NULL THEN 1 ELSE 0 END) AS ackCount
            FROM notices n
            LEFT JOIN notice_reads nr ON nr.noticeId = n.id
            LEFT JOIN notice_acks na ON na.noticeId = n.id
            WHERE n.expiryDate IS NULL OR n.expiryDate = '' OR n.expiryDate >= ?
            GROUP BY n.id
            ORDER BY n.pinned DESC, COALESCE(n.publishDate, n.createdAt) DESC, n.id DESC
        `, [today()]);
        const allowed = [];
        for (const n of rows) {
            const status = statusOf(n);
            if (!showAll && status !== "live") continue;
            if (!(await audienceCanSee(n, req.user))) continue;
            const mine = await allQ(`SELECT 1 FROM notice_acks WHERE noticeId=? AND userId=?`, [n.id, req.user.id]);
            allowed.push({ ...n, status, hasAcked: mine.length > 0 });
        }
        // Audience checks are per-notice, so slice after filtering. Notices are
        // a small table; the total still reflects exactly what the user can see.
        const pg = pagination.parse(req.query);
        if (!pg) return res.json(allowed);
        pagination.envelope(res, allowed.slice(pg.offset, pg.offset + pg.limit), allowed.length, pg);
    } catch (e) {
        console.error("List notices error:", e);
        res.status(500).json({ success: false, message: "Unable to load notices." });
    }
};

const noticePayload = (body) => {
    const title = String(body?.title || "").trim();
    const text = String(body?.body || "").trim();
    const audience = String(body?.audience || "all").trim();
    const category = String(body?.category || "general").trim();
    const publishDate = body?.publishDate ? String(body.publishDate).slice(0, 10) : null;
    const expiryDate = body?.expiryDate ? String(body.expiryDate).slice(0, 10) : null;
    const eventDate = body?.eventDate ? String(body.eventDate).slice(0, 10) : publishDate;
    const pinned = body?.pinned ? 1 : 0;
    const requireAck = body?.requireAck ? 1 : 0;
    const targetUsers = JSON.stringify(Array.isArray(body?.targetUsers) ? body.targetUsers.map(Number).filter(Boolean) : []);
    const targetClasses = JSON.stringify(Array.isArray(body?.targetClasses) ? body.targetClasses.map(String).filter(Boolean) : []);
    const attachmentName = String(body?.attachmentName || "").trim().slice(0, 160);
    const attachmentData = String(body?.attachmentData || "");
    return { title, text, audience, category, publishDate, expiryDate, eventDate, pinned, requireAck, targetUsers, targetClasses, attachmentName, attachmentData };
};

const validate = (p) => {
    if (!p.title || !p.text) return "Title and message are required.";
    if (!AUDIENCES.includes(p.audience)) return "Invalid audience.";
    if (!CATEGORIES.includes(p.category)) return "Invalid category.";
    if (p.attachmentData.length > 3_000_000) return "Attachment is too large (max ~2 MB).";
    if ((p.category === "holiday" || p.category === "half_day") && !p.eventDate) {
        return "Choose the date this holiday / half-day applies to.";
    }
    return null;
};

exports.createNotice = async (req, res) => {
    try {
        const p = noticePayload(req.body);
        const problem = validate(p);
        if (problem) return res.status(400).json({ success: false, message: problem });
        const status = statusOf(p);
        const now = new Date().toISOString();
        const r = await runQ(
            `INSERT INTO notices (title, body, audience, category, publishDate, expiryDate, eventDate, pinned,
                requireAck, targetUsers, targetClasses, attachmentName, attachmentData, status, createdBy, createdByName, createdAt)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [p.title, p.text, p.audience, p.category, p.publishDate, p.expiryDate, p.eventDate, p.pinned,
             p.requireAck, p.targetUsers, p.targetClasses, p.attachmentName, p.attachmentData || null, status, req.user.id, req.user.name || "", now]
        );
        if (p.category === "holiday" || p.category === "half_day") {
            await syncNoticeAttendance({
                date: p.eventDate, name: p.title, category: p.category,
                scope: scopeFromNotice(p), userId: req.user.id, noticeId: r.lastID
            });
        }
        logAudit({ userId: req.user.id, action: "NOTICE_CREATED", entityType: "notice", entityId: r.lastID,
            details: { title: p.title, audience: p.audience, category: p.category, status } }).catch(() => {});
        res.status(201).json({ success: true, id: r.lastID, message: status === "scheduled" ? "Notice scheduled." : "Notice published." });
    } catch (e) {
        console.error("Create notice error:", e);
        res.status(500).json({ success: false, message: "Unable to publish notice." });
    }
};

exports.updateNotice = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const p = noticePayload(req.body);
        const problem = validate(p);
        if (!id || problem) return res.status(400).json({ success: false, message: problem || "Invalid notice." });
        const status = statusOf(p);
        const existing = (await allQ(`SELECT * FROM notices WHERE id=?`, [id]))[0];
        if (existing) await removeNoticeAttendance({ date: existing.eventDate || existing.publishDate, noticeId: id });
        await runQ(
            `UPDATE notices SET title=?, body=?, audience=?, category=?, publishDate=?, expiryDate=?, eventDate=?, pinned=?,
                requireAck=?, targetUsers=?, targetClasses=?, attachmentName=?, attachmentData=?, status=?
             WHERE id=?`,
            [p.title, p.text, p.audience, p.category, p.publishDate, p.expiryDate, p.eventDate, p.pinned,
             p.requireAck, p.targetUsers, p.targetClasses, p.attachmentName, p.attachmentData || null, status, id]
        );
        if (p.category === "holiday" || p.category === "half_day") {
            await syncNoticeAttendance({
                date: p.eventDate, name: p.title, category: p.category,
                scope: scopeFromNotice(p), userId: req.user.id, noticeId: id
            });
        }
        logAudit({ userId: req.user.id, action: "NOTICE_UPDATED", entityType: "notice", entityId: id, details: { title: p.title } }).catch(() => {});
        res.json({ success: true, message: "Notice updated." });
    } catch (e) {
        console.error("Update notice error:", e);
        res.status(500).json({ success: false, message: "Unable to update notice." });
    }
};

exports.deleteNotice = async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!id) return res.status(400).json({ success: false, message: "Invalid notice." });
        const existing = (await allQ(`SELECT eventDate, publishDate FROM notices WHERE id=?`, [id]))[0];
        if (existing) await removeNoticeAttendance({ date: existing.eventDate || existing.publishDate, noticeId: id });
        await runQ(`DELETE FROM notices WHERE id=?`, [id]);
        await runQ(`DELETE FROM notice_reads WHERE noticeId=?`, [id]);
        await runQ(`DELETE FROM notice_acks WHERE noticeId=?`, [id]);
        logAudit({ userId: req.user.id, action: "NOTICE_DELETED", entityType: "notice", entityId: id }).catch(() => {});
        res.json({ success: true, message: "Notice removed." });
    } catch (e) {
        console.error("Delete notice error:", e);
        res.status(500).json({ success: false, message: "Unable to remove notice." });
    }
};

exports.markRead = async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!id) return res.status(400).json({ success: false, message: "Invalid notice." });
        await runQ(`INSERT OR IGNORE INTO notice_reads (noticeId, userId, readAt) VALUES (?, ?, ?)`,
            [id, req.user.id, new Date().toISOString()]);
        res.json({ success: true });
    } catch (e) {
        console.error("Mark read error:", e);
        res.status(500).json({ success: false, message: "Unable to mark notice as read." });
    }
};

exports.acknowledge = async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!id) return res.status(400).json({ success: false, message: "Invalid notice." });
        await runQ(`INSERT OR IGNORE INTO notice_acks (noticeId, userId, ackedAt) VALUES (?, ?, ?)`,
            [id, req.user.id, new Date().toISOString()]);
        logAudit({ userId: req.user.id, action: "NOTICE_ACKNOWLEDGED", entityType: "notice", entityId: id }).catch(() => {});
        res.json({ success: true, message: "Acknowledged." });
    } catch (e) {
        console.error("Acknowledge error:", e);
        res.status(500).json({ success: false, message: "Unable to acknowledge notice." });
    }
};

exports.getNoticeReads = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const notice = (await allQ(`SELECT * FROM notices WHERE id=?`, [id]))[0];
        if (!notice) return res.status(404).json({ success: false, message: "Notice not found." });
        const readers = await allQ(
            `SELECT u.id, u.name, u.email, u.role, nr.readAt
             FROM notice_reads nr JOIN users u ON u.id=nr.userId
             WHERE nr.noticeId=? ORDER BY nr.readAt DESC`, [id]
        );
        const acks = await allQ(`SELECT userId, ackedAt FROM notice_acks WHERE noticeId=?`, [id]);
        const allStaff = await allQ(`SELECT id, name, email, role FROM users ORDER BY name`);
        const unread = [];
        for (const u of allStaff) {
            if (readers.some((r) => r.id === u.id)) continue;
            if (await audienceCanSee(notice, u)) unread.push(u);
        }
        res.json({ success: true, noticeId: id, readers, unread, acks });
    } catch (e) {
        console.error("Notice reads error:", e);
        res.status(500).json({ success: false, message: "Unable to load read receipts." });
    }
};
