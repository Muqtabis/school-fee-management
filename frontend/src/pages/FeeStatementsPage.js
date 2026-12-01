/* Fee Statements — view/download a student's fee account statement. */
import { useEffect, useState } from "react";
import { toast } from "../services/notify";
import api from "../services/api";
import CardGeneratorShell from "../components/CardGeneratorShell";
import OverlayDialog from "../components/OverlayDialog";

const money = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const CARD_TYPES = "fee_statement";

export default function FeeStatementsPage() {
    const [students, setStudents] = useState([]);
    const [classes, setClasses] = useState([]);
    const [classFilter, setClassFilter] = useState("all");
    const [search, setSearch] = useState("");
    const [selected, setSelected] = useState(null);
    const [history, setHistory] = useState(null);
    const [loading, setLoading] = useState(false);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [recent, setRecent] = useState([]);
    const [stats, setStats] = useState(null);

    const loadRecent = () => api.get("/cards/generated", { params: { limit: 20, types: CARD_TYPES } })
        .then((r) => setRecent(Array.isArray(r.data?.cards) ? r.data.cards : []))
        .catch(() => setRecent([]));
    const loadStats = () => api.get("/cards/stats", { params: { types: CARD_TYPES } })
        .then((r) => setStats(r.data))
        .catch(() => setStats(null));

    useEffect(() => {
        api.get("/students", { params: { status: "active" } })
            .then((r) => setStudents(Array.isArray(r.data) ? r.data : []))
            .catch((e) => toast(e.response?.data?.message || "Unable to load students."));
        api.get("/classes").then((r) => setClasses([...new Set((Array.isArray(r.data) ? r.data : []).map((c) => c.className))].sort())).catch(() => setClasses([]));
        loadRecent(); loadStats();
    }, []);

    // Restore the last selected student when navigating between card pages.
    useEffect(() => {
        if (!students.length || selected) return;
        const id = Number(sessionStorage.getItem("card_selected_student"));
        const found = students.find((s) => s.id === id);
        if (found) choose(found);
    }, [students, selected]);

    const choose = async (s) => {
        setSelected(s); setHistory(null); setLoading(true);
        sessionStorage.setItem("card_selected_student", String(s.id));
        try {
            const r = await api.get(`/payments/history/student/${s.id}`);
            setHistory(r.data);
        } catch (e) { toast(e.response?.data?.message || "Unable to load fee account."); }
        finally { setLoading(false); }
    };

    const figures = (() => {
        if (!selected || !history) return null;
        const prevDues = Math.max(0, Number(selected.previousDues || 0) - Number(selected.previousDuesConcession || 0));
        const items = Array.isArray(history.items) && history.items.length
            ? history.items.reduce((sum, i) => {
                if (i.itemType === "carry_forward" || String(i.componentName || "").toLowerCase().includes("previous")) return sum;
                return sum + Number(i.amount || 0);
            }, 0)
            : Number(history.totalFee || 0);
        const concession = Number(selected.concessionAmount || 0);
        const net = Math.max(0, items - concession);
        const total = prevDues + net;
        const paid = Number(history.totalPaid || 0);
        return { prevDues, items, concession, net, total, paid, balance: Math.max(0, total - paid), payments: history.payments || [] };
    })();

    const statementHtml = () => {
        const f = figures;
        const rows = (history.items || []).map((i) => `<tr><td>${esc(i.componentName)}</td><td style="text-align:right">${money(i.amount)}</td></tr>`).join("");
        const payments = f.payments.map((p) => `<tr><td>${p.paymentDate ? new Date(p.paymentDate).toLocaleDateString("en-IN") : "-"}</td><td>${esc(p.paymentMode || "Cash")}</td><td>${p.status === "reversed" ? "Reversed" : "Completed"}</td><td style="text-align:right">${money(p.amount)}</td></tr>`).join("");
        return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fee Statement — ${esc(selected.studentName)}</title>
        <style>@page{size:A4;margin:16mm}body{font-family:Arial,sans-serif;color:#1F2937;margin:0;padding:28px;max-width:820px;margin:0 auto}
        .head{display:flex;align-items:center;gap:18px;border-bottom:2px solid #7A1235;padding-bottom:14px;margin-bottom:18px}
        .head img{width:72px}.school{font-size:23px;font-weight:700;color:#17365d;font-family:Georgia,serif}.sub{font-size:12px;color:#6B7280;margin-top:3px}
        h2{text-align:center;font-family:Georgia,serif;color:#7A1235;font-size:21px;margin:8px 0 18px}
        .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;font-size:13px;margin-bottom:20px}
        .cards{display:flex;gap:12px;margin-bottom:20px}.card{flex:1;border:1px solid #E2E8F0;border-radius:8px;padding:12px}
        .card span{display:block;font-size:11px;color:#6B7280;text-transform:uppercase;font-weight:700}.card strong{display:block;font-size:18px;margin-top:4px}
        table{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:20px}th,td{border:1px solid #E2E8F0;padding:8px 10px;text-align:left}
        th{background:#F1F5F9;font-size:11px;text-transform:uppercase;color:#475569}.total{font-weight:700;background:#F8FAFC}
        .toolbar{text-align:right;margin-bottom:12px}.toolbar button{padding:8px 14px;background:#0F172A;color:#fff;border:0;border-radius:6px;cursor:pointer;font-size:12px}
        @media print{.toolbar{display:none}body{padding:0}}</style></head><body>
        <div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>
        <div class="head"><img src="${window.location.origin}/logo.png" alt="logo"/><div><div class="school">THE AGE SCHOOL</div><div class="sub">Institute of Pre, Primary and Secondary Education · BASAVAKALYAN</div></div></div>
        <h2>Fee Statement</h2>
        <div class="meta"><div><b>Student:</b> ${esc(selected.studentName)}</div><div><b>Class:</b> ${esc(selected.className || "-")}</div>
        <div><b>Admission No:</b> ${esc(selected.admissionNumber || "-")}</div><div><b>Academic Year:</b> ${esc(history.academicYear?.name || "-")}</div>
        <div><b>Generated:</b> ${new Date().toLocaleDateString("en-IN")}</div><div><b>Account:</b> ${f.balance > 0 ? "Balance Due" : "Cleared"}</div></div>
        <div class="cards"><div class="card"><span>Total Demand</span><strong>${money(f.total)}</strong></div><div class="card"><span>Total Paid</span><strong>${money(f.paid)}</strong></div><div class="card"><span>Balance Due</span><strong>${money(f.balance)}</strong></div></div>
        <h3 style="font-size:14px;color:#475569">Assessed Fee Structure</h3>
        <table><thead><tr><th>Component</th><th style="text-align:right">Amount</th></tr></thead><tbody>
        ${f.prevDues > 0 ? `<tr><td>Previous Dues (carry forward)</td><td style="text-align:right">${money(f.prevDues)}</td></tr>` : ""}
        ${rows || '<tr><td colspan="2">No fee components recorded.</td></tr>'}
        ${f.concession > 0 ? `<tr><td>Fee Concession</td><td style="text-align:right">- ${money(f.concession)}</td></tr>` : ""}
        <tr class="total"><td>Net Demand</td><td style="text-align:right">${money(f.total)}</td></tr></tbody></table>
        <h3 style="font-size:14px;color:#475569">Transaction History</h3>
        <table><thead><tr><th>Date</th><th>Mode</th><th>Status</th><th style="text-align:right">Amount</th></tr></thead><tbody>
        ${payments || '<tr><td colspan="4">No payments recorded.</td></tr>'}
        <tr class="total"><td colspan="3">Total Paid</td><td style="text-align:right">${money(f.paid)}</td></tr></tbody></table>
        <div class="foot" style="margin-top:28px;border-top:1px solid #E2E8F0;padding-top:10px;font-size:11px;color:#6B7280;display:flex;justify-content:space-between"><span>The Age School · Fee Account Statement</span><span>Generated ${new Date().toLocaleString("en-IN")}</span></div>
        </body></html>`;
    };

    const downloadBlob = (res, fileName) => {
        const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
        const a = document.createElement("a"); a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    };
    const fetchPdf = async (studentId = selected.id) => {
        return api.get(`/cards/fee-statements/${studentId}`, { responseType: "blob" });
    };
    const view = async () => {
        try {
            setLoading(true);
            setPreviewUrl(URL.createObjectURL(new Blob([(await fetchPdf()).data], { type: "application/pdf" })));
        } catch (e) { toast(e.response?.data?.message || "Unable to preview statement."); }
        finally { setLoading(false); loadRecent(); loadStats(); }
    };
    const download = async () => {
        try {
            setLoading(true);
            downloadBlob(await fetchPdf(), `FeeStatement_${String(selected.studentName || "student").replace(/\s+/g, "_")}.pdf`);
        } catch (e) { toast(e.response?.data?.message || "Unable to download statement."); }
        finally { setLoading(false); loadRecent(); loadStats(); }
    };
    const redownload = async (g) => {
        try {
            if (!g.studentId) return toast("Record is missing the student ID needed to re-download.");
            downloadBlob(await fetchPdf(g.studentId), g.fileName || `FeeStatement_${g.studentId}.pdf`);
            loadRecent(); loadStats();
        } catch (e) { toast(e.response?.data?.message || "Unable to re-download statement."); }
    };

    const historyPanel = (
        <div className="settings-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 17 }}>Recently Generated Statements</h3>
                <button type="button" className="clear-btn" onClick={() => { loadRecent(); loadStats(); }}>Refresh</button>
            </div>
            {stats && (
                <div className="overview-stats" style={{ marginTop: 12 }}>
                    <div className="stat-pill"><span>Last 30 days</span><strong>{stats.total || 0}</strong></div>
                    {(stats.byClass || []).slice(0, 4).map((c) => (
                        <div className="stat-pill" key={c.className}><span>{c.className}</span><strong>{c.n}</strong></div>
                    ))}
                </div>
            )}
            <div className="table-container" style={{ marginTop: 12 }}>
                <table className="stack-sm">
                    <thead><tr><th>Student ID</th><th>Class</th><th>Generated by</th><th>When</th><th>Action</th></tr></thead>
                    <tbody>
                        {recent.length === 0 ? <tr><td colSpan="5">No statements generated yet.</td></tr> : recent.map((g) => (
                            <tr key={g.id}>
                                <td data-label="Student ID">{g.studentId || "-"}</td>
                                <td data-label="Class">{g.className || "-"}</td>
                                <td data-label="Generated by">{g.generatedByName || "-"}</td>
                                <td data-label="When">{g.createdAt ? new Date(g.createdAt).toLocaleString("en-IN") : "-"}</td>
                                <td data-label="Action"><button type="button" className="clear-btn" onClick={() => redownload(g)}>Re-download</button></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );

    return (
        <>
        <CardGeneratorShell
            title="Fee Statements"
            description="View and download a student's fee account statement."
            students={students}
            classes={classes}
            classFilter={classFilter}
            onClassFilter={setClassFilter}
            search={search}
            onSearch={setSearch}
            selected={selected}
            onSelect={choose}
            footer={historyPanel}
        >
            {selected && (
                <div className="settings-card" style={{ marginTop: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                        <div><h3 style={{ margin: 0, fontSize: 17 }}>{selected.studentName}</h3>
                            <p style={{ color: "#64748B", fontSize: 13, marginTop: 4 }}>{selected.className} · Roll {selected.rollNumber || "-"} · Admission {selected.admissionNumber || "-"}</p>
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button type="button" className="cancel-btn" onClick={() => { setSelected(null); setHistory(null); }}>Close</button>
                            <button type="button" className="clear-btn" disabled={!figures} onClick={view}>View Statement</button>
                            <button type="button" className="primary-btn" disabled={!figures} onClick={download}>Download</button>
                        </div>
                    </div>
                    {loading ? <p style={{ color: "#666", marginTop: 14 }}>Loading fee account...</p> : !figures ? (
                        <p style={{ color: "#666", marginTop: 14 }}>No fee account found for this student.</p>
                    ) : (
                        <div className="overview-stats" style={{ marginTop: 14 }}>
                            <div className="stat-pill"><span>Total Demand</span><strong>{money(figures.total)}</strong></div>
                            <div className="stat-pill"><span>Total Paid</span><strong>{money(figures.paid)}</strong></div>
                            <div className="stat-pill"><span>Balance Due</span><strong>{money(figures.balance)}</strong></div>
                        </div>
                    )}
                </div>
            )}
        </CardGeneratorShell>

        {previewUrl && (
            <OverlayDialog onClose={() => { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }} ariaLabel="Fee statement preview">
                <div className="student-modal" style={{ maxWidth: "min(94vw, 900px)", height: "88vh", overflow: "hidden" }}>
                    <div className="modal-header" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 10 }}>
                        <div><h2>Fee Statement Preview</h2><p>{selected?.studentName}</p></div>
                        <div style={{ display: "flex", gap: 8 }}>
                            <a className="primary-btn" href={previewUrl} download={`FeeStatement_${String(selected?.studentName || "student").replace(/\s+/g, "_")}.pdf`} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}>Download</a>
                            <button type="button" className="close-btn" onClick={() => { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }}>✕</button>
                        </div>
                    </div>
                    <iframe src={previewUrl} title="Fee statement preview" style={{ width: "100%", height: "calc(88vh - 80px)", border: 0 }} />
                </div>
            </OverlayDialog>
        )}
        </>
    );
}
