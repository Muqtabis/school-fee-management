/* Tests — class-wise tests with marks entry, results and detail tabs. */
import { useCallback, useEffect, useState } from "react";
import { toast, confirmDialog } from "../services/notify";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import OverlayDialog from "../components/OverlayDialog";

const TABS = ["Overview", "Subjects", "Schedule", "Marks", "Results", "Delivery"];
const money = (v) => Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const fmtDate = (v) => v ? new Date(v).toLocaleDateString("en-IN") : "-";
const emptyForm = () => ({ title: "", className: "", testDate: new Date().toISOString().slice(0, 10), maxMarks: "", minMarks: "" });

export default function TestsPage() {
    const { user } = useAuth();
    const canEdit = user?.role === "admin" || user?.role === "principal";

    const [tests, setTests] = useState([]);
    const [classes, setClasses] = useState([]);
    const [filter, setFilter] = useState("all");
    const [loading, setLoading] = useState(true);
    const [detail, setDetail] = useState(null);
    const [tab, setTab] = useState("Overview");
    const [subjects, setSubjects] = useState([]);
    const [selectedSubjects, setSelectedSubjects] = useState([]);
    const [marksData, setMarksData] = useState(null);
    const [grid, setGrid] = useState({});
    const [results, setResults] = useState(null);
    const [schedule, setSchedule] = useState(null);
    const [saving, setSaving] = useState(false);
    const [dialog, setDialog] = useState(null);
    const [form, setForm] = useState(emptyForm());

    const load = useCallback(async () => {
        try {
            setLoading(true);
            const [t, c] = await Promise.all([
                api.get("/tests"),
                api.get("/tests/classes").catch(() => ({ data: [] }))
            ]);
            setTests(Array.isArray(t.data) ? t.data : []);
            setClasses(Array.isArray(c.data) ? c.data : []);
        } catch (e) { toast(e.response?.data?.message || "Unable to load tests."); }
        finally { setLoading(false); }
    }, []);
    useEffect(() => { load(); }, [load]);

    const shown = filter === "all" ? tests : tests.filter((t) => t.className === filter);

    const openDetail = async (t) => {
        setDetail(t); setTab("Overview"); setGrid({}); setResults(null); setSchedule(null);
        try {
            const r = await api.get(`/tests/${t.id}`);
            setSubjects(r.data.subjects || []);
            setSelectedSubjects((r.data.subjects || []).filter((s) => s.selected).map((s) => s.subjectId ?? s.id));
        } catch (e) { toast(e.response?.data?.message || "Unable to load test."); }
    };
    const closeDetail = () => { setDetail(null); setTab("Overview"); setMarksData(null); };

    const loadTabData = useCallback(async () => {
        if (!detail) return;
        try {
            if (tab === "Marks") {
                const r = await api.get(`/tests/${detail.id}/marks`);
                setMarksData(r.data);
                const next = {};
                (r.data.marks || []).forEach((m) => {
                    next[`${m.studentId}-${m.subjectId}`] = { marksObtained: m.marksObtained, isAbsent: !!m.isAbsent };
                });
                setGrid(next);
            } else if (tab === "Results") {
                const r = await api.get(`/tests/${detail.id}/results`);
                setResults(r.data);
            } else if (tab === "Schedule") {
                const r = await api.get(`/tests/${detail.id}/schedule`);
                setSchedule(r.data);
            }
        } catch (e) { toast(e.response?.data?.message || "Unable to load test details."); }
    }, [detail, tab]);
    useEffect(() => { loadTabData(); }, [loadTabData]);

    const openNew = () => { setForm(emptyForm()); setDialog("new"); };
    const openEdit = (t) => {
        setForm({ title: t.title || "", className: t.className, testDate: t.testDate, maxMarks: t.maxMarks, minMarks: t.minMarks });
        setDialog(t);
    };
    const save = async (e) => {
        e.preventDefault();
        const payload = { ...form, maxMarks: Number(form.maxMarks), minMarks: Number(form.minMarks || 0) };
        if (!payload.className || !payload.testDate) return toast("Class and date are required.");
        if (!(payload.maxMarks > 0)) return toast("Enter a valid max marks.");
        if (payload.minMarks < 0 || payload.minMarks > payload.maxMarks) return toast("Min marks must be between 0 and max marks.");
        try {
            setSaving(true);
            if (dialog === "new") await api.post("/tests", payload);
            else await api.put(`/tests/${dialog.id}`, payload);
            toast(dialog === "new" ? "Test added." : "Test updated.");
            setDialog(null); await load();
        } catch (err) { toast(err.response?.data?.message || "Unable to save test."); }
        finally { setSaving(false); }
    };
    const remove = async (t) => {
        if (!(await confirmDialog({ message: `Remove test "${t.title || `${t.className} · ${fmtDate(t.testDate)}`}"?`, confirmLabel: "Remove", danger: true }))) return;
        try { await api.delete(`/tests/${t.id}`); toast("Test removed."); if (detail?.id === t.id) closeDetail(); await load(); }
        catch (e) { toast(e.response?.data?.message || "Unable to remove test."); }
    };
    const saveSubjects = async () => {
        if (!selectedSubjects.length) return toast("Select at least one subject.");
        try {
            setSaving(true);
            const r = await api.put(`/tests/${detail.id}/subjects`, { subjectIds: selectedSubjects });
            toast(r.data?.message || "Subjects saved.");
            const d = await api.get(`/tests/${detail.id}`);
            setSubjects(d.data.subjects || []);
            setResults(null); setMarksData(null); setGrid({});
        } catch (e) { toast(e.response?.data?.message || "Unable to save subjects."); }
        finally { setSaving(false); }
    };

    const saveMarks = async () => {
        try {
            setSaving(true);
            const marks = Object.entries(grid).map(([key, v]) => {
                const [studentId, subjectId] = key.split("-").map(Number);
                return { studentId, subjectId, marksObtained: v.marksObtained, isAbsent: v.isAbsent };
            });
            const r = await api.put(`/tests/${detail.id}/marks`, { marks });
            toast(r.data?.message || "Marks saved."); setTab("Results");
        } catch (e) { toast(e.response?.data?.message || "Unable to save marks."); }
        finally { setSaving(false); }
    };
    const exportResults = () => {
        if (!results?.results?.length) return toast("No results to export.");
        const lines = [["Roll", "Student", "Total", "Max", "%", "Result"].join(",")];
        results.results.forEach((r) => lines.push([r.rollNumber || "", r.studentName || "", r.total, r.maxTotal, r.percentage, r.status].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")));
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url;
        a.download = `TestResults_${String(detail.title || detail.className).replace(/\s+/g, "_")}.csv`;
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    };

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header">
                        <div><h2>Tests</h2><p>Class-wise tests with marks entry, results and schedule.</p></div>
                        {canEdit && <button type="button" className="primary-btn" onClick={openNew}>Add Test</button>}
                    </div>

                    {!detail ? (
                        <>
                            <div className="attendance-filters" style={{ marginTop: 16 }}>
                                <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                                    <option value="all">All Classes</option>
                                    {classes.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                                <button type="button" className="clear-btn" onClick={() => setFilter("all")}>Clear</button>
                            </div>
                            <div className="table-container" style={{ marginTop: 14 }}>
                                <table className="stack-sm">
                                    <thead><tr><th>Test</th><th>Class</th><th>Date</th><th>Max</th><th>Min</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {loading ? <tr><td colSpan="6">Loading...</td></tr> : shown.length === 0 ? (
                                            <tr><td colSpan="6">No tests found.</td></tr>
                                        ) : shown.map((t) => (
                                            <tr key={t.id}>
                                                <td data-label="Test">{t.title || `Test #${t.id}`}</td>
                                                <td data-label="Class">{t.className}</td>
                                                <td data-label="Date">{fmtDate(t.testDate)}</td>
                                                <td data-label="Max">{money(t.maxMarks)}</td>
                                                <td data-label="Min">{money(t.minMarks)}</td>
                                                <td data-label="Actions">
                                                    <button type="button" className="primary-btn" onClick={() => openDetail(t)}>Open</button>
                                                    {canEdit && <><button type="button" className="edit-btn" style={{ marginLeft: 8 }} onClick={() => openEdit(t)}>Edit</button>
                                                        <button type="button" className="delete-btn" style={{ marginLeft: 8 }} onClick={() => remove(t)}>Delete</button></>}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="settings-card" style={{ marginTop: 16 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                                    <div><h3 style={{ margin: 0 }}>{detail.title || `Test #${detail.id}`}</h3>
                                        <p style={{ color: "#64748B", fontSize: 13, marginTop: 4 }}>{detail.className} · {fmtDate(detail.testDate)} · Max {money(detail.maxMarks)} · Min {money(detail.minMarks)}</p>
                                    </div>
                                    <button type="button" className="cancel-btn" onClick={closeDetail}>Back to tests</button>
                                </div>
                            </div>

                            <div className="exam-tabbar" style={{ marginTop: 14 }}>
                                {TABS.map((t) => <button key={t} type="button" className={`exam-tab ${tab === t ? "exam-tab-active" : ""}`} onClick={() => setTab(t)}>{t}</button>)}
                            </div>

                            <div className="settings-card" style={{ marginTop: 8 }}>
                                {tab === "Overview" && (
                                    <div className="cards" style={{ margin: 0 }}>
                                        <div className="dashboard-card"><h3>Class</h3><h1 style={{ fontSize: 20 }}>{detail.className}</h1></div>
                                        <div className="dashboard-card"><h3>Date</h3><h1 style={{ fontSize: 18 }}>{fmtDate(detail.testDate)}</h1></div>
                                        <div className="dashboard-card"><h3>Max Marks</h3><h1>{money(detail.maxMarks)}</h1></div>
                                        <div className="dashboard-card"><h3>Min Marks</h3><h1>{money(detail.minMarks)}</h1></div>
                                    </div>
                                )}

                                {tab === "Subjects" && (
                                    <div>
                                        <p style={{ color: "#475569", fontSize: 13, marginTop: 0 }}>
                                            Select the subjects this test covers. Only selected subjects appear in marks entry and results.
                                        </p>
                                        <div className="table-container"><table className="stack-sm">
                                            <thead><tr><th>Select</th><th>Subject</th><th>Max Marks</th></tr></thead>
                                            <tbody>
                                                {subjects.length === 0 ? <tr><td colSpan="3">No subjects for this class.</td></tr> : subjects.map((s) => {
                                                    const sid = s.subjectId ?? s.id;
                                                    return <tr key={sid}>
                                                        <td data-label="Select"><input type="checkbox" checked={selectedSubjects.includes(sid)} disabled={!canEdit}
                                                            onChange={(e) => setSelectedSubjects((prev) => e.target.checked ? [...prev, sid] : prev.filter((x) => x !== sid))} /></td>
                                                        <td data-label="Subject">{s.subjectName}</td>
                                                        <td data-label="Max Marks">{money(s.maxMarks)}</td>
                                                    </tr>;
                                                })}
                                            </tbody>
                                        </table></div>
                                        {canEdit && <button type="button" className="primary-btn" style={{ marginTop: 14 }} disabled={saving} onClick={saveSubjects}>{saving ? "Saving..." : "Save Subjects"}</button>}
                                    </div>
                                )}

                                {tab === "Schedule" && (
                                    <div>
                                        <p style={{ color: "#475569", fontSize: 13 }}>Test date: <strong>{fmtDate(detail.testDate)}</strong>. Class timetable below.</p>
                                        <div className="table-container"><table className="stack-sm">
                                            <thead><tr><th>Day</th><th>Period</th><th>Time</th><th>Subject</th></tr></thead>
                                            <tbody>
                                                {(schedule?.slots || []).length === 0 ? <tr><td colSpan="4">No timetable slots for this class.</td></tr> : schedule.slots.map((s) => (
                                                    <tr key={`${s.dayOfWeek}-${s.periodNumber}`}>
                                                        <td data-label="Day">{s.dayOfWeek}</td><td data-label="Period">{s.periodNumber}</td>
                                                        <td data-label="Time">{s.startTime || "-"}{s.endTime ? ` – ${s.endTime}` : ""}</td>
                                                        <td data-label="Subject">{s.subjectName || "-"}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table></div>
                                    </div>
                                )}

                                {tab === "Marks" && (
                                    !marksData ? <p>Loading marks...</p> : marksData.students.length === 0 ? <p>No active students in this class.</p> : (
                                        <>
                                            <div className="table-container"><table className="stack-sm">
                                                <thead><tr><th>Roll</th><th>Student</th>{marksData.subjects.map((s) => <th key={s.subjectId}>{s.subjectName} /{money(detail.maxMarks)}</th>)}</tr></thead>
                                                <tbody>
                                                    {marksData.students.map((st) => (
                                                        <tr key={st.id}>
                                                            <td data-label="Roll">{st.rollNumber || "-"}</td><td data-label="Student">{st.studentName}</td>
                                                            {marksData.subjects.map((s) => {
                                                                const key = `${st.id}-${s.subjectId}`;
                                                                const cell = grid[key] || { marksObtained: "", isAbsent: false };
                                                                return <td key={s.subjectId} data-label={s.subjectName}>
                                                                    <input type="number" min="0" max={detail.maxMarks} value={cell.marksObtained} disabled={!canEdit || cell.isAbsent}
                                                                        onChange={(e) => setGrid({ ...grid, [key]: { ...cell, marksObtained: e.target.value } })} style={{ width: "100%", minWidth: 56, maxWidth: 120 }} />
                                                                    <label style={{ marginLeft: 6, fontSize: 12 }}><input type="checkbox" checked={cell.isAbsent} disabled={!canEdit}
                                                                        onChange={(e) => setGrid({ ...grid, [key]: { ...cell, isAbsent: e.target.checked } })} /> A</label>
                                                                </td>;
                                                            })}
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table></div>
                                            {canEdit && <button type="button" className="primary-btn" style={{ marginTop: 14 }} disabled={saving} onClick={saveMarks}>{saving ? "Saving..." : "Save Marks"}</button>}
                                        </>
                                    )
                                )}

                                {tab === "Results" && (
                                    <>
                                        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                                            <h3 style={{ margin: 0, fontSize: 15 }}>Results</h3>
                                            <button type="button" className="clear-btn" onClick={exportResults}>Export CSV</button>
                                        </div>
                                        <div className="table-container" style={{ marginTop: 12 }}><table className="stack-sm">
                                            <thead><tr><th>Roll</th><th>Student</th><th>Total</th><th>Max</th><th>%</th><th>Result</th></tr></thead>
                                            <tbody>
                                                {(results?.results || []).length === 0 ? <tr><td colSpan="6">No results yet. Enter marks first.</td></tr> : results.results.map((r) => (
                                                    <tr key={r.studentId}>
                                                        <td data-label="Roll">{r.rollNumber || "-"}</td><td data-label="Student">{r.studentName}</td>
                                                        <td data-label="Total">{money(r.total)}</td><td data-label="Max">{money(r.maxTotal)}</td>
                                                        <td data-label="%">{r.percentage}%</td>
                                                        <td data-label="Result"><span className={`att-badge ${r.status === "pass" ? "att-present" : "att-absent"}`}>{r.status === "pass" ? "Pass" : "Fail"}</span></td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table></div>
                                        <p style={{ color: "#64748B", fontSize: 12, marginTop: 10 }}>Pass requires every subject to reach the minimum of {money(detail.minMarks)}.</p>
                                    </>
                                )}

                                {tab === "Delivery" && (
                                    <div className="empty-state"><strong>No delivery records for tests</strong><span>Use the Notice Board to announce results. Delivery tracking is not used here.</span></div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            {dialog && (
                <OverlayDialog onClose={() => setDialog(null)} ariaLabel="Test editor">
                    <div className="student-modal" style={{ maxWidth: 540, maxHeight: "90vh", overflowY: "auto" }}>
                        <div className="modal-header" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 10 }}>
                            <div><h2>{dialog === "new" ? "Add Test" : "Edit Test"}</h2><p>Date, maximum and minimum marks for a class.</p></div>
                            <button type="button" className="close-btn" onClick={() => setDialog(null)}>✕</button>
                        </div>
                        <form className="student-form" onSubmit={save} style={{ padding: 20 }}>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                                <label style={{ fontSize: 13 }}>Test name (optional)<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Unit Test 1" /></label>
                                <label style={{ fontSize: 13 }}>Class *<select value={form.className} onChange={(e) => setForm({ ...form, className: e.target.value })} required>
                                    <option value="">Select class</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select></label>
                                <label style={{ fontSize: 13 }}>Date *<input type="date" value={form.testDate} onChange={(e) => setForm({ ...form, testDate: e.target.value })} required /></label>
                                <label style={{ fontSize: 13 }}>Max Marks *<input type="number" min="1" value={form.maxMarks} onChange={(e) => setForm({ ...form, maxMarks: e.target.value })} required /></label>
                                <label style={{ fontSize: 13 }}>Min Marks<input type="number" min="0" value={form.minMarks} onChange={(e) => setForm({ ...form, minMarks: e.target.value })} /></label>
                            </div>
                            <div className="modal-actions" style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 20 }}>
                                <button type="button" className="cancel-btn" onClick={() => setDialog(null)}>Cancel</button>
                                <button type="submit" className="primary-btn" disabled={saving}>{saving ? "Saving..." : "Save Test"}</button>
                            </div>
                        </form>
                    </div>
                </OverlayDialog>
            )}
        </div>
    );
}
