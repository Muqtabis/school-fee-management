// Hall ticket PDF generator (in-memory, no disk writes).
const PDFDocument = require("pdfkit");

const meta = (data) => ({
    schoolName: process.env.SCHOOL_NAME || "The Age School",
    schoolAddress: process.env.SCHOOL_ADDRESS || "Institute of Pre, Primary and Secondary Education · BASAVAKALYAN",
    ...(data.meta || {})
});

function drawTicket(doc, r, m) {
    const left = doc.page.margins.left;
    const W = doc.page.width - left - doc.page.margins.right;

    doc.roundedRect(left, doc.y, W, 26, 5).fillAndStroke("#F3F0E6", "#A9824B");
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#243447")
        .text(m.schoolName || "The Age School", left + 8, doc.y + 8, { width: W - 16, align: "center", ellipsis: true });
    doc.moveDown(1.4);

    doc.font("Helvetica-Bold").fontSize(14).fillColor("#7A1235")
        .text("EXAMINATION HALL TICKET", { align: "center" });
    doc.moveDown(0.6);

    const line = (label, value) => {
        const y = doc.y;
        doc.font("Helvetica-Bold").fontSize(9).fillColor("#475569").text(`${label}:`, left, y, { continued: true });
        doc.font("Helvetica").fontSize(10).fillColor("#0F172A").text(`  ${value || "-"}`, { width: W - 100 });
        doc.moveDown(0.28);
    };

    line("Student", r.studentName);
    line("Class", r.className);
    line("Roll No.", r.rollNumber);
    line("Admission No.", r.admissionNumber);
    line("Examination", r.examName);
    line("Academic Year", r.academicYear || "-");
    line("Room", r.roomNumber);
    line("Seat", r.seatNumber);

    doc.moveDown(0.4);
    doc.moveTo(left, doc.y + 2).lineTo(left + W, doc.y + 2).stroke("#E2E8F0");
    doc.moveDown(0.5);
    doc.font("Helvetica").fontSize(8).fillColor("#64748B")
        .text("Please bring this ticket to the examination hall and occupy the allotted seat.", { align: "center" });
    doc.moveDown(0.8);
}

// Collect a PDFKit document into a Buffer, resolving only after it finishes.
function collect(doc) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        doc.on("data", (c) => chunks.push(c));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
        doc.end();
    });
}

async function generateHallTicketBuffer(data) {
    const m = meta(data);
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    drawTicket(doc, data.ticket || {}, m);
    return collect(doc);
}

async function generateHallTicketsBuffer(data) {
    const m = meta(data);
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const list = data.tickets || [];
    if (!list.length) {
        doc.font("Helvetica").fontSize(12).fillColor("#64748B").text("No hall tickets to print.", { align: "center" });
    } else {
        list.forEach((t, i) => {
            if (i > 0) doc.addPage();
            drawTicket(doc, t, m);
        });
    }
    return collect(doc);
}

module.exports = { generateHallTicketBuffer, generateHallTicketsBuffer };
