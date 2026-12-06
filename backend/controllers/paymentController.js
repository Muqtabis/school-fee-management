const db = require("../db");
const logAudit = require("../utils/auditLogger");
const XLSX = require("xlsx");
const archiver = require("archiver");
const { generateReceiptBuffer, receiptFileName, safeName } = require("../utils/receiptPdf");
const pagination = require("../utils/pagination");

const activePaymentCondition = `
    (
        status IS NULL
        OR status != 'reversed'
    )
`;

// Promisified helpers for the export builder.
const allQ = (sql, params = []) =>
    new Promise((resolve, reject) => db.all(sql, params, (e, r) => (e ? reject(e) : resolve(r || []))));
const getQ = (sql, params = []) =>
    new Promise((resolve, reject) => db.get(sql, params, (e, r) => (e ? reject(e) : resolve(r))));
const runQ = (sql, params = []) =>
    new Promise((resolve, reject) => db.run(sql, params, function (e) { return e ? reject(e) : resolve(this); }));

// =====================================================
// PAYMENT COUNTS
// =====================================================
exports.getPaymentCounts = (req, res) => {
    const { search, className, paymentMode, dateFrom, dateTo } = req.query;
    let baseSql = `
        FROM payments
        LEFT JOIN students ON payments.studentId = students.id
        WHERE 1 = 1
    `;
    const params = [];
    if (search) {
        baseSql += ` AND (LOWER(students.studentName) LIKE LOWER(?) OR LOWER(students.rollNumber) LIKE LOWER(?) OR LOWER(students.className) LIKE LOWER(?))`;
        const val = `%${search}%`;
        params.push(val, val, val);
    }
    if (className && className !== "All") { baseSql += ` AND students.className = ?`; params.push(className); }
    if (paymentMode && paymentMode !== "All") { baseSql += ` AND payments.paymentMode = ?`; params.push(paymentMode); }
    if (dateFrom) { baseSql += ` AND payments.paymentDate >= ?`; params.push(dateFrom); }
    if (dateTo) { baseSql += ` AND payments.paymentDate <= ?`; params.push(dateTo); }

    const sql = `
        SELECT
            SUM(CASE WHEN (payments.status IS NULL OR payments.status != 'reversed') THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN payments.status = 'reversed' THEN 1 ELSE 0 END) AS reversed
        ${baseSql}
    `;

    db.get(sql, params, (err, row) => {
        if (err) { console.error("Get Payment Counts Error:", err); return res.status(500).json({ success: false, message: "Unable to load counts." }); }
        res.json({
            completed: row?.completed || 0,
            reversed: row?.reversed || 0
        });
    });
};


// =====================================================
// GET PAYMENTS
// =====================================================
exports.getPayments = (req, res) => {
    const { search, studentId, className, paymentMode, dateFrom, dateTo, status } = req.query;
    let sql = `
        SELECT payments.*, students.studentName, students.rollNumber, students.className, students.fatherName,
               students.status AS studentStatus, ay.name AS academicYearName
        FROM payments
        LEFT JOIN students ON payments.studentId = students.id
        LEFT JOIN student_fee_accounts sfa ON payments.feeAccountId = sfa.id
        LEFT JOIN student_enrollments se ON sfa.enrollmentId = se.id
        LEFT JOIN academic_years ay ON se.academicYearId = ay.id
        WHERE 1 = 1
    `;
    const params = [];
    if (search) {
        sql += ` AND (LOWER(students.studentName) LIKE LOWER(?) OR LOWER(students.rollNumber) LIKE LOWER(?) OR LOWER(students.className) LIKE LOWER(?))`;
        const val = `%${search}%`;
        params.push(val, val, val);
    }
    if (studentId) { sql += ` AND payments.studentId = ?`; params.push(studentId); }
    if (className && className !== "All") { sql += ` AND students.className = ?`; params.push(className); }
    if (paymentMode && paymentMode !== "All") { sql += ` AND payments.paymentMode = ?`; params.push(paymentMode); }
    if (dateFrom) { sql += ` AND payments.paymentDate >= ?`; params.push(dateFrom); }
    if (dateTo) { sql += ` AND payments.paymentDate <= ?`; params.push(dateTo); }

    if (status) {
        if (status === "reversed") {
            sql += ` AND payments.status = 'reversed'`;
        } else {
            sql += ` AND (payments.status IS NULL OR payments.status != 'reversed')`;
        }
    }

    sql += ` ORDER BY payments.paymentDate DESC, payments.id DESC`;

    // Server-side pagination when `page` is supplied. Existing callers that
    // only pass `limit` (dashboard, reports) keep the original array shape.
    const pg = pagination.parse(req.query);
    let countSql = null;
    let countParams = params;
    if (pg) {
        countSql = `SELECT COUNT(*) AS total FROM (${sql}) AS t`;
        countParams = params.slice();
        sql += ` LIMIT ? OFFSET ?`;
        params.push(pg.limit, pg.offset);
    } else {
        const limit = Number(req.query.limit);
        if (Number.isInteger(limit) && limit > 0) {
            sql += ` LIMIT ?`;
            params.push(limit);
        }
    }

    db.all(sql, params, (err, rows) => {
        if (err) { console.error("Get Payments Error:", err); return res.status(500).json({ success: false, message: "Unable to load payments." }); }
        if (!pg) return res.json(rows);
        db.get(countSql, countParams, (cErr, cRow) => {
            if (cErr) { console.error("Count Payments Error:", cErr); return res.status(500).json({ success: false, message: "Unable to load payments." }); }
            pagination.envelope(res, rows, cRow?.total || 0, pg);
        });
    });
};

// =====================================================
// ACTIVE ACADEMIC YEAR
// =====================================================
function getActiveYear() {
    return new Promise((resolve, reject) => {
        db.get(`SELECT * FROM academic_years WHERE status = 'active' LIMIT 1`, [], (err, year) => {
            if (err) reject(err); else resolve(year);
        });
    });
}

// =====================================================
// GET SINGLE PAYMENT
// =====================================================
exports.getPayment = (req, res) => {
    db.get(`
        SELECT payments.*, students.studentName, students.rollNumber, students.className, students.fatherName, students.contact1, ay.name AS academicYearName
        FROM payments
        LEFT JOIN students ON payments.studentId = students.id
        LEFT JOIN student_fee_accounts sfa ON payments.feeAccountId = sfa.id
        LEFT JOIN student_enrollments se ON sfa.enrollmentId = se.id
        LEFT JOIN academic_years ay ON se.academicYearId = ay.id
        WHERE payments.id = ?
    `, [req.params.id], (err, payment) => {
        if (err) { console.error("Get Payment Error:", err); return res.status(500).json({ success: false, message: "Unable to load payment." }); }
        if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
        res.json(payment);
    });
};

// =====================================================
// ADD PAYMENT (FIXED TO PROPERLY SAVE CHECKBOX LINE ITEMS)
// =====================================================
exports.addPayment = async (req, res) => {
    const { studentId, paymentDate, amount, paymentMode, remarks, lineItems } = req.body;
    if (!studentId || !paymentDate || amount === undefined || !paymentMode) {
        return res.status(400).json({ success: false, message: "Student, date, amount and payment mode are required." });
    }
    const paymentAmount = Number(amount);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
        return res.status(400).json({ success: false, message: "Payment amount must be greater than zero." });
    }

    try {
        const activeYear = await getActiveYear();
        if (!activeYear) return res.status(409).json({ success: false, message: "No active academic year is configured." });

        const student = await new Promise((resolve, reject) => {
            db.get(`SELECT * FROM students WHERE id = ?`, [studentId], (err, row) => err ? reject(err) : resolve(row));
        });
        if (!student) return res.status(404).json({ success: false, message: "Student not found." });
        if (student.status === "archived") return res.status(409).json({ success: false, message: "Archived students cannot receive payments." });

        const feeAccount = await new Promise((resolve, reject) => {
            db.get(`
                SELECT sfa.id, se.className, se.rollNumber, ay.name AS academicYearName
                FROM student_fee_accounts sfa
                INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
                INNER JOIN academic_years ay ON ay.id = se.academicYearId
                WHERE se.studentId = ? AND se.academicYearId = ? LIMIT 1
            `, [studentId, activeYear.id], (err, row) => err ? reject(err) : resolve(row));
        });
        if (!feeAccount) return res.status(409).json({ success: false, message: "Fee account not found for active year." });

        // The payment row and its line items must land together: if the line
        // items failed after the payment was inserted, a retry would create a
        // duplicate payment. Wrap both in one transaction.
        let paymentId;
        await runQ("BEGIN");
        try {
            const result = await runQ(`
                INSERT INTO payments (studentId, feeAccountId, paymentDate, amount, paymentMode, remarks, status)
                VALUES (?, ?, ?, ?, ?, ?, 'completed')
            `, [studentId, feeAccount.id, paymentDate, paymentAmount, paymentMode, remarks || ""]);
            paymentId = result.lastID;

            // Strictly save checkbox line items to database
            if (Array.isArray(lineItems) && lineItems.length > 0) {
                for (const item of lineItems) {
                    await runQ(
                        `INSERT INTO payment_line_items (paymentId, componentName, amount, mode, paidOn, reference, remark) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        [
                            paymentId,
                            item.componentName,
                            item.amount,
                            item.mode || paymentMode,
                            item.paidOn || paymentDate,
                            item.reference || "",
                            item.remark || ""
                        ]
                    );
                }
            }
            await runQ("COMMIT");
        } catch (txErr) {
            await runQ("ROLLBACK").catch(() => {});
            throw txErr;
        }

        if (student.contact1) {
            const message = `Dear Parent, ₹${paymentAmount.toFixed(2)} fee has been received for ${student.studentName}. Academic Year: ${activeYear.name}. Payment Mode: ${paymentMode}. Thank you, THE AGE SCHOOL.`;
            await new Promise(resolve => {
                db.run(`INSERT INTO notifications (studentId, paymentId, phoneNumber, message, notificationType, status, provider) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [student.id, paymentId, student.contact1, message, "SMS", "pending", "MSG91"], () => resolve());
            });
        }

        // Audit is best-effort: the payment is already committed, so an audit
        // failure must not turn into a 500 that invites a duplicate retry.
        await logAudit({
            userId: req.user.id, action: "PAYMENT_CREATED", entityType: "payment", entityId: paymentId,
            details: { studentId: student.id, studentName: student.studentName, academicYear: activeYear.name, feeAccountId: feeAccount.id, amount: paymentAmount, paymentDate, paymentMode, remarks: remarks || "" }
        }).catch((auditErr) => console.error("Audit log (PAYMENT_CREATED) failed:", auditErr));

        res.status(201).json({ success: true, id: paymentId, message: "Payment added successfully." });
    } catch (error) {
        console.error("Add Payment Error:", error);
        res.status(500).json({ success: false, message: "Unable to add payment." });
    }
};

// =====================================================
// REVERSE PAYMENT
// Admin / principal reverse directly. Every other role
// submits a REQUEST with a reason; an admin/principal
// must approve it before the payment is reversed.
// =====================================================
const APPROVER_ROLES = ["admin", "principal"];

exports.reversePayment = (req, res) => {
    const paymentId = Number(req.params.id);
    const reason = String(req.body?.reason || "").trim();
    if (reason.length < 10 || /^(.)\1+$/.test(reason)) {
        return res.status(400).json({ success: false, message: "Please enter a clear reversal reason (at least 10 characters)." });
    }

    db.get(`SELECT * FROM payments WHERE id = ?`, [paymentId], (err, payment) => {
        if (err || !payment) return res.status(404).json({ success: false, message: "Payment not found." });
        if (payment.status === "reversed") return res.status(409).json({ success: false, message: "Already reversed." });

        // Non-approvers create a pending request instead of reversing.
        if (!APPROVER_ROLES.includes(req.user.role)) {
            db.run(
                `INSERT INTO payment_reverse_requests (paymentId, requestedBy, requestedByName, reason, status, createdAt)
                 VALUES (?, ?, ?, ?, 'pending', ?)`,
                [paymentId, req.user.id, req.user.name || "", reason, new Date().toISOString()],
                (insErr) => {
                    if (insErr) return res.status(500).json({ success: false, message: "Unable to submit reverse request." });
                    logAudit({
                        userId: req.user.id, action: "PAYMENT_REVERSE_REQUESTED", entityType: "payment", entityId: paymentId,
                        details: { reason }
                    }).catch((auditErr) => console.error("Audit log (reverse request) failed:", auditErr));
                    res.json({ success: true, requested: true, message: "Reverse request submitted for admin approval." });
                }
            );
            return;
        }

        // Admin / principal: reverse immediately.
        const reversedAt = new Date().toISOString();
        db.run(`UPDATE payments SET status = 'reversed', voidedAt = ?, voidedBy = ?, voidReason = ? WHERE id = ? AND (status IS NULL OR status != 'reversed')`,
            [reversedAt, req.user.id, reason, paymentId], (updateErr) => {
            if (updateErr) return res.status(500).json({ success: false, message: "Unable to reverse." });
            logAudit({
                userId: req.user.id, action: "PAYMENT_REVERSED", entityType: "payment", entityId: paymentId,
                details: { studentId: payment.studentId, feeAccountId: payment.feeAccountId, amount: payment.amount, reason, reversedAt }
            })
                .catch((auditErr) => console.error("Audit log (PAYMENT_REVERSED) failed:", auditErr))
                .finally(() => res.json({ success: true, message: "Payment reversed successfully." }));
        });
    });
};

// Correct the reason on an already-reversed payment (admin/principal only).
// The reversal itself is untouched — only the explanation is fixed.
exports.updateVoidReason = (req, res) => {
    const paymentId = Number(req.params.id);
    const reason = String(req.body?.reason || "").trim();
    if (!paymentId) return res.status(400).json({ success: false, message: "Invalid payment ID." });
    if (reason.length < 10 || /^(.)\1+$/.test(reason)) {
        return res.status(400).json({ success: false, message: "Please enter a clear reason (at least 10 characters)." });
    }
    db.get(`SELECT id, status FROM payments WHERE id = ?`, [paymentId], (err, payment) => {
        if (err || !payment) return res.status(404).json({ success: false, message: "Payment not found." });
        if (payment.status !== "reversed") return res.status(409).json({ success: false, message: "Only reversed payments can have their reason edited." });
        db.run(`UPDATE payments SET voidReason = ? WHERE id = ?`, [reason, paymentId], function (uErr) {
            if (uErr) return res.status(500).json({ success: false, message: "Unable to update reason." });
            logAudit({ userId: req.user.id, action: "PAYMENT_VOID_REASON_UPDATED", entityType: "payment", entityId: paymentId, details: { reason } }).catch(() => {});
            res.json({ success: true, message: "Reason updated." });
        });
    });
};

// Pending reverse requests (admin / principal only).
exports.getReverseRequests = (req, res) => {
    db.all(
        `SELECT r.*, p.amount, p.paymentDate, p.paymentMode,
                s.studentName, s.rollNumber, s.className
         FROM payment_reverse_requests r
         JOIN payments p ON p.id = r.paymentId
         LEFT JOIN students s ON p.studentId = s.id
         WHERE r.status = 'pending'
         ORDER BY r.createdAt DESC`,
        [],
        (err, rows) => {
            if (err) return res.status(500).json({ success: false, message: "Unable to load reverse requests." });
            res.json(rows);
        }
    );
};

// Approve a reverse request: reverses the payment automatically.
exports.approveReverseRequest = (req, res) => {
    const requestId = Number(req.params.id);
    if (!requestId) return res.status(400).json({ success: false, message: "Invalid request ID." });

    db.get(`SELECT * FROM payment_reverse_requests WHERE id = ?`, [requestId], (err, request) => {
        if (err) return res.status(500).json({ success: false, message: "Database error." });
        if (!request) return res.status(404).json({ success: false, message: "Request not found." });
        if (request.status !== "pending") return res.status(409).json({ success: false, message: "This request was already reviewed." });

        db.get(`SELECT * FROM payments WHERE id = ?`, [request.paymentId], (pErr, payment) => {
            if (pErr || !payment) return res.status(404).json({ success: false, message: "Payment not found." });

            const reversedAt = new Date().toISOString();
            db.run(`UPDATE payments SET status = 'reversed', voidedAt = ?, voidedBy = ?, voidReason = ? WHERE id = ? AND (status IS NULL OR status != 'reversed')`,
                [reversedAt, req.user.id, request.reason, payment.id], (revErr) => {
                    if (revErr) return res.status(500).json({ success: false, message: "Unable to reverse payment." });
                    db.run(`UPDATE payment_reverse_requests SET status = 'approved', reviewedBy = ?, reviewedAt = ? WHERE id = ?`,
                        [req.user.id, reversedAt, requestId], (updErr) => {
                            if (updErr) return res.status(500).json({ success: false, message: "Unable to update request." });
                            logAudit({
                                userId: req.user.id, action: "PAYMENT_REVERSE_APPROVED", entityType: "payment", entityId: payment.id,
                                details: { reason: request.reason, requestedBy: request.requestedBy, reversedAt }
                            }).catch((auditErr) => console.error("Audit log (reverse approved) failed:", auditErr));
                            res.json({ success: true, message: "Request approved — payment reversed successfully." });
                        }
                    );
                }
            );
        });
    });
};

// Reject a reverse request without touching the payment.
exports.rejectReverseRequest = (req, res) => {
    const requestId = Number(req.params.id);
    if (!requestId) return res.status(400).json({ success: false, message: "Invalid request ID." });

    db.get(`SELECT * FROM payment_reverse_requests WHERE id = ?`, [requestId], (err, request) => {
        if (err) return res.status(500).json({ success: false, message: "Database error." });
        if (!request) return res.status(404).json({ success: false, message: "Request not found." });
        if (request.status !== "pending") return res.status(409).json({ success: false, message: "This request was already reviewed." });

        db.run(`UPDATE payment_reverse_requests SET status = 'rejected', reviewedBy = ?, reviewedAt = ? WHERE id = ?`,
            [req.user.id, new Date().toISOString(), requestId], (updErr) => {
                if (updErr) return res.status(500).json({ success: false, message: "Unable to reject request." });
                res.json({ success: true, message: "Reverse request rejected." });
            }
        );
    });
};

// =====================================================
// EDIT PAYMENT (once‑only)
// A payment may be edited a single time to correct mistakes
// (e.g. wrong amount or mode). The editCount field records how
// many edits have been applied; the UI disables the button after
// the first successful edit.
// =====================================================
exports.editPayment = (req, res) => {
    const paymentId = Number(req.params.id);
    const { amount, paymentMode, paymentDate, remarks, lineItems } = req.body || {};

    if (!paymentId) return res.status(400).json({ success: false, message: "Invalid payment ID." });

    db.get(`SELECT * FROM payments WHERE id = ?`, [paymentId], (err, payment) => {
        if (err) return res.status(500).json({ success: false, message: "Database error." });
        if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
        if (Number(payment.editCount || 0) >= 1) return res.status(409).json({ success: false, message: "This payment has already been edited once." });
        if (payment.status === "reversed") return res.status(409).json({ success: false, message: "A reversed payment cannot be edited." });

        // If full line items were provided, they are the source of truth:
        // the receipt's component rows AND the total must agree.
        const hasLineItems = Array.isArray(lineItems) && lineItems.length > 0;
        const newAmount = hasLineItems
            ? lineItems.reduce((s, li) => s + Number(li.amount || 0), 0)
            : Number(amount);

        if (!Number.isFinite(newAmount) || newAmount <= 0) {
            return res.status(400).json({ success: false, message: "Payment amount must be greater than zero." });
        }
        if (hasLineItems && newAmount <= 0) {
            return res.status(400).json({ success: false, message: "Fee components must add up to a positive amount." });
        }

        const updateFields = ["amount = ?", "editCount = ?"];
        const updateVals = [newAmount, Number(payment.editCount || 0) + 1];
        if (typeof paymentMode !== "undefined") { updateFields.push("paymentMode = ?"); updateVals.push(paymentMode); }
        if (typeof paymentDate !== "undefined") { updateFields.push("paymentDate = ?"); updateVals.push(paymentDate); }
        if (typeof remarks !== "undefined") { updateFields.push("remarks = ?"); updateVals.push(remarks || ""); }
        updateVals.push(paymentId);

        db.run("BEGIN", (bErr) => {
            if (bErr) return res.status(500).json({ success: false, message: "Unable to start edit." });
            db.run(
                `UPDATE payments SET ${updateFields.join(", ")} WHERE id = ?`,
                updateVals,
                function (updateErr) {
                    if (updateErr) { db.run("ROLLBACK", () => {}); return res.status(500).json({ success: false, message: "Unable to edit payment." }); }

                    if (!hasLineItems) {
                        db.run("COMMIT", () => {
                            res.json({ success: true, message: "Payment edited successfully.", newEditCount: Number(payment.editCount || 0) + 1 });
                        });
                        return;
                    }

                    db.run(`DELETE FROM payment_line_items WHERE paymentId = ?`, [paymentId], (delErr) => {
                        if (delErr) { db.run("ROLLBACK", () => {}); return res.status(500).json({ success: false, message: "Unable to update fee components." }); }

                        let i = 0;
                        const insertNext = () => {
                            if (i >= lineItems.length) {
                                db.run("COMMIT", () => {
                                    logAudit({
                                        userId: req.user.id, action: "PAYMENT_EDITED", entityType: "payment", entityId: paymentId,
                                        details: { oldAmount: payment.amount, newAmount, componentCount: lineItems.length }
                                    }).catch((auditErr) => console.error("Audit log (PAYMENT_EDITED) failed:", auditErr));
                                    res.json({ success: true, message: "Payment edited successfully.", newEditCount: Number(payment.editCount || 0) + 1 });
                                });
                                return;
                            }
                            const li = lineItems[i++];
                            db.run(
                                `INSERT INTO payment_line_items (paymentId, componentName, amount, mode, paidOn, reference, remark) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                                [paymentId, String(li.componentName || "Fee"), Number(li.amount || 0), li.mode || paymentMode || payment.paymentMode,
                                 li.paidOn || paymentDate || payment.paymentDate, li.reference || "", li.remark || ""],
                                (insErr) => {
                                    if (insErr) { db.run("ROLLBACK", () => {}); return res.status(500).json({ success: false, message: "Unable to update fee components." }); }
                                    insertNext();
                                }
                            );
                        };
                        insertNext();
                    });
                }
            );
        });
    });
};

// =====================================================

// =====================================================
// PAYMENT EDIT REQUESTS
// Non-approvers submit a proposed edit with a reason;
// admin/principal approve (apply the edit) or reject.
// =====================================================

// Apply an edit to a payment using already-validated values.
// `done(err, info)` is called after the transaction settles.
function applyPaymentEdit(payment, values, actorId, done) {
    const { amount, paymentMode, paymentDate, remarks, lineItems } = values;
    const hasLineItems = Array.isArray(lineItems) && lineItems.length > 0;
    const newAmount = hasLineItems
        ? lineItems.reduce((s, li) => s + Number(li.amount || 0), 0)
        : Number(amount);
    if (!Number.isFinite(newAmount) || newAmount <= 0) return done(new Error("Payment amount must be greater than zero."));

    const updateFields = ["amount = ?", "editCount = ?"];
    const updateVals = [newAmount, Number(payment.editCount || 0) + 1];
    if (typeof paymentMode !== "undefined") { updateFields.push("paymentMode = ?"); updateVals.push(paymentMode); }
    if (typeof paymentDate !== "undefined") { updateFields.push("paymentDate = ?"); updateVals.push(paymentDate); }
    if (typeof remarks !== "undefined") { updateFields.push("remarks = ?"); updateVals.push(remarks || ""); }
    updateVals.push(payment.id);

    db.run("BEGIN", (bErr) => {
        if (bErr) return done(bErr);
        db.run(`UPDATE payments SET ${updateFields.join(", ")} WHERE id = ?`, updateVals, function (uErr) {
            if (uErr) { db.run("ROLLBACK", () => {}); return done(uErr); }
            if (!hasLineItems) {
                return db.run("COMMIT", (cErr) => done(cErr, { newAmount }));
            }
            db.run(`DELETE FROM payment_line_items WHERE paymentId = ?`, [payment.id], (dErr) => {
                if (dErr) { db.run("ROLLBACK", () => {}); return done(dErr); }
                let i = 0;
                const next = () => {
                    if (i >= lineItems.length) return db.run("COMMIT", (cErr) => done(cErr, { newAmount }));
                    const li = lineItems[i++];
                    db.run(
                        `INSERT INTO payment_line_items (paymentId, componentName, amount, mode, paidOn, reference, remark) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        [payment.id, String(li.componentName || "Fee"), Number(li.amount || 0), li.mode || paymentMode || payment.paymentMode,
                         li.paidOn || paymentDate || payment.paymentDate, li.reference || "", li.remark || ""],
                        (iErr) => {
                            if (iErr) { db.run("ROLLBACK", () => {}); return done(iErr); }
                            next();
                        }
                    );
                };
                next();
            });
        });
    });
}

exports.requestEdit = (req, res) => {
    const paymentId = Number(req.params.id);
    const body = req.body || {};
    const reason = String(body.reason || "").trim();
    if (!paymentId) return res.status(400).json({ success: false, message: "Invalid payment ID." });
    if (reason.length < 10 || /^(.)\1+$/.test(reason)) return res.status(400).json({ success: false, message: "Please enter a clear reason (at least 10 characters)." });

    const values = {
        amount: Number(body.amount),
        paymentMode: String(body.paymentMode || ""),
        paymentDate: String(body.paymentDate || "").slice(0, 10),
        remarks: String(body.remarks || ""),
        lineItems: Array.isArray(body.lineItems) ? body.lineItems : []
    };
    if (!Number.isFinite(values.amount) || values.amount <= 0) return res.status(400).json({ success: false, message: "Payment amount must be greater than zero." });

    db.get(`SELECT * FROM payments WHERE id = ?`, [paymentId], (err, payment) => {
        if (err) return res.status(500).json({ success: false, message: "Database error." });
        if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
        if (payment.status === "reversed") return res.status(409).json({ success: false, message: "A reversed payment cannot be edited." });
        if (Number(payment.editCount || 0) >= 1) return res.status(409).json({ success: false, message: "This payment has already been edited once." });

        // Admin / principal edit directly (same as before).
        if (APPROVER_ROLES.includes(req.user.role)) {
            return applyPaymentEdit(payment, values, req.user.id, (e, info) => {
                if (e) return res.status(500).json({ success: false, message: e.message || "Unable to edit payment." });
                logAudit({ userId: req.user.id, action: "PAYMENT_EDITED", entityType: "payment", entityId: paymentId,
                    details: { oldAmount: payment.amount, newAmount: info.newAmount, direct: true } }).catch(() => {});
                res.json({ success: true, message: "Payment edited successfully.", applied: true });
            });
        }

        // Staff: check for an existing pending request.
        db.get(`SELECT id FROM payment_edit_requests WHERE paymentId = ? AND status = 'pending'`, [paymentId], (rErr, existing) => {
            if (rErr) return res.status(500).json({ success: false, message: "Database error." });
            if (existing) return res.status(409).json({ success: false, message: "An edit request is already pending for this payment." });
            // Name may be missing from older tokens — resolve it from the users table.
            db.get(`SELECT name, email FROM users WHERE id = ?`, [req.user.id], (uErr, requester) => {
                const requesterName = req.user.name || requester?.name || requester?.email || "";
            db.run(
                `INSERT INTO payment_edit_requests
                 (paymentId, requestedBy, requestedByName, reason, proposedAmount, proposedMode, proposedDate, proposedRemarks, proposedLineItems, status, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
                [paymentId, req.user.id, requesterName, reason, values.amount, values.paymentMode, values.paymentDate,
                 values.remarks, JSON.stringify(values.lineItems), new Date().toISOString()],
                function (iErr) {
                    if (iErr) return res.status(500).json({ success: false, message: "Unable to submit edit request." });
                    logAudit({ userId: req.user.id, action: "PAYMENT_EDIT_REQUESTED", entityType: "payment", entityId: paymentId,
                        details: { reason, oldAmount: payment.amount, proposedAmount: values.amount } }).catch(() => {});
                    res.json({ success: true, requested: true, message: "Edit request submitted for admin approval." });
                }
            );
        });
    });
    });
};

exports.getEditRequests = (req, res) => {
    db.all(
        `SELECT r.*, p.amount AS currentAmount, p.paymentMode AS currentMode, p.paymentDate AS currentDate,
                s.studentName, s.rollNumber, s.className,
                COALESCE(NULLIF(r.requestedByName, ''), u.name, u.email, '') AS displayRequester
         FROM payment_edit_requests r
         JOIN payments p ON p.id = r.paymentId
         LEFT JOIN students s ON p.studentId = s.id
         LEFT JOIN users u ON u.id = r.requestedBy
         WHERE r.status = 'pending'
         ORDER BY r.createdAt DESC`,
        [],
        (err, rows) => {
            if (err) return res.status(500).json({ success: false, message: "Unable to load edit requests." });
            const shaped = (rows || []).map((r) => {
                let lineItems = [];
                try { lineItems = JSON.parse(r.proposedLineItems || "[]"); } catch (e) { lineItems = []; }
                return { ...r, lineItems };
            });
            res.json(shaped);
        }
    );
};

exports.approveEditRequest = (req, res) => {
    const requestId = Number(req.params.id);
    if (!requestId) return res.status(400).json({ success: false, message: "Invalid request ID." });
    db.get(`SELECT * FROM payment_edit_requests WHERE id = ?`, [requestId], (err, request) => {
        if (err) return res.status(500).json({ success: false, message: "Database error." });
        if (!request) return res.status(404).json({ success: false, message: "Request not found." });
        if (request.status !== "pending") return res.status(409).json({ success: false, message: "This request was already reviewed." });
        db.get(`SELECT * FROM payments WHERE id = ?`, [request.paymentId], (pErr, payment) => {
            if (pErr || !payment) return res.status(404).json({ success: false, message: "Payment not found." });
            if (Number(payment.editCount || 0) >= 1) {
                return db.run(`UPDATE payment_edit_requests SET status='rejected', reviewedBy=?, reviewedAt=? WHERE id=?`,
                    [req.user.id, new Date().toISOString(), requestId], () =>
                    res.status(409).json({ success: false, message: "Payment was already edited — request auto-rejected." }));
            }
            let lineItems = [];
            try { lineItems = JSON.parse(request.proposedLineItems || "[]"); } catch (e) { lineItems = []; }
            const values = {
                amount: request.proposedAmount,
                paymentMode: request.proposedMode,
                paymentDate: request.proposedDate,
                remarks: request.proposedRemarks,
                lineItems
            };
            applyPaymentEdit(payment, values, req.user.id, (e, info) => {
                if (e) return res.status(500).json({ success: false, message: e.message || "Unable to apply edit." });
                db.run(`UPDATE payment_edit_requests SET status='approved', reviewedBy=?, reviewedAt=? WHERE id=?`,
                    [req.user.id, new Date().toISOString(), requestId], (uErr) => {
                        if (uErr) return res.status(500).json({ success: false, message: "Unable to update request." });
                        logAudit({ userId: req.user.id, action: "PAYMENT_EDIT_APPROVED", entityType: "payment", entityId: payment.id,
                            details: { reason: request.reason, requestedBy: request.requestedByName, oldAmount: payment.amount, newAmount: info.newAmount } }).catch(() => {});
                        res.json({ success: true, message: "Edit request approved and applied." });
                    });
            });
        });
    });
};

exports.rejectEditRequest = (req, res) => {
    const requestId = Number(req.params.id);
    if (!requestId) return res.status(400).json({ success: false, message: "Invalid request ID." });
    db.get(`SELECT id, status FROM payment_edit_requests WHERE id = ?`, [requestId], (err, request) => {
        if (err) return res.status(500).json({ success: false, message: "Database error." });
        if (!request) return res.status(404).json({ success: false, message: "Request not found." });
        if (request.status !== "pending") return res.status(409).json({ success: false, message: "This request was already reviewed." });
        db.run(`UPDATE payment_edit_requests SET status='rejected', reviewedBy=?, reviewedAt=? WHERE id=?`,
            [req.user.id, new Date().toISOString(), requestId], (uErr) => {
                if (uErr) return res.status(500).json({ success: false, message: "Unable to reject request." });
                res.json({ success: true, message: "Edit request rejected." });
            });
    });
};

// STUDENT FEE HISTORY (FIXED: FETCHES ASSOCIATED LINE ITEMS)
// =====================================================
exports.studentFeeHistory = async (req, res) => {
    try {
        const studentId = Number(req.params.studentId);
        const year = await getActiveYear();
        if (!year) return res.status(404).json({ success: false, message: "No active year." });

        const account = await new Promise((resolve, reject) => {
            db.get(`
                SELECT sfa.id, ay.name AS academicYearName, se.className, se.rollNumber, s.studentName
                FROM student_fee_accounts sfa
                INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
                INNER JOIN academic_years ay ON ay.id = se.academicYearId
                INNER JOIN students s ON s.id = se.studentId
                WHERE se.studentId = ? AND se.academicYearId = ? LIMIT 1
            `, [studentId, year.id], (err, row) => err ? reject(err) : resolve(row));
        });
        if (!account) return res.status(404).json({ success: false, message: "Fee account not found." });

        const items = await new Promise((resolve, reject) => {
            db.all(`
                SELECT sfi.*, fc.componentName, fc.componentKey, fc.sortOrder
                FROM student_fee_items sfi
                INNER JOIN fee_components fc ON fc.id = sfi.componentId
                WHERE sfi.feeAccountId = ? ORDER BY fc.sortOrder
            `, [account.id], (err, rows) => err ? reject(err) : resolve(rows));
        });

        const payments = await new Promise((resolve, reject) => {
            db.all(`SELECT * FROM payments WHERE feeAccountId = ? ORDER BY paymentDate DESC, id DESC`, [account.id], async (err, rows) => {
                if (err) return reject(err);
                try {
                    for (let i = 0; i < rows.length; i++) {
                        rows[i].lineItems = await new Promise((resItem, rejItem) => {
                            db.all(`SELECT * FROM payment_line_items WHERE paymentId = ?`, [rows[i].id], (err, items) => {
                                if (err) rejItem(err); else resItem(items || []);
                            });
                        });
                    }
                    resolve(rows);
                } catch (e) {
                    reject(e);
                }
            });
        });

        const totalFee = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const totalPaid = payments.filter(p => p.status !== "reversed").reduce((sum, p) => sum + Number(p.amount || 0), 0);

        res.json({
            student: { id: studentId, studentName: account.studentName, className: account.className, rollNumber: account.rollNumber },
            academicYear: { id: year.id, name: year.name, status: year.status },
            items, payments, totalFee, totalPaid, balance: Math.max(0, totalFee - totalPaid)
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to load fee history." });
    }
};

// =====================================================
// DASHBOARD SUMMARY (RESTORED)
// =====================================================
exports.dashboardSummary = async (req, res) => {
    try {
        const year = await getActiveYear();
        if (!year) return res.status(404).json({ success: false, message: "No active academic year." });

        // These aggregates are independent — run them concurrently.
        const [totalStudents, feeData, prevDuesData, netFeeData, paymentData, totalTeachers, concessionData] = await Promise.all([
            new Promise((resolve, reject) => {
                db.get(`SELECT COUNT(*) AS total FROM student_enrollments se INNER JOIN students s ON s.id=se.studentId WHERE se.academicYearId = ? AND se.status = 'active' AND (s.status IS NULL OR s.status = 'active')`, [year.id], (err, row) => {
                    if (err) reject(err); else resolve(Number(row.total || 0));
                });
            }),
            new Promise((resolve, reject) => {
                db.get(`
                    SELECT COALESCE(SUM(CASE WHEN sfi.itemType = 'carry_forward' OR LOWER(COALESCE(fc.componentName,'')) LIKE '%previous%' THEN 0 ELSE sfi.amount END), 0) AS totalFee
                    FROM student_fee_items sfi
                    INNER JOIN student_fee_accounts sfa ON sfa.id = sfi.feeAccountId
                    INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
                    INNER JOIN students s ON s.id = se.studentId
                    LEFT JOIN fee_components fc ON fc.id = sfi.componentId
                    WHERE se.academicYearId = ? AND se.status = 'active'
                      AND (s.status IS NULL OR s.status = 'active')
                `, [year.id], (err, row) => {
                    if (err) reject(err); else resolve(Number(row.totalFee || 0));
                });
            }),
            new Promise((resolve, reject) => {
                db.get(`SELECT COALESCE(SUM(MAX(COALESCE(s.previousDues,0)-COALESCE(s.previousDuesConcession,0),0)),0) AS t
                        FROM student_enrollments se INNER JOIN students s ON s.id=se.studentId
                        WHERE se.academicYearId=? AND se.status='active' AND (s.status IS NULL OR s.status='active')`, [year.id], (err, row) => {
                    if (err) reject(err); else resolve(Number(row.t || 0));
                });
            }),
            new Promise((resolve, reject) => {
                db.get(`SELECT COALESCE(SUM(MAX(COALESCE(s.previousDues,0)-COALESCE(s.previousDuesConcession,0),0)+MAX(COALESCE(d.standardNet,0)-COALESCE(s.concessionAmount,0),0)),0) AS t
                        FROM student_enrollments se INNER JOIN students s ON s.id=se.studentId
                        LEFT JOIN student_fee_accounts sfa ON sfa.enrollmentId=se.id
                        LEFT JOIN (SELECT sfi.feeAccountId, COALESCE(SUM(CASE WHEN sfi.itemType='carry_forward' OR LOWER(COALESCE(fc.componentName,'')) LIKE '%previous%' THEN 0 ELSE sfi.amount END),0) standardNet
                                   FROM student_fee_items sfi LEFT JOIN fee_components fc ON fc.id=sfi.componentId GROUP BY sfi.feeAccountId) d ON d.feeAccountId=sfa.id
                        WHERE se.academicYearId=? AND se.status='active' AND (s.status IS NULL OR s.status='active')`, [year.id], (err, row) => {
                    if (err) reject(err); else resolve(Number(row.t || 0));
                });
            }),
            new Promise((resolve, reject) => {
                db.get(`
                    SELECT COUNT(*) AS totalPayments, COALESCE(SUM(amount), 0) AS totalCollection
                    FROM payments
                    WHERE feeAccountId IN (
                        SELECT sfa.id FROM student_fee_accounts sfa
                        INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
                        WHERE se.academicYearId = ?
                    ) AND ${activePaymentCondition}
                `, [year.id], (err, row) => {
                    if (err) reject(err); else resolve(row);
                });
            }),
            new Promise((resolve, reject) => {
                db.get(`SELECT COUNT(*) AS total FROM users WHERE role = 'teacher'`, [], (err, row) => {
                    if (err) reject(err); else resolve(Number(row.total || 0));
                });
            }),
            new Promise((resolve, reject) => {
                // Sum of granted concessions for every actively enrolled student
                // this year — the same join shape as the fee-items sum above, so
                // there is no double counting.
                db.get(`
                    SELECT COALESCE(SUM(s.concessionAmount), 0) AS totalConcessions
                    FROM student_enrollments se
                    INNER JOIN students s ON s.id = se.studentId
                    WHERE se.academicYearId = ? AND se.status = 'active'
                      AND (s.status IS NULL OR s.status = 'active')
                `, [year.id], (err, row) => {
                    if (err) reject(err); else resolve(Number(row.totalConcessions || 0));
                });
            })
        ]);

        // Concessions lower the real demand: net fee = standard - concessions.
        // Pending = net fee - collected, so the numbers always add up:
        // Total Fees (net) = Fee Collection + Pending Fees.
        const netFee = Math.max(0, netFeeData);

        res.json({
            academicYear: { id: year.id, name: year.name },
            totalStudents,
            totalTeachers,
            totalPayments: Number(paymentData.totalPayments || 0),
            totalCollection: Number(paymentData.totalCollection || 0),
            totalFee: feeData + prevDuesData,
            totalConcessions: concessionData,
            netFee,
            pendingFees: Math.max(0, netFee - Number(paymentData.totalCollection || 0))
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to load dashboard summary." });
    }
};

// =====================================================
// MONTHLY COLLECTION (RESTORED)
// =====================================================
exports.monthlyCollection = async (req, res) => {
    try {
        const year = await getActiveYear();
        if (!year) return res.json([]);

        db.all(`
            SELECT strftime('%Y-%m', paymentDate) AS month, COALESCE(SUM(amount), 0) AS collection
            FROM payments
            WHERE feeAccountId IN (
                SELECT sfa.id FROM student_fee_accounts sfa
                INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
                WHERE se.academicYearId = ?
            ) AND ${activePaymentCondition}
            GROUP BY strftime('%Y-%m', paymentDate)
            ORDER BY month ASC
        `, [year.id], (err, rows) => {
            if (err) { console.error("Monthly Collection Error:", err); return res.status(500).json({ success: false, message: "Unable to load monthly collection." }); }
            res.json(rows);
        });
    } catch (error) {
        res.status(500).json({ success: false, message: "Unable to load monthly collection." });
    }
};

// =============================================================
// FEE DEFAULTERS — read-only, admin/staff with payments access.
// Students with a positive balance for the active academic year,
// with an aging bucket. Mirrors reportSummary's ledger math.
// =============================================================
exports.getDefaulters = async (req, res) => {
    try {
        const year = await new Promise((resolve, reject) => {
            db.get(`SELECT * FROM academic_years WHERE status = 'active' ORDER BY id DESC LIMIT 1`, [], (e, r) => e ? reject(e) : resolve(r));
        });
        if (!year) return res.status(404).json({ success: false, message: "No active academic year." });

        const students = await allQ(`
            SELECT s.id AS studentId, s.studentName, s.rollNumber, s.className,
                   s.admissionNumber, s.contact1, s.previousDues, s.previousDuesConcession, s.concessionAmount,
                   sfa.id AS feeAccountId
            FROM student_enrollments se
            INNER JOIN students s ON s.id = se.studentId
            LEFT JOIN student_fee_accounts sfa ON sfa.enrollmentId = se.id
            WHERE se.academicYearId = ? AND se.status = 'active'
              AND (s.status IS NULL OR s.status = 'active')
            ORDER BY s.className ASC, CAST(NULLIF(s.rollNumber,'') AS INTEGER) ASC, s.rollNumber ASC
        `, [year.id]);

        const feeItems = await allQ(`
            SELECT sfi.feeAccountId, sfi.amount, sfi.itemType, fc.componentName
            FROM student_fee_items sfi
            INNER JOIN fee_components fc ON fc.id = sfi.componentId
        `);
        const demandBy = {};
        feeItems.forEach((r) => {
            const n = String(r.componentName || "").toLowerCase();
            if (r.itemType === "carry_forward" || n.includes("previous")) return;
            demandBy[r.feeAccountId] = (demandBy[r.feeAccountId] || 0) + Number(r.amount || 0);
        });

        const paidRows = await allQ(`
            SELECT feeAccountId, COALESCE(SUM(amount),0) AS paid
            FROM payments
            WHERE (status IS NULL OR status != 'reversed')
            GROUP BY feeAccountId
        `);
        const paidBy = {};
        paidRows.forEach((r) => { paidBy[r.feeAccountId] = Number(r.paid || 0); });

        // Follow-up tracker records for this academic year
        const followRows = await allQ(
            `SELECT studentId, status, promiseDate, note, updatedAt FROM defaulter_followups WHERE academicYear = ?`,
            [year.name]
        );
        const followBy = {};
        followRows.forEach((f) => { followBy[f.studentId] = f; });

        const today = new Date().toISOString().slice(0, 10);
        const defaulters = students.map((s) => {
            const standard = Number(demandBy[s.feeAccountId] || 0);
            const net = Math.max(0, standard - Number(s.concessionAmount || 0));
            const demand = Math.max(0, Number(s.previousDues || 0) - Number(s.previousDuesConcession || 0)) + net;
            const paid = Number(paidBy[s.feeAccountId] || 0);
            const balance = Math.max(0, demand - paid);
            const f = followBy[s.studentId] || {};
            return {
                ...s,
                totalDemand: demand,
                totalPaid: paid,
                balance,
                bucket: balance === 0 ? "clear" : paid === 0 ? "unpaid" : "partial",
                followUp: {
                    status: f.status || "not_contacted",
                    promiseDate: f.promiseDate || null,
                    note: f.note || "",
                    updatedAt: f.updatedAt || null,
                    due: !!f.promiseDate && f.promiseDate <= today
                }
            };
        }).filter((s) => s.balance > 0 && s.totalDemand > 0);

        const summary = {
            count: defaulters.length,
            totalOutstanding: defaulters.reduce((t, s) => t + s.balance, 0),
            unpaid: defaulters.filter((s) => s.bucket === "unpaid").length,
            partial: defaulters.filter((s) => s.bucket === "partial").length,
            followUpDue: defaulters.filter((s) => s.followUp.due).length,
            followed: defaulters.filter((s) => s.followUp.status !== "not_contacted").length
        };
        res.json({ success: true, academicYear: year.name, summary, defaulters });
    } catch (error) {
        console.error("Defaulters Error:", error);
        res.status(500).json({ success: false, message: "Unable to load defaulters." });
    }
};

// Save / update a defaulter's recovery follow-up (admin/accountant/principal/manager).
exports.saveFollowUp = async (req, res) => {
    try {
        const studentId = Number(req.params.studentId);
        const status = String(req.body?.status || "not_contacted").trim();
        const promiseDate = req.body?.promiseDate ? String(req.body.promiseDate).slice(0, 10) : null;
        const note = String(req.body?.note || "").trim();
        const ALLOWED = ["not_contacted", "called", "notice_given", "promised"];
        if (!studentId || studentId <= 0) return res.status(400).json({ success: false, message: "Invalid student ID." });
        if (!ALLOWED.includes(status)) return res.status(400).json({ success: false, message: "Invalid follow-up status." });

        const year = await new Promise((resolve, reject) => {
            db.get(`SELECT name FROM academic_years WHERE status='active' ORDER BY id DESC LIMIT 1`, [], (e, r) => e ? reject(e) : resolve(r));
        });
        if (!year) return res.status(404).json({ success: false, message: "No active academic year." });

        await runQ(
            `INSERT INTO defaulter_followups (studentId, academicYear, status, promiseDate, note, updatedBy, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(studentId, academicYear) DO UPDATE SET
               status=excluded.status, promiseDate=excluded.promiseDate, note=excluded.note,
               updatedBy=excluded.updatedBy, updatedAt=excluded.updatedAt`,
            [studentId, year.name, status, promiseDate, note, req.user.id, new Date().toISOString()]
        );
        logAudit({ userId: req.user.id, action: "DEFAULTER_FOLLOWUP_SAVED", entityType: "student", entityId: studentId,
            details: { status, promiseDate, academicYear: year.name } }).catch(() => {});
        res.json({ success: true, message: "Follow-up saved." });
    } catch (error) {
        console.error("Save follow-up error:", error);
        res.status(500).json({ success: false, message: "Unable to save follow-up." });
    }
};

// =====================================================
// RECEIPT
// =====================================================
exports.getReceipt = (req, res) => {
    db.get(`
        SELECT payments.*, students.studentName, students.rollNumber, students.className, students.fatherName, students.contact1, ay.name AS academicYearName
        FROM payments
        LEFT JOIN students ON payments.studentId = students.id
        LEFT JOIN student_fee_accounts sfa ON payments.feeAccountId = sfa.id
        LEFT JOIN student_enrollments se ON sfa.enrollmentId = se.id
        LEFT JOIN academic_years ay ON se.academicYearId = ay.id
        WHERE payments.id = ?
    `, [req.params.id], (err, receipt) => {
        if (err || !receipt) return res.status(404).json({ success: false, message: "Receipt not found." });
        if (receipt.status === "reversed") return res.status(409).json({ success: false, message: "Cannot generate receipt for reversed payment." });

        db.all(`SELECT * FROM payment_line_items WHERE paymentId = ?`, [receipt.id], (itemErr, items) => {
            receipt.lineItems = itemErr ? [] : (items || []);
            res.json(receipt);
        });
    });
};

// =====================================================
// REPORT SUMMARY (RESTORED)
// =====================================================
exports.reportSummary = async (req, res) => {
    try {
        const year = await getActiveYear();
        if (!year) return res.status(404).json({ success: false, message: "No active academic year." });

        const students = await new Promise((resolve, reject) => {
            db.all(`
                SELECT se.studentId, se.className, se.rollNumber, s.studentName
                FROM student_enrollments se
                INNER JOIN students s ON s.id = se.studentId
                WHERE se.academicYearId = ? AND se.status = 'active'
                  AND (s.status IS NULL OR s.status = 'active')
                ORDER BY se.className, se.rollNumber
            `, [year.id], (err, rows) => err ? reject(err) : resolve(rows));
        });

        const payments = await new Promise((resolve, reject) => {
            db.all(`
                SELECT p.id, p.studentId, p.paymentDate, p.amount, p.paymentMode, p.status, s.studentName, se.className
                FROM payments p
                INNER JOIN student_fee_accounts sfa ON sfa.id = p.feeAccountId
                INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
                INNER JOIN students s ON s.id = p.studentId
                WHERE se.academicYearId = ?
                ORDER BY p.paymentDate DESC, p.id DESC
            `, [year.id], (err, rows) => err ? reject(err) : resolve(rows));
        });

        const activePayments = payments.filter(payment => payment.status !== "reversed");
        const totalCollection = activePayments.reduce((total, payment) => total + Number(payment.amount || 0), 0);
        const totalPayments = activePayments.length;
        const totalStudents = students.length;

        const feeTotal = await new Promise((resolve, reject) => {
            db.get(`
                SELECT COALESCE(SUM(CASE WHEN sfi.itemType = 'carry_forward' OR LOWER(COALESCE(fc.componentName,'')) LIKE '%previous%' THEN 0 ELSE sfi.amount END), 0) AS total
                FROM student_fee_items sfi
                INNER JOIN student_fee_accounts sfa ON sfa.id = sfi.feeAccountId
                INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
                INNER JOIN students s ON s.id = se.studentId
                LEFT JOIN fee_components fc ON fc.id = sfi.componentId
                WHERE se.academicYearId = ? AND se.status = 'active'
                  AND (s.status IS NULL OR s.status = 'active')
            `, [year.id], (err, row) => err ? reject(err) : resolve(Number(row.total || 0)));
        });

        const averagePayment = totalPayments > 0 ? totalCollection / totalPayments : 0;
        const highestPayment = totalPayments > 0 ? Math.max(...activePayments.map(p => Number(p.amount || 0))) : 0;

        // Mode breakdown from each payment's LINE ITEMS so a payment collected
        // through multiple modes (e.g. "Cash, UPI") is split into its real modes
        // instead of creating a combined "Cash, UPI" bucket.
        const lineModeRows = await allQ(`
            SELECT li.paymentId, li.mode, COALESCE(SUM(li.amount), 0) AS amount
            FROM payment_line_items li
            INNER JOIN payments p ON p.id = li.paymentId
            INNER JOIN student_fee_accounts sfa ON sfa.id = p.feeAccountId
            INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
            WHERE se.academicYearId = ? AND (p.status IS NULL OR p.status != 'reversed')
            GROUP BY li.paymentId, li.mode
        `, [year.id]);
        const modesByPayment = {};
        lineModeRows.forEach((r) => { (modesByPayment[r.paymentId] = modesByPayment[r.paymentId] || []).push(r); });
        const modeMap = {};
        activePayments.forEach(payment => {
            const amt = Number(payment.amount || 0);
            const rows = modesByPayment[payment.id];
            if (rows && rows.length) {
                const sum = rows.reduce((t, r) => t + Number(r.amount || 0), 0);
                rows.forEach((r) => {
                    const mode = String(r.mode || payment.paymentMode || "Cash").trim();
                    const share = sum > 0 ? amt * (Number(r.amount || 0) / sum) : amt / rows.length;
                    modeMap[mode] = (modeMap[mode] || 0) + share;
                });
            } else {
                const mode = String(payment.paymentMode || "Other").trim();
                modeMap[mode] = (modeMap[mode] || 0) + amt;
            }
        });
        const modeCollection = Object.entries(modeMap)
            .map(([mode, amount]) => ({ mode, amount: Number(amount.toFixed(2)) }))
            .filter((m) => m.amount > 0)
            .sort((a, b) => b.amount - a.amount);

        // Component-level breakdown for the three big report cards:
        // assessed (from fee items) and collected (from payment line items).
        const assessedByComponent = {};
        const sfiRows = await allQ(`
            SELECT fc.componentName AS name,
                   COALESCE(SUM(CASE WHEN sfi.itemType = 'carry_forward'
                                      OR LOWER(COALESCE(fc.componentName,'')) LIKE '%previous%'
                                      THEN 0 ELSE sfi.amount END), 0) AS amount
            FROM student_fee_items sfi
            INNER JOIN fee_components fc ON fc.id = sfi.componentId
            INNER JOIN student_fee_accounts sfa ON sfa.id = sfi.feeAccountId
            INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
            INNER JOIN students st ON st.id = se.studentId
            WHERE se.academicYearId = ? AND se.status = 'active'
              AND (st.status IS NULL OR st.status = 'active')
            GROUP BY fc.componentName
        `, [year.id]);
        // Normalize names case-insensitively so "TUTION FEE" and "Tuition Fee" merge.
        const canon = (name) => String(name || "Fee").trim().toLowerCase()
            .replace(/^tuition fee \(term \d+\)$/, "tuition fee")
            .replace(/^tution fee$/, "tuition fee");
        const labels = {};
        const addAssessed = (name, amt) => { const k = canon(name); labels[k] = labels[k] || String(name || "Fee").trim(); assessedByComponent[k] = (assessedByComponent[k] || 0) + Number(amt || 0); };
        sfiRows.forEach((r) => addAssessed(r.name, r.amount));

        const collectedByComponent = {};
        const lineRows = await allQ(`
            SELECT li.componentName AS name, COALESCE(SUM(li.amount), 0) AS amount
            FROM payment_line_items li
            INNER JOIN payments p ON p.id = li.paymentId
            INNER JOIN student_fee_accounts sfa ON sfa.id = p.feeAccountId
            INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
            WHERE se.academicYearId = ? AND (p.status IS NULL OR p.status != 'reversed')
            GROUP BY li.componentName
        `, [year.id]);
        const addCollected = (name, amt) => { const k = canon(name); labels[k] = labels[k] || String(name || "Fee").trim(); collectedByComponent[k] = (collectedByComponent[k] || 0) + Number(amt || 0); };
        lineRows.forEach((r) => addCollected(r.name, r.amount));

        // Previous dues and effective concession as their own rows so the
        // "Total Fees" card sums to the net demand used everywhere else.
        const prevDuesTotal = await new Promise((resolve, reject) => {
            db.get(
                `SELECT COALESCE(SUM(MAX(COALESCE(s.previousDues, 0) - COALESCE(s.previousDuesConcession, 0), 0)), 0) AS t
                 FROM student_enrollments se INNER JOIN students s ON s.id = se.studentId
                 WHERE se.academicYearId = ? AND se.status = 'active'
                   AND (s.status IS NULL OR s.status = 'active')`,
                [year.id], (e, r) => (e ? reject(e) : resolve(Number(r.t || 0)))
            );
        });
        const concessionTotal = await new Promise((resolve, reject) => {
            db.get(
                `SELECT COALESCE(SUM(MIN(s.concessionAmount, COALESCE(d.totalItems, 0))), 0) AS t
                 FROM students s
                 LEFT JOIN (
                     SELECT se.studentId, COALESCE(SUM(CASE WHEN sfi.itemType = 'carry_forward'
                        OR LOWER(COALESCE(fc.componentName,'')) LIKE '%previous%' THEN 0 ELSE sfi.amount END), 0) totalItems
                     FROM student_enrollments se
                     JOIN student_fee_accounts sfa ON sfa.enrollmentId = se.id
                     JOIN student_fee_items sfi ON sfi.feeAccountId = sfa.id
                     LEFT JOIN fee_components fc ON fc.id = sfi.componentId
                     WHERE se.status = 'active' AND se.academicYearId = ? GROUP BY se.studentId
                 ) d ON d.studentId = s.id
                 WHERE (s.status IS NULL OR s.status = 'active') AND s.concessionAmount > 0`,
                [year.id], (e, r) => (e ? reject(e) : resolve(Number(r.t || 0)))
            );
        });
        labels["previous dues"] = "Previous Dues"; assessedByComponent["previous dues"] = prevDuesTotal;
        labels["concession"] = "Concession"; assessedByComponent["concession"] = -concessionTotal;

        // Reconcile collected line items with actual payment totals (legacy edits
        // can leave line-item sums slightly out of sync with the payment amount).
        const lineSum = Object.values(collectedByComponent).reduce((a, b) => a + b, 0);
        const delta = Number((totalCollection - lineSum).toFixed(2));
        if (Math.abs(delta) > 0.001) labels["adjustment"] = "Adjustment"; collectedByComponent["adjustment"] = delta;

        const componentNames = Array.from(new Set([...Object.keys(assessedByComponent), ...Object.keys(collectedByComponent)])).sort();
        const componentBreakdown = componentNames.map((key) => ({
            key,
            name: labels[key] || key,
            assessed: Number(assessedByComponent[key] || 0),
            collected: Number(collectedByComponent[key] || 0),
            pending: Number((Number(assessedByComponent[key] || 0) - Number(collectedByComponent[key] || 0)).toFixed(2))
        }));

        // Per-class assessed fee + active student counts (for the Reports
        // page "Remaining Balance" figures). Mirrors the ZIP bundle's
        // per-student ledger: standard fee components − concession +
        // previous dues, per active enrollment.
        const classFeeRows = await new Promise((resolve, reject) => {
            db.all(`
                SELECT
                    se.className AS className,
                    COUNT(DISTINCT se.studentId) AS students,
                    COALESCE(SUM(
                        CASE WHEN sfa.id IS NULL THEN 0
                             ELSE MAX(COALESCE(s.previousDues, 0) - COALESCE(s.previousDuesConcession, 0), 0)
                                  + MAX(COALESCE(demand.standardNet, 0) - COALESCE(s.concessionAmount, 0), 0)
                        END
                    ), 0) AS assessed
                FROM student_enrollments se
                INNER JOIN students s ON s.id = se.studentId
                LEFT JOIN student_fee_accounts sfa ON sfa.enrollmentId = se.id
                LEFT JOIN (
                    SELECT sfi.feeAccountId,
                           COALESCE(SUM(CASE WHEN sfi.itemType = 'carry_forward'
                                              OR LOWER(COALESCE(fc.componentName, '')) LIKE '%previous%'
                                              THEN 0 ELSE sfi.amount END), 0) AS standardNet
                    FROM student_fee_items sfi
                    INNER JOIN fee_components fc ON fc.id = sfi.componentId
                    GROUP BY sfi.feeAccountId
                ) demand ON demand.feeAccountId = sfa.id
                WHERE se.academicYearId = ? AND se.status = 'active'
                  AND (s.status IS NULL OR s.status = 'active')
                GROUP BY se.className
            `, [year.id], (err, rows) => err ? reject(err) : resolve(rows || []));
        });

        // Every class with active enrollments becomes a row (even with zero
        // payments), then live collections are merged on top.
        const classMap = {};
        classFeeRows.forEach((row) => {
            classMap[row.className] = {
                className: row.className,
                students: Number(row.students || 0),
                totalFee: Number(row.assessed || 0),
                payments: 0,
                collection: 0
            };
        });
        activePayments.forEach(payment => {
            const className = payment.className || "Unknown";
            if (!classMap[className]) classMap[className] = { className, students: 0, totalFee: 0, payments: 0, collection: 0 };
            classMap[className].payments += 1;
            classMap[className].collection += Number(payment.amount || 0);
        });
        const classCollection = Object.values(classMap).map((c) => ({
            ...c,
            pending: Math.max(0, c.totalFee - c.collection)
        }));

        res.json({
            period: req.query.period || "all",
            academicYear: { id: year.id, name: year.name },
            totalStudents, totalPayments, totalCollection,
            pendingFees: Math.max(0, feeTotal - totalCollection),
            totalFee: feeTotal,
            averagePayment, highestPayment, modeCollection, classCollection, componentBreakdown,
            recentPayments: activePayments.slice(0, 10)
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Unable to generate report." });
    }
};

// =====================================================
// EXPORT BUNDLE (.zip): Excel workbook + per-payment
// receipt PDFs, linked from the Payment Receipts sheet.
// GET /payments/export-bundle?period=all|month|week|today&className=...
// =====================================================
exports.exportBundle = async (req, res) => {
    try {
        const period = String(req.query.period || "all").toLowerCase();
        const classFilter = req.query.className && req.query.className !== "all"
            ? String(req.query.className)
            : null;

        const schoolName = process.env.SCHOOL_NAME || "The Age School";

        const year = await getActiveYear();
        if (!year) {
            return res.status(404).json({ success: false, message: "No active academic year to export." });
        }

        // --- period boundary (inclusive) ---
        const inPeriod = (dateStr) => {
            if (!dateStr || period === "all") return true;
            const d = new Date(dateStr); d.setHours(0, 0, 0, 0);
            const today = new Date(); today.setHours(0, 0, 0, 0);
            if (period === "today") return d.getTime() === today.getTime();
            if (period === "month") return d.getMonth() === today.getMonth() && d.getFullYear() === today.getFullYear();
            if (period === "week") {
                const day = today.getDay();
                const diff = day === 0 ? 6 : day - 1;
                const start = new Date(today); start.setDate(today.getDate() - diff); start.setHours(0, 0, 0, 0);
                return d >= start && d <= today;
            }
            return true;
        };

        // --- classes (numeric-friendly order) ---
        const classes = await allQ(`
            SELECT className, section, isLocked FROM classes
            ORDER BY CAST(NULLIF(className,'') AS INTEGER) ASC, className ASC, section ASC
        `);

        // PEN is a migrated column (db.js adds it at server start); older
        // databases may not have it yet, so detect and include it only if present.
        const studentCols = (await allQ(`PRAGMA table_info(students)`)).map((c) => c.name);
        const penSelect = studentCols.includes("penNumber") ? "s.penNumber," : "";

        // --- per-student demand / paid / balance for the active year ---
        const studentRows = await allQ(`
            SELECT
                s.id AS studentId, s.studentName, s.rollNumber, s.className,
                s.admissionNumber, s.satsNumber, ${penSelect}
                s.gender, s.dob, s.fatherName, s.motherName,
                s.contact1, s.contact2, s.studentCategory, s.remark,
                s.tuitionFee,
                s.previousDues, s.previousDuesConcession, s.concessionAmount,
                sfa.id AS feeAccountId
            FROM student_enrollments se
            INNER JOIN students s ON s.id = se.studentId
            LEFT JOIN student_fee_accounts sfa ON sfa.enrollmentId = se.id
            WHERE se.academicYearId = ? AND se.status = 'active'
              AND (s.status IS NULL OR s.status = 'active')
            ORDER BY CAST(NULLIF(s.className,'') AS INTEGER) ASC, s.className ASC,
                     CAST(NULLIF(s.rollNumber,'') AS INTEGER) ASC, s.rollNumber ASC
        `, [year.id]);

        // fee-item totals per account (standard components only feed the demand)
        const feeItemRows = await allQ(`
            SELECT sfi.feeAccountId, sfi.amount, sfi.itemType, fc.componentName
            FROM student_fee_items sfi
            INNER JOIN fee_components fc ON fc.id = sfi.componentId
        `);
        const demandByAccount = {};
        feeItemRows.forEach((r) => {
            const name = String(r.componentName || "").toLowerCase();
            if (r.itemType === "carry_forward" || name.includes("previous")) return;
            demandByAccount[r.feeAccountId] = (demandByAccount[r.feeAccountId] || 0) + Number(r.amount || 0);
        });

        // paid per account (non-reversed)
        const paidRows = await allQ(`
            SELECT feeAccountId, COALESCE(SUM(amount),0) AS paid
            FROM payments
            WHERE ${activePaymentCondition}
            GROUP BY feeAccountId
        `);
        const paidByAccount = {};
        paidRows.forEach((r) => { paidByAccount[r.feeAccountId] = Number(r.paid || 0); });

        // Compose per-student ledger with balance.
        const buildLedger = (s) => {
            const prevDues = Math.max(0, Number(s.previousDues || 0) - Number(s.previousDuesConcession || 0));
            const concession = Number(s.concessionAmount || 0);
            const standard = Number(demandByAccount[s.feeAccountId] || 0);
            const netAcademic = Math.max(0, standard - concession);
            const totalDemand = prevDues + netAcademic;
            const totalPaid = Number(paidByAccount[s.feeAccountId] || 0);
            const balance = Math.max(0, totalDemand - totalPaid);
            let status = "UNPAID";
            if (totalDemand > 0 && totalPaid >= totalDemand) status = "PAID";
            else if (totalPaid > 0 && balance > 0) status = "PARTIAL";
            else if (totalDemand === 0 && totalPaid > 0) status = "PAID";
            else if (totalDemand === 0 && totalPaid === 0) status = "FEE NOT SET";
            return { totalDemand, totalPaid, balance, status };
        };
        const ledgerByAccount = {};
        studentRows.forEach((s) => { if (s.feeAccountId) ledgerByAccount[s.feeAccountId] = buildLedger(s); });

        const filteredStudents = classFilter
            ? studentRows.filter((s) => s.className === classFilter)
            : studentRows;

        // --- payments (non-reversed = actual receipts), filtered by period/class ---
        const paymentRows = await allQ(`
            SELECT
                p.id, p.studentId, p.feeAccountId, p.paymentDate, p.amount,
                p.paymentMode, p.remarks, p.status,
                s.studentName, s.rollNumber, s.className, s.fatherName
            FROM payments p
            INNER JOIN student_fee_accounts sfa ON sfa.id = p.feeAccountId
            INNER JOIN student_enrollments se ON se.id = sfa.enrollmentId
            INNER JOIN students s ON s.id = p.studentId
            WHERE se.academicYearId = ? AND (p.status IS NULL OR p.status != 'reversed')
            ORDER BY CAST(NULLIF(s.className,'') AS INTEGER) ASC, s.className ASC, p.paymentDate DESC, p.id DESC
        `, [year.id]);

        const receipts = paymentRows.filter(
            (p) => inPeriod(p.paymentDate) && (!classFilter || p.className === classFilter)
        );

        // attach line items for the PDFs
        for (const p of receipts) {
            p.lineItems = await allQ(`SELECT componentName, amount FROM payment_line_items WHERE paymentId = ?`, [p.id]);
        }

        // --- running balance per payment ---
        // Walk EVERY non-reversed payment of each account in chronological order
        // so a receipt shows the balance as it stood right after that payment
        // (earlier payments may fall outside the selected period, so we use the
        // full paymentRows set, not just the filtered receipts).
        const runningByPaymentId = {};
        const byAccount = {};
        paymentRows.forEach((p) => {
            (byAccount[p.feeAccountId] = byAccount[p.feeAccountId] || []).push(p);
        });
        Object.keys(byAccount).forEach((accId) => {
            const list = byAccount[accId].slice().sort((a, b) => {
                const da = a.paymentDate || "";
                const dbb = b.paymentDate || "";
                if (da !== dbb) return da < dbb ? -1 : 1;
                return a.id - b.id;
            });
            const demand = ledgerByAccount[accId]?.totalDemand || 0;
            let cum = 0;
            list.forEach((p) => {
                cum += Number(p.amount || 0);
                runningByPaymentId[p.id] = {
                    totalDemand: demand,
                    paidThrough: cum,
                    balanceAfter: Math.max(0, demand - cum)
                };
            });
        });

        // --- expenses (period-filtered) ---
        const expenseRows = (await allQ(
            `SELECT id, expenseName, category, amount, expenseDate, paymentMode, paidTo, description, status FROM expenses`
        )).filter((e) => e.status !== "reversed" && inPeriod(e.expenseDate));

        // =====================================================
        // Build the Excel workbook
        // =====================================================
        const exportDate = new Date().toISOString().split("T")[0];
        const money = (v) => Number(v || 0);
        const wb = XLSX.utils.book_new();

        const totalCollected = receipts.reduce((t, p) => t + Number(p.amount || 0), 0);
        const totalAssessed = filteredStudents.reduce((t, s) => t + (ledgerByAccount[s.feeAccountId]?.totalDemand || 0), 0);
        const totalOutstanding = filteredStudents.reduce((t, s) => t + (ledgerByAccount[s.feeAccountId]?.balance || 0), 0);
        const totalExpense = expenseRows.reduce((t, e) => t + Number(e.amount || 0), 0);

        // TAB 1: Overview
        const overview = [
            { "Metric": "Institution", "Value": schoolName },
            { "Metric": "Academic Session", "Value": year.name },
            { "Metric": "Report Scope", "Value": classFilter ? `Class ${classFilter}` : "All Classes" },
            { "Metric": "Period", "Value": period === "all" ? "Till Date" : period },
            { "Metric": "Generated On", "Value": exportDate },
            { "Metric": "----", "Value": "----" },
            { "Metric": "Total Students", "Value": filteredStudents.length },
            { "Metric": "Total Assessed Fee (Rs.)", "Value": money(totalAssessed) },
            { "Metric": "Total Collected (Rs.)", "Value": money(totalCollected) },
            { "Metric": "Total Outstanding (Rs.)", "Value": money(totalOutstanding) },
            { "Metric": "Total Expenses (Rs.)", "Value": money(totalExpense) },
            { "Metric": "Net Balance (Rs.)", "Value": money(totalCollected - totalExpense) },
            { "Metric": "Receipts Issued", "Value": receipts.length }
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(overview), "Overview");

        // TAB 2: Student Fee Register (grouped by class, all students)
        const classFolder = (c) => safeName(c || "Unassigned") || "Unassigned";
        const studentRegister = filteredStudents.map((s, i) => {
            const L = ledgerByAccount[s.feeAccountId] || { totalDemand: 0, totalPaid: 0, balance: 0, status: "FEE NOT SET" };
            return {
                "Sl No": i + 1,
                "Class": s.className || "-",
                "Roll No": s.rollNumber || "-",
                "Admission No": s.admissionNumber || "-",
                "SATS No": s.satsNumber || "-",
                "PEN": s.penNumber || "-",
                "Student Name": s.studentName || "-",
                "Father": s.fatherName || "-",
                "Mother": s.motherName || "-",
                "Gender": s.gender || "-",
                "Date of Birth": s.dob || "-",
                "Phone": s.contact1 || "-",
                "Alt Phone": s.contact2 || "-",
                "Category": s.studentCategory || "-",
                "Remarks": s.remark || "-",
                "Tuition Fee (Rs.)": money(s.tuitionFee),
                "Total Fee (Rs.)": money(L.totalDemand),
                "Paid (Rs.)": money(L.totalPaid),
                "Balance (Rs.)": money(L.balance),
                "Status": L.status
            };
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(
            studentRegister.length ? studentRegister : [{ "Sl No": "", "Class": "No students" }]
        ), "Student Fee Register");

        // TAB 3: Payment Receipts (with a hyperlink to each PDF in the zip)
        const receiptRows = receipts.map((p, i) => {
            const R = runningByPaymentId[p.id];
            return {
                "Sl No": i + 1,
                "Receipt No": `REC-${p.id}`,
                "Date": p.paymentDate ? new Date(p.paymentDate).toLocaleDateString("en-IN") : "-",
                "Class": p.className || "-",
                "Roll No": p.rollNumber || "-",
                "Student": p.studentName || "-",
                "Amount Paid (Rs.)": money(p.amount),
                "Mode": (p.paymentMode || "Cash"),
                "Fee Components": (p.lineItems || [])
                    .map((li) => `${li.componentName}=Rs.${Number(li.amount || 0)}`)
                    .join("; ") || "-",
                "Remarks": p.remarks || "-",
                "Balance After (Rs.)": money(R?.balanceAfter),
                "Receipt PDF": "Open receipt"
            };
        });
        const wsReceipts = XLSX.utils.json_to_sheet(
            receiptRows.length ? receiptRows : [{ "Sl No": "", "Receipt No": "No payments in scope" }]
        );
        // Turn the "Receipt PDF" cells into clickable relative hyperlinks.
        if (receiptRows.length) {
            const headerKeys = Object.keys(receiptRows[0]);
            const linkColIdx = headerKeys.indexOf("Receipt PDF"); // 0-based
            receipts.forEach((p, i) => {
                const rowNum = i + 1; // +1 for header row (0-based data starts at row 1)
                const cellRef = XLSX.utils.encode_cell({ c: linkColIdx, r: rowNum });
                const rel = `Receipts/${classFolder(p.className)}/${receiptFileName(p)}`;
                if (wsReceipts[cellRef]) {
                    wsReceipts[cellRef].l = { Target: rel, Tooltip: "Open the receipt PDF" };
                    wsReceipts[cellRef].s = { font: { color: { rgb: "0563C1" }, underline: true } };
                }
            });
        }
        XLSX.utils.book_append_sheet(wb, wsReceipts, "Payment Receipts");

        // TAB 4: Class Recovery Matrix
        const classMatrixMap = {};
        classes.forEach((c) => {
            const name = c.section ? `${c.className} ${c.section}` : c.className;
            classMatrixMap[c.className] = { className: name, students: 0, assessed: 0, collected: 0, balance: 0, receipts: 0 };
        });
        filteredStudents.forEach((s) => {
            const key = s.className;
            if (!classMatrixMap[key]) classMatrixMap[key] = { className: key || "Unassigned", students: 0, assessed: 0, collected: 0, balance: 0, receipts: 0 };
            const L = ledgerByAccount[s.feeAccountId] || { totalDemand: 0, totalPaid: 0, balance: 0 };
            classMatrixMap[key].students += 1;
            classMatrixMap[key].assessed += L.totalDemand;
            classMatrixMap[key].collected += L.totalPaid;
            classMatrixMap[key].balance += L.balance;
        });
        receipts.forEach((p) => {
            const key = p.className;
            if (classMatrixMap[key]) classMatrixMap[key].receipts += 1;
        });
        const classMatrix = Object.values(classMatrixMap)
            .filter((c) => !classFilter || c.className.startsWith(classFilter))
            .filter((c) => c.students > 0 || c.receipts > 0)
            .map((c, i) => ({
                "Sl No": i + 1,
                "Class": c.className,
                "Students": c.students,
                "Assessed Fee (Rs.)": money(c.assessed),
                "Collected (Rs.)": money(c.collected),
                "Balance (Rs.)": money(c.balance),
                "Recovery %": c.assessed > 0 ? `${((c.collected / c.assessed) * 100).toFixed(1)}%` : "0.0%",
                "Receipts": c.receipts
            }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(
            classMatrix.length ? classMatrix : [{ "Sl No": "", "Class": "No classes" }]
        ), "Class Matrix");

        // TAB 5: Expense Ledger
        const expenseLedger = expenseRows.map((e, i) => ({
            "Sl No": i + 1,
            "Voucher": `EXP-${e.id}`,
            "Date": e.expenseDate ? new Date(e.expenseDate).toLocaleDateString("en-IN") : "-",
            "Expense": e.expenseName || "-",
            "Category": e.category || "-",
            "Paid To": e.paidTo || "-",
            "Amount (Rs.)": money(e.amount),
            "Mode": (e.paymentMode || "Cash"),
            "Description": e.description || "-"
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(
            expenseLedger.length ? expenseLedger : [{ "Sl No": "", "Voucher": "No expenses in scope" }]
        ), "Expense Ledger");

        const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

        // =====================================================
        // Stream the ZIP: workbook + receipt PDFs
        // =====================================================
        const zipName = `THE_AGE_SCHOOL_Report_${classFilter ? safeName(classFilter) + "_" : ""}${exportDate}.zip`;
        res.setHeader("Content-Type", "application/zip");
        res.setHeader("Content-Disposition", `attachment; filename="${zipName}"`);

        const archive = archiver("zip", { zlib: { level: 9 } });
        archive.on("error", (err) => {
            console.error("Archive error:", err);
            if (!res.headersSent) res.status(500).json({ success: false, message: "Export failed." });
            else res.destroy();
        });
        archive.pipe(res);

        archive.append(xlsxBuffer, { name: "Financial_Report.xlsx" });

        // One receipt PDF per payment, foldered by class. Generated one at a
        // time and streamed straight into the zip (bounded memory). A single
        // bad record is logged and skipped so it can't corrupt the whole
        // download; the failures are listed in the bundle.
        const failed = [];
        for (const p of receipts) {
            try {
                const R = runningByPaymentId[p.id];
                const pdf = await generateReceiptBuffer({
                    schoolName,
                    academicYear: year.name,
                    payment: p,
                    account: R
                        ? { totalDemand: R.totalDemand, totalPaid: R.paidThrough, balance: R.balanceAfter }
                        : (ledgerByAccount[p.feeAccountId] || null)
                });
                archive.append(pdf, { name: `Receipts/${classFolder(p.className)}/${receiptFileName(p)}` });
            } catch (pdfErr) {
                console.error(`Receipt PDF failed for payment ${p.id}:`, pdfErr.message);
                failed.push(`REC-${p.id} (${p.studentName || "?"}, ${p.className || "?"})`);
            }
        }
        if (failed.length) {
            archive.append(
                "These receipts could not be generated and were skipped:\n" + failed.join("\n") + "\n",
                { name: "Receipts/_skipped.txt" }
            );
        }

        // A short readme so users know how the links work.
        archive.append(
            "This report bundle contains:\n" +
            "  - Financial_Report.xlsx  (Overview, Student Fee Register, Payment Receipts, Class Matrix, Expense Ledger)\n" +
            "  - Receipts/<Class>/<receipt>.pdf  (one PDF per payment)\n\n" +
            "In the 'Payment Receipts' sheet, the 'Receipt PDF' column links to each receipt.\n" +
            "Keep this folder extracted together so the links open correctly.\n",
            { name: "READ_ME.txt" }
        );

        await archive.finalize();

        logAudit({
            userId: req.user?.id || null,
            action: "REPORT_EXPORTED",
            entityType: "report",
            entityId: null,
            details: { period, className: classFilter || "all", receipts: receipts.length }
        }).catch(() => {});
    } catch (error) {
        console.error("Export bundle error:", error);
        if (!res.headersSent) res.status(500).json({ success: false, message: "Unable to build export." });
        else res.destroy();
    }
};

// =====================================================
// EDIT / DELETE DISABLED
// =====================================================
exports.updatePayment = (req, res) => { res.status(405).json({ success: false, message: "Use reversal instead." }); };
exports.deletePayment = (req, res) => { res.status(405).json({ success: false, message: "Use reversal instead." }); };