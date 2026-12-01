import { toast } from "../services/notify";
import { useEffect, useMemo, useState } from "react";

import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import api from "../services/api";


// =====================================================
// ATTENDANCE OVERVIEW  (admin class-wise summary)
//
// Class -> date range -> per-student present/absent/% .
// Read-only admin view over any class, unrestricted by
// class-teacher assignments (spec item 14). Reuses the
// existing admin report endpoint /student-attendance/report
// (admin bypasses the class-teacher ownership check) and
// aggregates the raw day rows on the client.
// =====================================================

function today() {
    return new Date().toISOString().slice(0, 10);
}
function monthStart() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

// Present counts as a full day, half-day as a half. Absent and
// leave do not count toward the attended fraction.
function attendedFraction(row) {
    return row.present + row.half_day * 0.5;
}
function pct(row) {
    if (!row.total) return "-";
    return `${Math.round((attendedFraction(row) / row.total) * 1000) / 10}%`;
}


function AttendanceOverviewPage() {

    const [classes, setClasses] = useState([]);
    const [className, setClassName] = useState("");
    const [from, setFrom] = useState(monthStart());
    const [to, setTo] = useState(today());

    const [records, setRecords] = useState(null); // raw day rows, or null before first load
    const [loading, setLoading] = useState(false);
    const [staffSummary, setStaffSummary] = useState([]);
    const [staffLoading, setStaffLoading] = useState(false);
    const [staffFilter, setStaffFilter] = useState("");


    // =====================================================
    // LOAD CLASS LIST
    // =====================================================

    useEffect(() => {
        (async () => {
            try {
                const res = await api.get("/classes");
                const names = [...new Set((res.data || []).map((c) => c.className))].sort();
                setClasses(names);
            } catch (error) {
                toast(error.response?.data?.message || "Unable to load classes.");
            }
        })();
    }, []);


    // =====================================================
    // LOAD THE REPORT
    // =====================================================

    const loadStaff = async () => {
        try {
            setStaffLoading(true);
            const res = await api.get("/attendance/summary", { params: { from, to } });
            setStaffSummary(res.data.summary || []);
        } catch (error) {
            toast(error.response?.data?.message || "Unable to load staff attendance.");
        } finally {
            setStaffLoading(false);
        }
    };

    // Staff overview is independent of the class picker — load it on mount.
    useEffect(() => { loadStaff(); }, []);

    const load = async () => {
        if (!className) { toast("Choose a class first."); return; }
        setLoading(true);
        setRecords(null);
        try {
            const [res, staff] = await Promise.all([
                api.get("/student-attendance/report", { params: { className, from, to } }),
                api.get("/attendance/summary", { params: { from, to } })
            ]);
            setRecords(res.data.records || []);
            setStaffSummary(staff.data.summary || []);
        } catch (error) {
            toast(error.response?.data?.message || "Unable to load attendance.");
        } finally {
            setLoading(false);
        }
    };


    // =====================================================
    // AGGREGATE RAW DAY ROWS -> PER-STUDENT SUMMARY
    // =====================================================

    const summary = useMemo(() => {
        if (!records) return [];
        const byStudent = new Map();
        for (const r of records) {
            let s = byStudent.get(r.studentId);
            if (!s) {
                s = {
                    studentId: r.studentId,
                    studentName: r.studentName,
                    rollNumber: r.rollNumber,
                    present: 0, absent: 0, half_day: 0, leave: 0, total: 0
                };
                byStudent.set(r.studentId, s);
            }
            if (s[r.status] !== undefined) s[r.status] += 1;
            s.total += 1;
        }
        return [...byStudent.values()].sort(
            (a, b) => String(a.rollNumber || "").localeCompare(String(b.rollNumber || ""), undefined, { numeric: true })
        );
    }, [records]);

    // Class-level average of the per-student attendance percentages.
    const classAverage = useMemo(() => {
        const withDays = summary.filter((s) => s.total > 0);
        if (!withDays.length) return "-";
        const avg = withDays.reduce((acc, s) => acc + attendedFraction(s) / s.total, 0) / withDays.length;
        return `${Math.round(avg * 1000) / 10}%`;
    }, [summary]);


    const visibleStaff = useMemo(
        () => staffFilter ? staffSummary.filter((s) => String(s.teacherId) === String(staffFilter)) : staffSummary,
        [staffSummary, staffFilter]
    );

    const staffTotals = useMemo(() => {
        const t = { present: 0, absent: 0, half_day: 0, leave: 0, holiday: 0, markedDays: 0 };
        for (const s of visibleStaff) {
            t.present += Number(s.present) || 0;
            t.absent += Number(s.absent) || 0;
            t.half_day += Number(s.half_day) || 0;
            t.leave += Number(s.leave) || 0;
            t.holiday += Number(s.holiday) || 0;
            t.markedDays += Number(s.markedDays) || 0;
        }
        t.average = t.markedDays
            ? `${Math.round(((t.present + t.half_day * 0.5) / t.markedDays) * 1000) / 10}%`
            : "-";
        return t;
    }, [visibleStaff]);

    const clearClassFilters = () => {
        setClassName(""); setFrom(monthStart()); setTo(today()); setRecords(null);
    };
    const clearStaffFilters = () => {
        setStaffFilter(""); setFrom(monthStart()); setTo(today()); setStaffSummary([]);
    };

    // =====================================================
    // UI
    // =====================================================

    return (
        <div className="dashboard">
            <Sidebar />

            <div className="main-content">
                <Navbar />

                <div className="page-content">
                    <div className="page-header">
                        <div>
                            <h2>Attendance Overview</h2>
                            <p>Summarise any class's attendance over a date range. Admin-only, read-only.</p>
                        </div>
                    </div>

                    {/* FILTERS */}
                    <div className="settings-card">
                        <div className="overview-filters">
                            <select value={className} onChange={(e) => setClassName(e.target.value)}>
                                <option value="">Select class</option>
                                {classes.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>

                            <label>From</label>
                            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
                            <label>To</label>
                            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />

                            <button type="button" className="primary-btn" onClick={load} disabled={loading}>
                                {loading ? "Loading..." : "Load"}
                            </button>
                            <button type="button" className="clear-btn" onClick={clearClassFilters}>Clear</button>
                        </div>
                    </div>

                    {/* CLASS SUMMARY */}
                    {records === null ? (
                        <p style={{ marginTop: "20px", color: "#666" }}>
                            Choose a class and date range, then press Load.
                        </p>
                    ) : summary.length === 0 ? (
                        <p style={{ marginTop: "20px", color: "#666" }}>
                            No attendance records in this range.
                        </p>
                    ) : (
                        <>
                            <div className="overview-stats">
                                <div className="stat-pill"><span>Students</span><strong>{summary.length}</strong></div>
                                <div className="stat-pill"><span>Class Average</span><strong>{classAverage}</strong></div>
                                <div className="stat-pill"><span>From</span><strong>{from}</strong></div>
                                <div className="stat-pill"><span>To</span><strong>{to}</strong></div>
                            </div>

                            <div className="table-container" style={{ marginTop: "16px" }}>
                                <table className="stack-sm">
                                    <thead>
                                        <tr>
                                            <th>Roll</th>
                                            <th>Student</th>
                                            <th>Present</th>
                                            <th>Absent</th>
                                            <th>Half-day</th>
                                            <th>Leave</th>
                                            <th>Days</th>
                                            <th>%</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {summary.map((s) => (
                                            <tr key={s.studentId}>
                                                <td data-label="Roll">{s.rollNumber || "-"}</td>
                                                <td data-label="Student">{s.studentName}</td>
                                                <td data-label="Present">{s.present}</td>
                                                <td data-label="Absent">{s.absent}</td>
                                                <td data-label="Half-day">{s.half_day}</td>
                                                <td data-label="Leave">{s.leave}</td>
                                                <td data-label="Days">{s.total}</td>
                                                <td data-label="%">{pct(s)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}


                    {/* STAFF FILTERS — same card style as the class filter */}
                    <div className="settings-card" style={{ marginTop: 18 }}>
                        <div className="overview-filters">
                            <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)}>
                                <option value="">All staff</option>
                                {staffSummary.map((s) => (
                                    <option key={s.teacherId} value={s.teacherId}>{s.name}</option>
                                ))}
                            </select>
                            <label>From</label>
                            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
                            <label>To</label>
                            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
                            <button type="button" className="primary-btn" onClick={loadStaff} disabled={staffLoading}>
                                {staffLoading ? "Loading..." : "Load"}
                            </button>
                            <button type="button" className="clear-btn" onClick={clearStaffFilters}>Clear</button>
                        </div>
                    </div>

                    {/* STAFF ATTENDANCE OVERVIEW */}
                    <div className="settings-card" style={{ marginTop: 14 }}>
                        <h3 style={{ margin: 0, fontSize: 17 }}>Staff Attendance Overview</h3>
                        <p style={{ color: "#666", fontSize: 13, marginTop: 6 }}>
                            {staffFilter ? staffSummary.find((s) => String(s.teacherId) === String(staffFilter))?.name : "All staff"} across {from} → {to}. Holidays excluded from the present percentage.
                        </p>
                        <div className="overview-stats" style={{ marginTop: 12 }}>
                            <div className="stat-pill"><span>Staff</span><strong>{visibleStaff.length}</strong></div>
                            <div className="stat-pill"><span>Average</span><strong>{staffTotals.average}</strong></div>
                            <div className="stat-pill"><span>Present</span><strong>{staffTotals.present}</strong></div>
                            <div className="stat-pill"><span>Absent</span><strong>{staffTotals.absent}</strong></div>
                            <div className="stat-pill"><span>Half-day</span><strong>{staffTotals.half_day}</strong></div>
                            <div className="stat-pill"><span>Holidays</span><strong>{staffTotals.holiday}</strong></div>
                        </div>
                        <div className="table-container" style={{ marginTop: 14 }}>
                            <table className="attendance-summary-table stack-sm">
                                <thead><tr><th>Staff</th><th>Email</th><th>Present</th><th>Absent</th><th>Half-day</th><th>Leave</th><th>Holidays</th><th>Days Marked</th><th>Present %</th></tr></thead>
                                <tbody>
                                    {staffLoading ? (
                                        <tr><td colSpan="9" style={{ textAlign: "center" }}>Loading...</td></tr>
                                    ) : visibleStaff.length === 0 ? (
                                        <tr><td colSpan="9" style={{ textAlign: "center" }}>No staff records in this range.</td></tr>
                                    ) : visibleStaff.map((s) => {
                                        const present = Number(s.present) || 0;
                                        const half = Number(s.half_day) || 0;
                                        const marked = Number(s.markedDays) || 0;
                                        const p = marked ? Math.round(((present + half * 0.5) / marked) * 1000) / 10 : null;
                                        return (
                                            <tr key={s.teacherId}>
                                                <td data-label="Staff">{s.name}</td>
                                                <td data-label="Email">{s.email}</td>
                                                <td data-label="Present"><span className="att-badge att-present">{present}</span></td>
                                                <td data-label="Absent"><span className="att-badge att-absent">{Number(s.absent) || 0}</span></td>
                                                <td data-label="Half-day"><span className="att-badge att-half">{half}</span></td>
                                                <td data-label="Leave"><span className="att-badge att-leave">{Number(s.leave) || 0}</span></td>
                                                <td data-label="Holidays"><span className="att-badge att-holiday">{Number(s.holiday) || 0}</span></td>
                                                <td data-label="Days Marked">{marked}</td>
                                                <td data-label="Present %">{p === null ? <span style={{ color: "#888" }}>—</span> : `${p}%`}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>


                </div>
            </div>
        </div>
    );
}


export default AttendanceOverviewPage;
