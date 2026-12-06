// Hall Tickets — exam seat/room allocation and printable tickets.
const { allQuery, runQuery } = require("../db");
const pagination = require("../utils/pagination");
const logAudit = require("../utils/auditLogger");
const { generateHallTicketBuffer, generateHallTicketsBuffer } = require("../utils/hallTicketPdf");

const manage = ["admin", "principal", "manager"];

// exams has no academicYear column — derive it from the linked definition.
const AY = `(SELECT ay.name FROM exam_definitions ed LEFT JOIN academic_years ay ON ay.id = ed.academicYearId WHERE ed.id = e.examDefinitionId)`;

const studentOrder = `ORDER BY CAST(s.rollNumber AS INTEGER), s.studentName`;

// Exams available for hall ticket allocation.
exports.listExams = async (req, res) => {
    try {
        const rows = await allQuery(
            `SELECT e.id, e.examName, e.className, e.status, ${AY} AS academicYear,
                    (SELECT COUNT(*) FROM hall_tickets ht WHERE ht.examId = e.id) AS ticketCount
             FROM exams e ORDER BY e.id DESC`
        );
        res.json(Array.isArray(rows) ? rows : []);
    } catch (e) {
        console.error("Hall ticket exams error:", e);
        res.status(500).json({ success: false, message: "Unable to load exams." });
    }
};

// Students of an exam's class, with their allocation status.
exports.listStudents = async (req, res) => {
    const examId = Number(req.params.examId || req.query.examId);
    if (!Number.isInteger(examId)) return res.status(400).json({ success: false, message: "Invalid exam." });
    try {
        const exam = (await allQuery(`SELECT id, examName, className, ${AY} AS academicYear FROM exams e WHERE id=?`, [examId]))[0];
        if (!exam) return res.status(404).json({ success: false, message: "Exam not found." });
        const rows = await allQuery(
            `SELECT s.id, s.studentName, s.rollNumber, s.className, s.admissionNumber,
                    ht.id AS ticketId, ht.seatNumber, ht.roomNumber, ht.status AS ticketStatus
             FROM students s
             LEFT JOIN hall_tickets ht ON ht.studentId = s.id AND ht.examId = ?
             WHERE s.className = ? AND (s.status IS NULL OR s.status = 'active')
             ${studentOrder}`,
            [examId, exam.className]
        );
        res.json({ success: true, exam, students: rows });
    } catch (e) {
        console.error("Hall ticket students error:", e);
        res.status(500).json({ success: false, message: "Unable to load students." });
    }
};

// Paginated list of allocated hall tickets.
exports.list = async (req, res) => {
    const pg = pagination.parse(req.query, 20);
    const { examId, room, status, search } = req.query;
    const where = ["1=1"];
    const params = [];
    if (examId && Number.isFinite(Number(examId))) { where.push("ht.examId = ?"); params.push(Number(examId)); }
    if (room) { where.push("ht.roomNumber = ?"); params.push(String(room)); }
    if (status) { where.push("ht.status = ?"); params.push(String(status)); }
    if (search) {
        where.push("(LOWER(s.studentName) LIKE LOWER(?) OR LOWER(s.rollNumber) LIKE LOWER(?) OR LOWER(ht.seatNumber) LIKE LOWER(?))");
        const v = `%${search}%`;
        params.push(v, v, v);
    }
    const from = `FROM hall_tickets ht
        LEFT JOIN students s ON ht.studentId = s.id
        LEFT JOIN exams e ON ht.examId = e.id
        WHERE ${where.join(" AND ")}`;
    const cols = `SELECT ht.id, ht.examId, ht.studentId, ht.seatNumber, ht.roomNumber, ht.status, ht.createdAt,
        s.studentName, s.rollNumber, s.className, s.admissionNumber, e.examName, ${AY} AS academicYear`;
    try {
        if (!pg) {
            const rows = await allQuery(`${cols} ${from} ${studentOrder}`, params);
            return res.json(rows);
        }
        const [rows, count] = await Promise.all([
            allQuery(`${cols} ${from} ${studentOrder} LIMIT ? OFFSET ?`, [...params, pg.limit, pg.offset]),
            allQuery(`SELECT COUNT(*) AS n ${from}`, params)
        ]);
        pagination.envelope(res, rows, count[0]?.n || 0, pg);
    } catch (e) {
        console.error("Hall ticket list error:", e);
        res.status(500).json({ success: false, message: "Unable to load hall tickets." });
    }
};

// Allocate seats/rooms for every active student of an exam's class.
exports.allocate = async (req, res) => {
    const examId = Number(req.body.examId);
    if (!Number.isInteger(examId)) return res.status(400).json({ success: false, message: "Invalid exam." });
    const capacity = Math.min(200, Math.max(1, Number(req.body.capacity) || 30));
    try {
        const exam = (await allQuery(`SELECT id, examName, className, ${AY} AS academicYear FROM exams e WHERE id=?`, [examId]))[0];
        if (!exam) return res.status(404).json({ success: false, message: "Exam not found." });
        const students = await allQuery(
            `SELECT id FROM students WHERE className = ? AND (status IS NULL OR status = 'active')
             ORDER BY CAST(rollNumber AS INTEGER), studentName`, [exam.className]
        );
        if (!students.length) return res.status(400).json({ success: false, message: "No active students in this class." });

        const now = new Date().toISOString();
        for (let i = 0; i < students.length; i++) {
            const room = Math.floor(i / capacity) + 1;
            const seat = (i % capacity) + 1;
            const seatNumber = `R${room}-S${String(seat).padStart(2, "0")}`;
            const roomNumber = `Room ${room}`;
            await runQuery(
                `INSERT INTO hall_tickets (examId, studentId, seatNumber, roomNumber, status, createdBy, createdByName, createdAt)
                 VALUES (?, ?, ?, ?, 'allocated', ?, ?, ?)
                 ON CONFLICT(examId, studentId) DO UPDATE SET
                    seatNumber=excluded.seatNumber, roomNumber=excluded.roomNumber,
                    status='allocated', createdBy=excluded.createdBy,
                    createdByName=excluded.createdByName, createdAt=excluded.createdAt`,
                [examId, students[i].id, seatNumber, roomNumber, req.user?.id || null, req.user?.name || "", now]
            );
        }
        logAudit({ userId: req.user?.id, action: "HALL_TICKETS_ALLOCATED", entityType: "exam", entityId: examId,
            details: { count: students.length, capacity, className: exam.className } }).catch(() => {});
        res.json({ success: true, allocated: students.length, rooms: Math.ceil(students.length / capacity) });
    } catch (e) {
        console.error("Hall ticket allocate error:", e);
        res.status(500).json({ success: false, message: "Unable to allocate hall tickets." });
    }
};

const ticketRow = async (id) => (await allQuery(
    `SELECT ht.*, s.studentName, s.rollNumber, s.className, s.admissionNumber,
            e.examName, ${AY} AS academicYear
     FROM hall_tickets ht
     LEFT JOIN students s ON ht.studentId = s.id
     LEFT JOIN exams e ON ht.examId = e.id
     WHERE ht.id = ?`, [id]
))[0];

// Single hall ticket PDF.
exports.downloadOne = async (req, res) => {
    const id = Number(req.params.id);
    try {
        const ticket = await ticketRow(id);
        if (!ticket) return res.status(404).json({ success: false, message: "Hall ticket not found." });
        const buffer = await generateHallTicketBuffer({ ticket });
        const name = `HallTicket_${String(ticket.rollNumber || ticket.studentName || "student").replace(/[^a-z0-9._-]+/gi, "_")}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
        res.send(buffer);
    } catch (e) {
        console.error("Hall ticket pdf error:", e);
        res.status(500).json({ success: false, message: "Unable to generate hall ticket." });
    }
};

// Bulk PDF for an exam.
exports.downloadExam = async (req, res) => {
    const examId = Number(req.params.examId);
    try {
        const exam = (await allQuery(`SELECT id, examName, className FROM exams WHERE id=?`, [examId]))[0];
        if (!exam) return res.status(404).json({ success: false, message: "Exam not found." });
        const tickets = await allQuery(
            `SELECT ht.*, s.studentName, s.rollNumber, s.className, s.admissionNumber,
                    e.examName, ${AY} AS academicYear
             FROM hall_tickets ht
             LEFT JOIN students s ON ht.studentId = s.id
             LEFT JOIN exams e ON ht.examId = e.id
             WHERE ht.examId = ?
             ${studentOrder}`, [examId]
        );
        const buffer = await generateHallTicketsBuffer({ tickets });
        const name = `HallTickets_${String(exam.className || exam.examName || "exam").replace(/[^a-z0-9._-]+/gi, "_")}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
        res.send(buffer);
    } catch (e) {
        console.error("Hall ticket bulk pdf error:", e);
        res.status(500).json({ success: false, message: "Unable to generate hall tickets." });
    }
};

// Remove one allocation.
exports.remove = async (req, res) => {
    const id = Number(req.params.id);
    try {
        const ticket = await ticketRow(id);
        if (!ticket) return res.status(404).json({ success: false, message: "Hall ticket not found." });
        await runQuery(`DELETE FROM hall_tickets WHERE id=?`, [id]);
        logAudit({ userId: req.user?.id, action: "HALL_TICKET_DELETED", entityType: "student", entityId: ticket.studentId,
            details: { examId: ticket.examId, seatNumber: ticket.seatNumber } }).catch(() => {});
        res.json({ success: true });
    } catch (e) {
        console.error("Hall ticket delete error:", e);
        res.status(500).json({ success: false, message: "Unable to delete hall ticket." });
    }
};
