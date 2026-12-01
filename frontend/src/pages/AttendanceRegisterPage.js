/* Attendance Register — printable monthly class sheet with status counts. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "../services/notify";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";

const STATUSES = ["present", "absent", "half_day", "leave", "holiday"];
const moneyPct = (v) => `${Number(v || 0).toFixed(1)}%`;
function monthStart() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; }
function today() { return new Date().toISOString().slice(0, 10); }

export default function AttendanceRegisterPage() {
    const { user } = useAuth();
    const [classes, setClasses] = useState([]);
    const [className, setClassName] = useState("");
    const [from, setFrom] = useState(monthStart());
    const [to, setTo] = useState(today());
    const [records, setRecords] = useState(null);
    const [loading, setLoading] = useState(false);
    const [year, setYear] = useState("");

    useEffect(() => {
        api.get("/classes").then((r) => setClasses(Array.isArray(r.data) ? [...new Set(r.data.map((c) => c.className))].sort() : [])).catch(() => {});
        api.get("/fees/academic-years").then((r) => {
            const ys = Array.isArray(r.data) ? r.data : (r.data?.academicYears || []);
            setYear(ys.find((y) => y.status === "active")?.name || "");
        }).catch(() => {});
    }, []);

    const load = useCallback(async () => {
        if (!className) return toast("Choose a class first.");
        try {
            setLoading(true);
            const r = await api.get("/student-attendance/report", { params: { className, from, to } });
            setRecords(Array.isArray(r.data.records) ? r.data.records : []);
        } catch (e) { toast(e.response?.data?.message || "Unable to load attendance register."); }
        finally { setLoading(false); }
    }, [className, from, to]);

    const summary = useMemo(() => {
        const map = new Map();
        (records || []).forEach((r) => {
            if (!r.studentId) return;
            if (!map.has(r.studentId)) map.set(r.studentId, {
                studentId: r.studentId, studentName: r.studentName, rollNumber: r.rollNumber,
                present: 0, absent: 0, half_day: 0, leave: 0, holiday: 0, total: 0
            });
            const s = map.get(r.studentId);
            if (STATUSES.includes(r.status)) s[r.status] += 1;
            s.total += 1;
        });
        const rows = [...map.values()].sort((a, b) => String(a.rollNumber || "").localeCompare(String(b.rollNumber || ""), undefined, { numeric: true }));
        rows.forEach((r) => {
            const working = r.present + r.absent + r.half_day + r.leave;
            r.pct = working ? ((r.present + r.half_day * 0.5) / working) * 100 : 0;
        });
        return rows;
    }, [records]);

    const totals = useMemo(() => {
        const t = { present: 0, absent: 0, half_day: 0, leave: 0, holiday: 0, total: 0 };
        summary.forEach((r) => STATUSES.forEach((s) => { t[s] += r[s]; }));
        t.marked = t.present + t.absent + t.half_day + t.leave;
        t.pct = t.marked ? ((t.present + t.half_day * 0.5) / t.marked) * 100 : 0;
        return t;
    }, [summary]);

    const print = () => {
        const w = window.open("", "_blank");
        if (!w) return toast("Allow popups to print.");
        const rows = summary.map((r) => `<tr><td>${r.rollNumber || "-"}</td><td>${r.studentName || "-"}</td><td>${r.present}</td><td>${r.absent}</td><td>${r.half_day}</td><td>${r.leave}</td><td>${r.holiday}</td><td>${r.total}</td><td>${moneyPct(r.pct)}</td></tr>`).join("");
        w.document.write(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Attendance Register ${className}</title><style>
          @page{size:A4 landscape;margin:12mm}body{font-family:Arial;margin:0;padding:10px;color:#0F172A;overflow-x:auto}
          .head{text-align:center;border-bottom:2px solid #7A1235;padding-bottom:8px;margin-bottom:10px}
          .head img{width:44px;display:block;margin:0 auto 4px}.school{font-family:Georgia;font-size:19px;color:#17365D;margin:0}
          .sub{font-size:10px;color:#64748B;margin:2px}.title{font-size:13px;font-weight:700;margin-top:6px}
          table{border-collapse:collapse;width:100%;font-size:10px}th,td{border:1px solid #94A3B8;padding:5px;text-align:center}
          th{background:#E2E8F0;text-transform:uppercase;font-size:9px}.total td{background:#F1F5F9;font-weight:700}
          .foot{font-size:9px;color:#64748B;text-align:center;margin-top:10px;border-top:1px solid #CBD5E1;padding-top:6px}
        </style></head><body>
          <div class="head"><img src="${window.location.origin}/logo.png" alt="logo"/><p class="school">THE AGE SCHOOL</p>
          <p class="sub">Institute of Pre, Primary and Secondary Education · BASAVAKALYAN</p>
          <p class="title">ATTENDANCE REGISTER — ${className} ${year ? `(AY ${year})` : ""}</p>
          <p class="sub">From ${from} to ${to}</p></div>
          <table><thead><tr><th>Roll</th><th>Student</th><th>Present</th><th>Absent</th><th>Half-day</th><th>Leave</th><th>Holidays</th><th>Days</th><th>Present %</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="9">No records</td></tr>'}
          <tr class="total"><td colspan="2">TOTAL</td><td>${totals.present}</td><td>${totals.absent}</td><td>${totals.half_day}</td><td>${totals.leave}</td><td>${totals.holiday}</td><td>${totals.marked}</td><td>${moneyPct(totals.pct)}</td></tr>
          </tbody></table>
          <div class="foot">Present % = (Present + 0.5 × Half-day) ÷ marked working days. Holidays excluded. Generated ${new Date().toLocaleDateString("en-IN")}.</div>
        </body></html>`);
        w.document.close(); w.focus(); setTimeout(() => w.print(), 400);
    };

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header"><div><h2>Attendance Register</h2><p>Printable monthly class attendance sheet with status counts and percentages.</p></div></div>
                    <div className="settings-card">
                        <div className="attendance-filters">
                            <select value={className} onChange={(e) => setClassName(e.target.value)}>
                                <option value="">Select class</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                            <label>From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
                            <label>To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
                            <button type="button" className="primary-btn" onClick={load} disabled={loading || !className}>{loading ? "Loading..." : "Load"}</button>
                            <button type="button" className="cancel-btn" onClick={print} disabled={!summary.length}>Print Register</button>
                        </div>
                    </div>

                    {records === null ? <p style={{ color: "#666", marginTop: 18 }}>Choose a class and date range, then press Load.</p> : summary.length === 0 ? (
                        <p style={{ color: "#666", marginTop: 18 }}>No attendance records in this range.</p>
                    ) : (
                        <>
                            <div className="overview-stats" style={{ marginTop: 16 }}>
                                <div className="stat-pill"><span>Students</span><strong>{summary.length}</strong></div>
                                <div className="stat-pill"><span>Present</span><strong>{totals.present}</strong></div>
                                <div className="stat-pill"><span>Absent</span><strong>{totals.absent}</strong></div>
                                <div className="stat-pill"><span>Half-day</span><strong>{totals.half_day}</strong></div>
                                <div className="stat-pill"><span>Holidays</span><strong>{totals.holiday}</strong></div>
                                <div className="stat-pill"><span>Class Average</span><strong>{moneyPct(totals.pct)}</strong></div>
                            </div>
                            <div className="table-container" style={{ marginTop: 14 }}>
                                <table className="stack-sm">
                                    <thead><tr><th>Roll</th><th>Student</th><th>Present</th><th>Absent</th><th>Half-day</th><th>Leave</th><th>Holidays</th><th>Days</th><th>%</th></tr></thead>
                                    <tbody>
                                        {summary.map((r) => <tr key={r.studentId}>
                                            <td data-label="Roll">{r.rollNumber || "-"}</td><td data-label="Student">{r.studentName}</td>
                                            <td data-label="Present"><span className="att-badge att-present">{r.present}</span></td>
                                            <td data-label="Absent"><span className="att-badge att-absent">{r.absent}</span></td>
                                            <td data-label="Half-day"><span className="att-badge att-half">{r.half_day}</span></td>
                                            <td data-label="Leave"><span className="att-badge att-leave">{r.leave}</span></td>
                                            <td data-label="Holidays"><span className="att-badge att-holiday">{r.holiday}</span></td>
                                            <td data-label="Days">{r.total}</td><td data-label="%">{moneyPct(r.pct)}</td>
                                        </tr>)}
                                        <tr><td colSpan="2"><strong>TOTAL</strong></td><td>{totals.present}</td><td>{totals.absent}</td><td>{totals.half_day}</td><td>{totals.leave}</td><td>{totals.holiday}</td><td>{totals.marked}</td><td><strong>{moneyPct(totals.pct)}</strong></td></tr>
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
