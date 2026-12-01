/* Report Cards — download published report cards for a student or class. */
import { useEffect, useState } from "react";
import { toast } from "../services/notify";
import api from "../services/api";
import CardGeneratorShell from "../components/CardGeneratorShell";
import OverlayDialog from "../components/OverlayDialog";

const CARD_TYPES = "report_card,class_report_cards";

export default function ReportCardsPage() {
    const [students, setStudents] = useState([]);
    const [classes, setClasses] = useState([]);
    const [classFilter, setClassFilter] = useState("all");
    const [search, setSearch] = useState("");
    const [selected, setSelected] = useState(null);
    const [results, setResults] = useState(null);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(null);
    const [recent, setRecent] = useState([]);
    const [stats, setStats] = useState(null);
    const [preview, setPreview] = useState(null);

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
        setSelected(s); setResults(null); setLoading(true);
        sessionStorage.setItem("card_selected_student", String(s.id));
        try {
            const r = await api.get(`/students/${s.id}/results`);
            setResults(Array.isArray(r.data?.history) ? r.data.history : []);
        } catch (e) { toast(e.response?.data?.message || "Unable to load results."); setResults([]); }
        finally { setLoading(false); }
    };

    const downloadFile = (res, fileName) => {
        const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
        const a = document.createElement("a"); a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    };
    const safe = (v) => String(v || "student").replace(/[^a-z0-9._-]+/gi, "_").slice(0, 60);

    const download = async (r) => {
        try {
            setBusy(r.examId);
            const res = await api.get(`/students/${selected.id}/report-card/${r.examId}`, { responseType: "blob" });
            downloadFile(res, `ReportCard_${safe(selected.rollNumber || selected.studentName)}_${safe(r.examName)}.pdf`);
        } catch (e) { toast(e.response?.data?.message || "Unable to download report card."); }
        finally { setBusy(null); loadRecent(); }
    };
    const previewCard = async (r) => {
        try {
            setBusy(r.examId);
            const res = await api.get(`/students/${selected.id}/report-card/${r.examId}`, { responseType: "blob" });
            setPreview({ url: URL.createObjectURL(new Blob([res.data], { type: "application/pdf" })), name: r.examName });
        } catch (e) { toast(e.response?.data?.message || "Unable to preview report card."); }
        finally { setBusy(null); }
    };
    const redownload = async (g) => {
        try {
            if (g.cardType === "class_report_cards" && g.examId) {
                const r = await api.get(`/exams/${g.examId}/report-cards`, { responseType: "blob" });
                downloadFile(r, g.fileName || "ClassReportCards.pdf");
            } else if (g.studentId && g.examId) {
                const r = await api.get(`/students/${g.studentId}/report-card/${g.examId}`, { responseType: "blob" });
                downloadFile(r, g.fileName || `ReportCard_${g.studentId}.pdf`);
            } else return toast("Record is missing the IDs needed to re-download.");
        } catch (e) { toast(e.response?.data?.message || "Unable to re-download."); }
    };
    const downloadClass = async (r) => {
        try {
            setBusy(`class-${r.examId}`);
            const res = await api.get(`/exams/${r.examId}/report-cards`, { responseType: "blob" });
            downloadFile(res, `ReportCards_${safe(selected.className)}_${safe(r.examName)}.pdf`);
        } catch (e) { toast(e.response?.data?.message || "Unable to download class report cards."); }
        finally { setBusy(null); loadRecent(); }
    };

    const historyPanel = (
        <div className="settings-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 17 }}>Recently Generated Report Cards</h3>
                <button type="button" className="clear-btn" onClick={() => { loadRecent(); loadStats(); }}>Refresh</button>
            </div>
            {stats && (
                <div className="overview-stats" style={{ marginTop: 12 }}>
                    <div className="stat-pill"><span>Last 30 days</span><strong>{stats.total || 0}</strong></div>
                    {(stats.byType || []).slice(0, 4).map((t) => (
                        <div className="stat-pill" key={t.cardType}><span>{String(t.cardType).replace(/_/g, " ")}</span><strong>{t.n}</strong></div>
                    ))}
                </div>
            )}
            <div className="table-container" style={{ marginTop: 12 }}>
                <table className="stack-sm">
                    <thead><tr><th>Type</th><th>Student ID</th><th>Class</th><th>Exam ID</th><th>Generated by</th><th>When</th><th>Action</th></tr></thead>
                    <tbody>
                        {recent.length === 0 ? <tr><td colSpan="7">No report cards generated yet.</td></tr> : recent.map((g) => (
                            <tr key={g.id}>
                                <td data-label="Type">{String(g.cardType || "").replace(/_/g, " ")}</td>
                                <td data-label="Student ID">{g.studentId || "-"}</td>
                                <td data-label="Class">{g.className || "-"}</td>
                                <td data-label="Exam ID">{g.examId || "-"}</td>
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
            title="Report Cards"
            description="Download published report cards for any student, or a whole class at once."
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
                    <div>
                        <h3 style={{ margin: 0, fontSize: 17 }}>{selected.studentName}</h3>
                        <p style={{ color: "#64748B", fontSize: 13, marginTop: 4 }}>
                            {selected.className} · Roll {selected.rollNumber || "-"} · Admission {selected.admissionNumber || "-"}
                        </p>
                    </div>
                    <button type="button" className="cancel-btn" onClick={() => { setSelected(null); setResults(null); }}>Close</button>
                </div>

                {loading ? <p style={{ color: "#666", marginTop: 14 }}>Loading results...</p> : (results || []).length === 0 ? (
                    <p style={{ color: "#666", marginTop: 14 }}>No published results for this student.</p>
                ) : (
                    <div className="table-container" style={{ marginTop: 14 }}>
                        <table className="stack-sm">
                            <thead><tr><th>Exam</th><th>Session</th><th>Marks</th><th>Result</th><th>Preview</th><th>Card</th><th>Class cards</th></tr></thead>
                            <tbody>
                                {results.map((r) => (
                                    <tr key={r.id}>
                                        <td data-label="Exam"><strong>{r.examName}</strong></td>
                                        <td data-label="Session">{r.academicYear || "-"}</td>
                                        <td data-label="Marks">{Number(r.percentage || 0).toFixed(1)}% · {r.totalObtained}/{r.totalMax}</td>
                                        <td data-label="Result"><span className={`att-badge ${r.overallStatus === "pass" ? "att-present" : "att-absent"}`}>{r.overallStatus || "-"}</span></td>
                                        <td data-label="Preview"><button type="button" className="clear-btn" disabled={busy === r.examId} onClick={() => previewCard(r)}>Preview</button></td>
                                        <td data-label="Card"><button type="button" className="primary-btn" disabled={busy === r.examId} onClick={() => download(r)}>{busy === r.examId ? "..." : "Download PDF"}</button></td>
                                        <td data-label="Class cards"><button type="button" className="clear-btn" disabled={busy === `class-${r.examId}`} onClick={() => downloadClass(r)}>{busy === `class-${r.examId}` ? "..." : "Class PDF"}</button></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            )}
        </CardGeneratorShell>

        {preview && (
            <OverlayDialog onClose={() => { URL.revokeObjectURL(preview.url); setPreview(null); }} ariaLabel="Report card preview">
                <div className="student-modal" style={{ maxWidth: "min(94vw, 900px)", height: "88vh", overflow: "hidden" }}>
                    <div className="modal-header" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 10 }}>
                        <div><h2>Report Card Preview</h2><p>{preview.name}</p></div>
                        <div style={{ display: "flex", gap: 8 }}>
                            <a className="primary-btn" href={preview.url} download={`ReportCard_${safe(preview.name)}.pdf`} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}>Download</a>
                            <button type="button" className="close-btn" onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}>✕</button>
                        </div>
                    </div>
                    <iframe src={preview.url} title="Report card preview" style={{ width: "100%", height: "calc(88vh - 80px)", border: 0 }} />
                </div>
            </OverlayDialog>
        )}
        </>
    );
}
