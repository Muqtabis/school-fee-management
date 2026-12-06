/* Hall Tickets — allocate exam seats/rooms and print tickets. */
import { useCallback, useEffect, useState } from "react";
import { toast, confirmDialog } from "../services/notify";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import Pagination from "../components/Pagination";

const fmt = (v) => v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-";

export default function HallTicketsPage() {
    const { user } = useAuth();
    const canManage = user?.role === "admin" || user?.role === "principal" || user?.role === "manager";

    const [exams, setExams] = useState([]);
    const [examId, setExamId] = useState("");
    const [students, setStudents] = useState([]);
    const [capacity, setCapacity] = useState(30);

    const [data, setData] = useState({ rows: [], total: 0, pages: 1 });
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(20);
    const [search, setSearch] = useState("");
    const [room, setRoom] = useState("");
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);

    const loadExams = useCallback(() => {
        api.get("/hall-tickets/exams").then((r) => setExams(Array.isArray(r.data) ? r.data : [])).catch(() => setExams([]));
    }, []);

    const loadStudents = useCallback(() => {
        if (!examId) { setStudents([]); return; }
        api.get(`/hall-tickets/students/${examId}`)
            .then((r) => setStudents(Array.isArray(r.data?.students) ? r.data.students : []))
            .catch(() => setStudents([]));
    }, [examId]);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const params = { page, limit };
            if (examId) params.examId = examId;
            if (search.trim()) params.search = search.trim();
            if (room) params.room = room;
            const r = await api.get("/hall-tickets", { params });
            const d = r.data || {};
            setData({ rows: Array.isArray(d.rows) ? d.rows : [], total: d.total || 0, pages: d.pages || 1 });
        } catch (e) { toast(e.response?.data?.message || "Unable to load hall tickets."); }
        finally { setLoading(false); }
    }, [page, limit, examId, search, room]);

    useEffect(() => { loadExams(); }, [loadExams]);
    useEffect(() => { loadStudents(); }, [loadStudents]);
    useEffect(() => { load(); }, [load]);

    const allocate = async () => {
        if (!examId) return toast("Choose an exam first.");
        if (!await confirmDialog("Allocate seats and rooms for every active student of this exam's class? Existing allocations will be refreshed.")) return;
        setBusy(true);
        try {
            const r = await api.post("/hall-tickets/allocate", { examId: Number(examId), capacity: Number(capacity) });
            toast(`Allocated ${r.data?.allocated || 0} students across ${r.data?.rooms || 0} rooms.`);
            setPage(1);
            loadStudents(); load(); loadExams();
        } catch (e) { toast(e.response?.data?.message || "Unable to allocate hall tickets."); }
        finally { setBusy(false); }
    };

    const download = async (url, name) => {
        try {
            const r = await api.get(url, { responseType: "blob" });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([r.data], { type: "application/pdf" }));
            link.download = name;
            document.body.appendChild(link); link.click(); link.remove();
            URL.revokeObjectURL(link.href);
        } catch (e) { toast(e.response?.data?.message || "Unable to download PDF."); }
    };

    const remove = async (row) => {
        if (!await confirmDialog(`Remove the hall ticket for ${row.studentName}?`)) return;
        try {
            await api.delete(`/hall-tickets/${row.id}`);
            toast("Hall ticket removed.");
            loadStudents(); load(); loadExams();
        } catch (e) { toast(e.response?.data?.message || "Unable to remove hall ticket."); }
    };

    const rooms = [...new Set(data.rows.map((r) => r.roomNumber).filter(Boolean))].sort();
    const allocated = students.filter((s) => s.ticketId).length;

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header">
                        <div><h2>Hall Tickets</h2><p>Allocate exam seats and rooms, then print hall tickets in bulk.</p></div>
                        <button type="button" className="cancel-btn" onClick={() => { loadStudents(); load(); loadExams(); }} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                    </div>

                    <div className="settings-card" style={{ marginTop: 14 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
                            <label style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 220 }}>
                                <span style={{ fontSize: 12, color: "#64748B" }}>Examination</span>
                                <select value={examId} onChange={(e) => { setExamId(e.target.value); setPage(1); }}>
                                    <option value="">Choose an exam</option>
                                    {exams.map((x) => <option key={x.id} value={x.id}>{x.examName} · {x.className}</option>)}
                                </select>
                            </label>
                            <label style={{ display: "flex", flexDirection: "column", gap: 5, width: 120 }}>
                                <span style={{ fontSize: 12, color: "#64748B" }}>Seats / room</span>
                                <input type="number" min="1" max="200" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
                            </label>
                            {canManage && <button type="button" className="primary-btn" onClick={allocate} disabled={busy || !examId}>{busy ? "Allocating..." : "Allocate seats"}</button>}
                            {examId && <button type="button" className="clear-btn" onClick={() => download(`/hall-tickets/exam/${examId}/pdf`, "HallTickets.pdf")}>Download all PDF</button>}
                        </div>
                        {examId && (
                            <p style={{ fontSize: 12, color: "#64748B", marginTop: 10 }}>
                                {allocated} of {students.length} students allocated for this exam.
                            </p>
                        )}
                    </div>

                    <div className="settings-card" style={{ marginTop: 14 }}>
                        <h3 style={{ margin: "0 0 10px", fontSize: 16 }}>Allocated Hall Tickets</h3>
                        <div className="attendance-filters" style={{ marginBottom: 12 }}>
                            <input type="search" className="search-input" placeholder="Search name, roll or seat..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
                            <select value={room} onChange={(e) => { setRoom(e.target.value); setPage(1); }}>
                                <option value="">All rooms</option>
                                {rooms.map((r) => <option key={r} value={r}>{r}</option>)}
                            </select>
                        </div>
                        {loading ? <p style={{ color: "#666" }}>Loading...</p> : data.rows.length === 0 ? (
                            <div className="empty-state"><strong>No hall tickets</strong><span>Choose an exam and allocate seats to begin.</span></div>
                        ) : (
                            <div className="table-container">
                                <table className="stack-sm">
                                    <thead><tr><th>Student</th><th>Class</th><th>Roll</th><th>Exam</th><th>Room</th><th>Seat</th><th>Allocated</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {data.rows.map((r) => (
                                            <tr key={r.id}>
                                                <td data-label="Student"><strong>{r.studentName || "-"}</strong></td>
                                                <td data-label="Class">{r.className || "-"}</td>
                                                <td data-label="Roll">{r.rollNumber || "-"}</td>
                                                <td data-label="Exam">{r.examName || "-"}</td>
                                                <td data-label="Room">{r.roomNumber || "-"}</td>
                                                <td data-label="Seat">{r.seatNumber || "-"}</td>
                                                <td data-label="Allocated">{fmt(r.createdAt)}</td>
                                                <td data-label="Actions">
                                                    <div className="action-buttons">
                                                        <button type="button" className="clear-btn" onClick={() => download(`/hall-tickets/${r.id}/pdf`, `HallTicket_${r.rollNumber || "student"}.pdf`)}>PDF</button>
                                                        {canManage && <button type="button" className="delete-btn" onClick={() => remove(r)}>Remove</button>}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                <Pagination page={page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
