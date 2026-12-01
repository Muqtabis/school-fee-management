// Fee statement PDF generator (in-memory, no disk writes).
const PDFDocument = require("pdfkit");

const money = (v) => `Rs ${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function generateFeeStatementBuffer(data) {
    const s = data.student || {};
    const meta = data.meta || {};
    const doc = new PDFDocument({ size: "A4", margin: 44 });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    const W = doc.page.width - 88;

    doc.font("Helvetica-Bold").fontSize(18).fillColor("#17365D").text(meta.schoolName || "The Age School", { align: "center" });
    if (meta.schoolAddress) doc.font("Helvetica").fontSize(9).fillColor("#666").text(meta.schoolAddress, { align: "center" });
    doc.moveDown(0.3).font("Helvetica-Bold").fontSize(14).fillColor("#7A1235").text("FEE STATEMENT", { align: "center" });
    doc.moveTo(44, doc.y + 4).lineTo(44 + W, doc.y + 4).stroke("#7A1235");
    doc.moveDown(0.7);

    const two = (l1, v1, l2, v2) => {
        const y = doc.y;
        doc.font("Helvetica-Bold").fontSize(9).fillColor("#475569").text(`${l1}:`, 44, y, { continued: true });
        doc.font("Helvetica").fillColor("#0F172A").text(`  ${v1 || "-"}`, { width: 230 });
        const y2 = doc.y;
        doc.font("Helvetica-Bold").fillColor("#475569").text(`${l2}:`, 330, y2, { continued: true });
        doc.font("Helvetica").fillColor("#0F172A").text(`  ${v2 || "-"}`, { width: 220 });
        doc.moveDown(0.2);
    };
    two("Student", s.studentName, "Class", s.className);
    two("Admission No.", s.admissionNumber, "Roll No.", s.rollNumber);
    two("Academic Year", data.academicYear, "Generated", new Date().toLocaleDateString("en-IN"));

    doc.moveDown(0.6);
    const cards = [
        ["Total Demand", money(data.totalDemand)],
        ["Total Paid", money(data.totalPaid)],
        ["Balance Due", money(data.balance)]
    ];
    const cw = W / 3;
    let x = 44;
    cards.forEach(([label, value]) => {
        doc.roundedRect(x, doc.y, cw - 8, 44, 6).fillAndStroke("#F8FAFC", "#E2E8F0");
        doc.font("Helvetica").fontSize(8).fillColor("#64748B").text(label.toUpperCase(), x + 10, doc.y - 34);
        doc.font("Helvetica-Bold").fontSize(13).fillColor("#0F172A").text(value, x + 10, doc.y - 18);
        x += cw;
    });
    doc.moveDown(1.6);

    const table = (title, headers, rows) => {
        doc.font("Helvetica-Bold").fontSize(11).fillColor("#475569").text(title);
        doc.moveDown(0.3);
        let y = doc.y;
        const col = W / headers.length;
        headers.forEach((h, i) => {
            doc.rect(44 + i * col, y, col, 20).fillAndStroke("#E2E8F0", "#94A3B8");
            doc.font("Helvetica-Bold").fontSize(8).fillColor("#334155").text(h, 48 + i * col, y + 6, { width: col - 8, ellipsis: true });
        });
        y += 20;
        rows.forEach((r) => {
            if (y > doc.page.height - 70) { doc.addPage(); y = 44; }
            r.forEach((v, i) => doc.font("Helvetica").fontSize(8).fillColor("#0F172A").text(String(v ?? "-"), 48 + i * col, y + 6, { width: col - 8, ellipsis: true }));
            doc.moveTo(44, y + 18).lineTo(44 + W, y + 18).stroke("#E2E8F0");
            y += 18;
        });
        doc.y = y + 10;
    };

    table("Assessed Fee Structure", ["Component", "Amount"], (data.items || []).map((i) => [i.componentName, money(i.amount)]));
    table("Transaction History", ["Date", "Mode", "Status", "Amount"], (data.payments || []).map((p) => [
        p.paymentDate ? new Date(p.paymentDate).toLocaleDateString("en-IN") : "-",
        p.paymentMode || "-", p.status === "reversed" ? "Reversed" : "Completed", money(p.amount)
    ]));

    doc.moveDown(1).font("Helvetica").fontSize(8).fillColor("#777")
        .text(`${meta.schoolName || "The Age School"} · Fee Account Statement · Generated ${new Date().toLocaleString("en-IN")}`, { align: "center" });

    doc.end();
    return new Promise((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
    });
}

module.exports = { generateFeeStatementBuffer, money };
