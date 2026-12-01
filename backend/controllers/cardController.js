// Shared record of generated cards (report cards, statements, hall tickets).
const { allQuery, runQuery } = require("../db");
const { generateFeeStatementBuffer } = require("../utils/feeStatementPdf");
const logAudit = require("../utils/auditLogger");

// Restrict history/stats to the card types owned by the calling page.
const typeFilter = (req) => {
    const raw = String(req.query.types || req.query.type || "");
    const types = raw.split(",").map((s) => s.trim()).filter(Boolean);
    return types.length ? { sql: `cardType IN (${types.map(() => "?").join(",")})`, params: types } : { sql: "1=1", params: [] };
};

exports.logGeneratedCard = async ({ cardType, studentId = null, examId = null, className = null, user, fileName = null }) => {
    try {
        await runQuery(
            `INSERT INTO generated_cards (cardType, studentId, examId, className, generatedBy, generatedByName, fileName, createdAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [cardType, studentId, examId, className, user?.id || null, user?.name || "", fileName, new Date().toISOString()]
        );
    } catch (e) { console.error("Generated card log error:", e.message); }
};

// Real PDF fee statement for one student.
exports.getFeeStatement = async (req, res) => {
    const studentId = Number(req.params.studentId);
    if (!Number.isInteger(studentId)) return res.status(400).json({ success: false, message: "Invalid student ID." });
    try {
        const student = (await allQuery(`SELECT id, studentName, rollNumber, className, admissionNumber, previousDues, previousDuesConcession, concessionAmount FROM students WHERE id=?`, [studentId]))[0];
        if (!student) return res.status(404).json({ success: false, message: "Student not found." });
        const account = (await allQuery(`
            SELECT sfa.id AS accId, ay.name AS academicYear
            FROM student_fee_accounts sfa
            INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
            LEFT JOIN academic_years ay ON ay.id = se.academicYearId
            WHERE se.studentId = ? ORDER BY se.id DESC LIMIT 1`, [studentId]))[0];
        let items = [], payments = [];
        if (account?.accId) {
            items = await allQuery(`
                SELECT fc.componentName, sfi.amount
                FROM student_fee_items sfi LEFT JOIN fee_components fc ON fc.id = sfi.componentId
                WHERE sfi.feeAccountId = ? ORDER BY fc.sortOrder, sfi.id`, [account.accId]);
            payments = await allQuery(`
                SELECT p.paymentDate, p.paymentMode, p.status, p.amount
                FROM payments p WHERE p.feeAccountId = ?
                  AND (p.status IS NULL OR p.status != 'reversed')
                ORDER BY p.paymentDate DESC, p.id DESC`, [account.accId]);
        }
        const prevDues = Math.max(0, Number(student.previousDues || 0) - Number(student.previousDuesConcession || 0));
        const rawItems = items.reduce((sum, i) => {
            if (String(i.componentName || "").toLowerCase().includes("previous")) return sum;
            return sum + Number(i.amount || 0);
        }, 0);
        const concession = Number(student.concessionAmount || 0);
        const netItems = Math.max(0, rawItems - concession);
        const totalDemand = prevDues + netItems;
        const totalPaid = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
        const balance = Math.max(0, totalDemand - totalPaid);
        const fileName = `FeeStatement_${String(student.rollNumber || student.studentName || "student").replace(/[^a-z0-9._-]+/gi, "_")}.pdf`;
        const buffer = await generateFeeStatementBuffer({
            student, academicYear: account?.academicYear || "-",
            items, payments, totalDemand, totalPaid, balance,
            meta: {
                schoolName: process.env.SCHOOL_NAME || "The Age School",
                schoolAddress: process.env.SCHOOL_ADDRESS || "Institute of Pre, Primary and Secondary Education · BASAVAKALYAN"
            }
        });
        await exports.logGeneratedCard({ cardType: "fee_statement", studentId, className: student.className, user: req.user, fileName });
        logAudit({ userId: req.user.id, action: "FEE_STATEMENT_GENERATED", entityType: "student", entityId: studentId,
            details: { balance, totalPaid } }).catch(() => {});
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        res.send(buffer);
    } catch (e) {
        console.error("Fee statement error:", e);
        res.status(500).json({ success: false, message: "Unable to generate fee statement." });
    }
};

exports.getCardStats = async (req, res) => {
    try {
        const since = new Date(Date.now() - 30 * 86400000).toISOString();
        const f = typeFilter(req);
        const [byType, byClass, byUser] = await Promise.all([
            allQuery(`SELECT cardType, COUNT(*) n FROM generated_cards WHERE createdAt >= ? AND ${f.sql} GROUP BY cardType ORDER BY n DESC`, [since, ...f.params]),
            allQuery(`SELECT className, COUNT(*) n FROM generated_cards WHERE createdAt >= ? AND ${f.sql} AND className IS NOT NULL AND className != '' GROUP BY className ORDER BY n DESC LIMIT 10`, [since, ...f.params]),
            allQuery(`SELECT generatedByName, COUNT(*) n FROM generated_cards WHERE createdAt >= ? AND ${f.sql} GROUP BY generatedByName ORDER BY n DESC LIMIT 10`, [since, ...f.params])
        ]);
        const total = byType.reduce((s, r) => s + Number(r.n || 0), 0);
        res.json({ success: true, total, byType, byClass, byUser, since });
    } catch (e) {
        console.error("Card stats error:", e);
        res.status(500).json({ success: false, message: "Unable to load generation stats." });
    }
};

exports.listGenerated = async (req, res) => {
    try {
        const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
        const f = typeFilter(req);
        const rows = await allQuery(
            `SELECT * FROM generated_cards WHERE ${f.sql} ORDER BY id DESC LIMIT ?`, [...f.params, limit]
        );
        res.json({ success: true, cards: rows });
    } catch (e) {
        console.error("Generated cards list error:", e);
        res.status(500).json({ success: false, message: "Unable to load generated cards." });
    }
};
