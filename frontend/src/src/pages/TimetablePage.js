/* Timetable manager — clash detection, copy tools, unsaved guard,
   validation, mobile day-view, preview/print/export and named breaks. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast, confirmDialog } from "../services/notify";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import api from "../services/api";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_FULL = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday" };
const BREAKS = ["", "Recess", "Assembly", "PT / Games", "Lunch", "Library"];
const MAX_ROWS = 12;
const DEFAULT_ROW_COUNT = 8;
const classLabel = (c) => (c.section ? `${c.className} ${c.section}` : c.className);

const makeRow = (periodNumber) => ({
    periodNumber, startTime: "", endTime: "", breakLabel: "",
    cells: Object.fromEntries(DAYS.map((d) => [d, { subjectId: "", teacherId: "" }]))
});

const toEditableRows = (serverRows) => {
    if (!serverRows || serverRows.length === 0) {
        return Array.from({ length: DEFAULT_ROW_COUNT }, (_, i) => makeRow(i + 1));
    }
    return serverRows.map((r) => ({
        periodNumber: r.periodNumber, startTime: r.startTime || "", endTime: r.endTime || "",
        breakLabel: r.breakLabel || "",
        cells: Object.fromEntries(DAYS.map((d) => {
            const c = r.cells?.[d];
            return [d, { subjectId: c?.subjectId || "", teacherId: c?.teacherId || "" }];
        }))
    }));
};

export default function TimetablePage() {
    const [classes, setClasses] = useState([]);
    const [className, setClassName] = useState("");
    const [subjects, setSubjects] = useState([]);
    const [teachers, setTeachers] = useState([]);
    const [subjectTeachers, setSubjectTeachers] = useState([]);
    const [rows, setRows] = useState([]);
    const [allSlots, setAllSlots] = useState([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [viewMode, setViewMode] = useState(() => (typeof window !== "undefined" && window.innerWidth <= 768 ? "day" : "grid"));
    const [selectedDay, setSelectedDay] = useState("Mon");
    const [preview, setPreview] = useState(false);
    const [academicYear, setAcademicYear] = useState("");
    const [schoolDay, setSchoolDay] = useState("Mon");
    const [copyFrom, setCopyFrom] = useState("");
    const [copyDayFrom, setCopyDayFrom] = useState("Mon");
    const [copyDayTo, setCopyDayTo] = useState("Tue");

    useEffect(() => {
        (async () => {
            try {
                const r = await api.get("/timetable/classes");
                setClasses(r.data.classes || []);
            } catch (e) { toast(e.response?.data?.message || "Unable to load classes."); }
        })();
        api.get("/timetable/all").then((r) => setAllSlots(r.data.slots || [])).catch(() => setAllSlots([]));
        api.get("/fees/academic-years").then((r) => {
            const years = Array.isArray(r.data) ? r.data : (r.data?.academicYears || []);
            setAcademicYear(years.find((y) => y.status === "active")?.name || "");
        }).catch(() => setAcademicYear(""));
    }, []);

    useEffect(() => {
        if (!dirty) return;
        const handler = (e) => { e.preventDefault(); e.returnValue = ""; };
        window.addEventListener("beforeunload", handler);
        return () => window.removeEventListener("beforeunload", handler);
    }, [dirty]);

    const loadClass = useCallback(async (name, force = false) => {
        if (!force && dirty && name !== className) {
            const ok = await confirmDialog({ message: "You have unsaved timetable changes. Switch class and discard them?", confirmLabel: "Discard & switch", danger: true });
            if (!ok) return;
        }
        setClassName(name); setRows([]); setSubjects([]); setTeachers([]); setPreview(false);
        if (!name) return;
        setLoading(true);
        try {
            const [metaRes, gridRes] = await Promise.all([
                api.get(`/timetable/meta?className=${encodeURIComponent(name)}`),
                api.get(`/timetable/${encodeURIComponent(name)}`)
            ]);
            setSubjects(metaRes.data.subjects || []);
            setTeachers(metaRes.data.teachers || []);
            setSubjectTeachers(metaRes.data.subjectTeachers || []);
            setRows(toEditableRows(gridRes.data.rows));
            setDirty(false);
        } catch (e) {
            toast(e.response?.data?.message || "Unable to load this class timetable.");
        } finally { setLoading(false); }
    }, [dirty, className]);

    const onChange = () => setDirty(true);

    // Teachers standing-assigned to a subject; falls back to all teachers
    // when the subject has no assignment recorded.
    const teachersForSubject = (subjectId) => {
        const assigned = subjectTeachers
            .filter((m) => String(m.subjectId) === String(subjectId))
            .map((m) => String(m.teacherId));
        if (!assigned.length) return teachers;
        return teachers.filter((t) => assigned.includes(String(t.id)));
    };

    // Keep the currently saved teacher visible even if their assignment
    // changed since the timetable was last saved.
    const teacherOptions = (cell) => {
        const list = teachersForSubject(cell.subjectId);
        const extra = cell.teacherId && !list.some((t) => String(t.id) === String(cell.teacherId))
            ? teachers.filter((t) => String(t.id) === String(cell.teacherId))
            : [];
        return [...extra, ...list];
    };

    const updateCell = (rowIndex, day, field, value) => {
        setRows((prev) => prev.map((row, i) => i === rowIndex
            ? { ...row, cells: { ...row.cells, [day]: { ...row.cells[day], [field]: value } } }
            : row));
        onChange();
    };

    const updateRow = (rowIndex, field, value) => {
        setRows((prev) => prev.map((row, i) => (i === rowIndex ? { ...row, [field]: value } : row)));
        onChange();
    };

    const selectSubject = (rowIndex, day, subjectId) => {
        setRows((prev) => prev.map((row, i) => {
            if (i !== rowIndex) return row;
            const cell = { ...row.cells[day], subjectId };
            if (subjectId && !cell.teacherId) {
                const assigned = teachersForSubject(subjectId);
                if (assigned.length) cell.teacherId = String(assigned[0].id);
            }
            return { ...row, cells: { ...row.cells, [day]: cell } };
        }));
        onChange();
    };

    const addRow = () => {
        setRows((prev) => {
            if (prev.length >= MAX_ROWS) return prev;
            const next = Math.max(0, ...prev.map((r) => Number(r.periodNumber) || 0)) + 1;
            return [...prev, makeRow(next)];
        });
        onChange();
    };
    const removeLastRow = () => { setRows((p) => (p.length > 1 ? p.slice(0, -1) : p)); onChange(); };

    const copyClassTimetable = async () => {
        if (!copyFrom) return toast("Choose a class to copy from.");
        if (!(await confirmDialog({ message: `Replace this timetable with ${copyFrom}'s timetable?`, confirmLabel: "Copy", danger: true }))) return;
        try {
            const r = await api.get(`/timetable/${encodeURIComponent(copyFrom)}`);
            setRows(toEditableRows(r.data.rows));
            setDirty(true);
            toast("Timetable copied. Review and save.");
        } catch (e) { toast(e.response?.data?.message || "Unable to copy timetable."); }
    };

    const copyDay = () => {
        if (copyDayFrom === copyDayTo) return toast("Pick a different target day.");
        setRows((prev) => prev.map((row) => ({ ...row, cells: { ...row.cells, [copyDayTo]: { ...row.cells[copyDayFrom] } } })));
        onChange();
        toast(`${DAY_FULL[copyDayFrom]} copied to ${DAY_FULL[copyDayTo]}.`);
    };

    const clearAll = async () => {
        if (!(await confirmDialog({ message: "Clear every subject and teacher in this timetable?", confirmLabel: "Clear all", danger: true }))) return;
        setRows((prev) => prev.map((r) => ({ ...r, breakLabel: "", cells: Object.fromEntries(DAYS.map((d) => [d, { subjectId: "", teacherId: "" }])) })));
        onChange();
    };

    // Live clash detection across classes + within this grid.
    const clashes = useMemo(() => {
        const set = new Set();
        const result = new Set();
        allSlots.filter((s) => s.className !== className).forEach((s) => {
            set.add(`${s.dayOfWeek}|${s.periodNumber}|${s.teacherId}`);
        });
        rows.forEach((row) => {
            DAYS.forEach((d) => {
                const tid = row.cells[d].teacherId;
                if (!tid || row.breakLabel) return;
                if (set.has(`${d}|${row.periodNumber}|${tid}`)) result.add(`${row.periodNumber}|${d}`);
            });
        });
        rows.forEach((row, i) => {
            DAYS.forEach((d) => {
                const tid = row.cells[d].teacherId;
                if (!tid || row.breakLabel) return;
                if (rows.some((other, j) => j !== i && Number(other.periodNumber) === Number(row.periodNumber) && String(other.cells[d].teacherId) === String(tid))) {
                    result.add(`${row.periodNumber}|${d}`);
                }
            });
        });
        return result;
    }, [allSlots, className, rows]);

    const errors = useMemo(() => {
        const list = [];
        const nums = rows.map((r) => Number(r.periodNumber));
        if (new Set(nums).size !== nums.length) list.push("Period numbers must be unique.");
        rows.forEach((r) => {
            if (r.startTime && r.endTime && r.startTime >= r.endTime) list.push(`Period ${r.periodNumber}: end time must be after start time.`);
        });
        if (rows.length >= MAX_ROWS) list.push(`Maximum ${MAX_ROWS} periods reached.`);
        if (clashes.size) list.push(`${clashes.size} teacher clash(es) must be resolved.`);
        return list;
    }, [rows, clashes]);

    const saveTimetable = async () => {
        if (!className) return;
        if (!dirty) return toast("No changes to save.");
        if (errors.length) return toast(errors[0]);
        setSaving(true);
        try {
            const payloadRows = rows.map((row) => ({
                periodNumber: Number(row.periodNumber), startTime: row.startTime || "", endTime: row.endTime || "",
                breakLabel: row.breakLabel || "",
                cells: DAYS.map((d) => ({
                    day: d,
                    subjectId: row.breakLabel || row.cells[d].subjectId === "" ? null : Number(row.cells[d].subjectId),
                    teacherId: row.breakLabel || row.cells[d].teacherId === "" ? null : Number(row.cells[d].teacherId)
                }))
            }));
            await api.put(`/timetable/${encodeURIComponent(className)}`, { rows: payloadRows });
            toast("Timetable saved.");
            const r = await api.get("/timetable/all");
            setAllSlots(r.data.slots || []);
            await loadClass(className, true);
        } catch (e) { toast(e.response?.data?.message || "Unable to save the timetable."); }
        finally { setSaving(false); }
    };

    const subjectName = (id) => subjects.find((s) => String(s.id) === String(id))?.subjectName || "Free";
    const teacherName = (id) => teachers.find((t) => String(t.id) === String(id))?.name || "-";

    const exportCsv = () => {
        const head = ["Period", "Start", "End", "Break", ...DAYS.flatMap((d) => [`${d} subject`, `${d} teacher`])];
        const lines = [head.join(",")];
        rows.forEach((r) => lines.push([
            r.periodNumber, r.startTime, r.endTime, r.breakLabel,
            ...DAYS.flatMap((d) => [subjectName(r.cells[d].subjectId), teacherName(r.cells[d].teacherId)])
        ].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")));
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url;
        a.download = `Timetable_${String(className).replace(/\s+/g, "_")}.csv`;
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    };

    const printStyles = `@page{size:A4 landscape;margin:12mm}
      body{font-family:Arial,sans-serif;color:#0F172A;margin:0;padding:10px;overflow-x:auto}
      table{min-width:720px}
      .head{text-align:center;border-bottom:2px solid #7A1235;padding-bottom:8px;margin-bottom:10px}
      .head img{width:52px;height:auto;display:block;margin:0 auto 4px}
      .school{font-family:Georgia,serif;font-size:20px;font-weight:700;color:#17365D;margin:0}
      .sub{font-size:10px;color:#64748B;margin:2px 0}
      .title{font-family:Georgia,serif;font-size:15px;margin:8px 0 0}
      table{border-collapse:collapse;width:100%;font-size:10px;margin-bottom:8px}
      th,td{border:1px solid #94A3B8;padding:5px 6px;text-align:center;vertical-align:middle}
      th{background:#E2E8F0;font-size:9px;text-transform:uppercase;letter-spacing:.03em}
      .subj{font-style:italic;display:block}
      .tech{font-weight:700;display:block;margin-top:2px}
      .brk{background:#F1F5F9;font-weight:700;color:#7A1235}
      .group th{background:#7A1235;color:#fff;font-size:10px;letter-spacing:.05em}
      .note td{text-align:left;background:#F8FAFC}
      .foot{font-size:9px;color:#64748B;text-align:center;margin-top:10px;border-top:1px solid #CBD5E1;padding-top:6px}`;

    const printTimetable = () => {
        if (!className) return;
        const w = window.open("", "_blank");
        if (!w) return toast("Allow popups to print.");
        const body = rows.map((r) => `<tr>
            <td><strong>${r.periodNumber}</strong></td>
            <td>${r.startTime || "-"}${r.endTime ? ` – ${r.endTime}` : ""}</td>
            <td class="${r.breakLabel ? "brk" : ""}">${r.breakLabel || "-"}</td>
            ${DAYS.map((d) => `<td class="${r.breakLabel ? "brk" : ""}">${r.breakLabel ? r.breakLabel : `<span class="subj">${subjectName(r.cells[d].subjectId)}</span><span class="tech">${teacherName(r.cells[d].teacherId)}</span>`}</td>`).join("")}
        </tr>`).join("");
        w.document.write(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Class Timetable ${className}</title><style>${printStyles}</style></head><body>
            <div class="head"><img src="${window.location.origin}/logo.png" alt="logo"/><p class="school">THE AGE SCHOOL</p><p class="sub">Institute of Pre, Primary and Secondary Education · BASAVAKALYAN</p>
            <p class="title">CLASS TIME TABLE ${academicYear ? `FOR THE AY ${academicYear}` : ""} — ${className}</p></div>
            <table><thead><tr><th>Period</th><th>Time</th><th>Break</th>${DAYS.map((d) => `<th>${DAY_FULL[d]}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>
            <table><tbody><tr class="note"><td><strong>Life Skill Subject</strong></td><td>General Knowledge, Drawing, Moral Education &amp; Indoor Games</td></tr>
            <tr class="note"><td><strong>FLN Subject</strong></td><td>Foundational Literacy &amp; Numeracy</td></tr></tbody></table>
            <div class="foot">The Age School · Class timetable · Generated ${new Date().toLocaleDateString("en-IN")} — use your browser's Save as PDF to download.</div>
        </body></html>`);
        w.document.close(); w.focus(); setTimeout(() => w.print(), 400);
    };

    const printSchoolTimetable = () => {
        const w = window.open("", "_blank");
        if (!w) return toast("Allow popups to print.");
        const GROUP_ORDER = ["LKG - UKG", "I - III STD", "IV - VI STD", "VII - X STD", "OTHER CLASSES"];
        const groupOf = (name) => {
            const n = String(name || "").toLowerCase();
            if (n.includes("lkg") || n.includes("ukg")) return "LKG - UKG";
            const m = n.match(/\d+/);
            const g = m ? Number(m[0]) : null;
            if (g && g <= 3) return "I - III STD";
            if (g && g <= 6) return "IV - VI STD";
            if (g && g <= 10) return "VII - X STD";
            return "OTHER CLASSES";
        };
        const daySlots = allSlots.filter((s) => s.dayOfWeek === schoolDay);
        const byClass = new Map();
        daySlots.forEach((s) => {
            if (!byClass.has(s.className)) byClass.set(s.className, {});
            byClass.get(s.className)[s.periodNumber] = s;
        });
        const periods = [...new Set(daySlots.map((s) => Number(s.periodNumber)))].sort((a, b) => a - b);
        const names = [...byClass.keys()].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
        const groups = GROUP_ORDER.filter((g) => names.some((n) => groupOf(n) === g));

        const groupTables = groups.map((g) => {
            const cls = names.filter((n) => groupOf(n) === g);
            const body = cls.map((cn) => `<tr><td><strong>${cn}</strong></td>${periods.map((p) => {
                const s = byClass.get(cn)?.[p];
                if (!s) return `<td></td>`;
                if (s.breakLabel) return `<td class="brk">${s.breakLabel}</td>`;
                return `<td><span class="subj">${s.subjectName || "-"}</span><span class="tech">${s.teacherName || "-"}</span></td>`;
            }).join("")}</tr>`).join("");
            return `<table><tbody><tr class="group"><th colspan="${periods.length + 1}">${g}</th></tr>
                <tr><th>CLASSES</th>${periods.map((p) => `<th>Period ${p}</th>`).join("")}</tr>${body}</tbody></table>`;
        }).join("");

        w.document.write(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>School Timetable</title><style>${printStyles}</style></head><body>
            <div class="head"><img src="${window.location.origin}/logo.png" alt="logo"/><p class="school">THE AGE SCHOOL</p><p class="sub">Institute of Pre, Primary and Secondary Education · BASAVAKALYAN</p>
            <p class="title">SCHOOL TIME TABLE ${academicYear ? `FOR THE AY ${academicYear}` : ""}<br>CLASSES — ${DAY_FULL[schoolDay]} (weekly pattern)</p></div>
            ${groups.length ? groupTables : `<p style="text-align:center">No timetable slots recorded yet.</p>`}
            <table><tbody><tr class="note"><td><strong>Life Skill Subject</strong></td><td>General Knowledge, Drawing, Moral Education &amp; Indoor Games</td></tr>
            <tr class="note"><td><strong>FLN Subject</strong></td><td>Foundational Literacy &amp; Numeracy</td></tr>
            <tr class="note"><td><strong>AICU</strong></td><td>Additional academic support / enrichment</td></tr></tbody></table>
            <div class="foot">The Age School · Overall school timetable · Generated ${new Date().toLocaleDateString("en-IN")} — use your browser's Save as PDF to download.</div>
        </body></html>`);
        w.document.close(); w.focus(); setTimeout(() => w.print(), 400);
    };

    const cellStyle = { width: "100%", padding: "4px 6px", fontSize: 13, border: "1px solid #d1d5db", borderRadius: 6, background: "#fff" };

    const renderCell = (row, rowIndex, d) => {
        const cell = row.cells[d];
        const clash = !row.breakLabel && clashes.has(`${row.periodNumber}|${d}`);
        const style = { ...cellStyle, borderColor: clash ? "#DC2626" : "#d1d5db", background: clash ? "#FEF2F2" : "#fff" };
        if (preview || row.breakLabel) {
            return <div style={{ fontSize: 12, minHeight: 34 }}>
                <strong>{row.breakLabel || subjectName(cell.subjectId)}</strong>
                {!row.breakLabel && <div style={{ color: "#64748B" }}>{teacherName(cell.teacherId)}</div>}
            </div>;
        }
        return <>
            <select value={cell.subjectId} onChange={(e) => selectSubject(rowIndex, d, e.target.value)} style={{ ...style, marginBottom: 4 }}>
                <option value="">— Free —</option>
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.subjectName}</option>)}
            </select>
            <select value={cell.teacherId} onChange={(e) => updateCell(rowIndex, d, "teacherId", e.target.value)} style={style}>
                <option value="">— Teacher —</option>
                {teacherOptions(cell).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {clash && <div style={{ color: "#B91C1C", fontSize: 10, fontWeight: 700 }}>Clash</div>}
        </>;
    };

    const gridView = (
        <div className="table-container" style={{ overflowX: "auto" }}>
            <table className="stack-sm" style={{ minWidth: "980px" }}>
                <thead><tr><th style={{ width: 70 }}>Period</th><th style={{ width: 150 }}>Time</th><th style={{ width: 130 }}>Break</th>{DAYS.map((d) => <th key={d}>{DAY_FULL[d]}</th>)}</tr></thead>
                <tbody>
                    {rows.map((row, i) => (
                        <tr key={i}>
                            <td data-label="Period"><input type="number" min="1" max="15" value={row.periodNumber} disabled={preview} onChange={(e) => updateRow(i, "periodNumber", e.target.value)} style={{ ...cellStyle, fontWeight: 700 }} /></td>
                            <td data-label="Time"><div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                                <input type="time" value={row.startTime} disabled={preview} onChange={(e) => updateRow(i, "startTime", e.target.value)} style={cellStyle} />
                                <span>–</span>
                                <input type="time" value={row.endTime} disabled={preview} onChange={(e) => updateRow(i, "endTime", e.target.value)} style={cellStyle} />
                            </div></td>
                            <td data-label="Break"><select value={row.breakLabel} disabled={preview} onChange={(e) => updateRow(i, "breakLabel", e.target.value)} style={cellStyle}>
                                {BREAKS.map((b) => <option key={b} value={b}>{b || "— Class —"}</option>)}
                            </select></td>
                            {DAYS.map((d) => <td data-label={DAY_FULL[d]} key={d}>{renderCell(row, i, d)}</td>)}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );

    const dayView = (
        <div>
            <div className="exam-tabbar" style={{ marginBottom: 12 }}>
                {DAYS.map((d) => <button key={d} type="button" className={`exam-tab ${selectedDay === d ? "exam-tab-active" : ""}`} onClick={() => setSelectedDay(d)}>{DAY_FULL[d]}</button>)}
            </div>
            <div className="cards" style={{ margin: 0 }}>
                {rows.map((row, i) => {
                    const cell = row.cells[selectedDay];
                    const clash = !row.breakLabel && clashes.has(`${row.periodNumber}|${selectedDay}`);
                    return (
                        <div key={i} className="dashboard-card" style={{ display: "block", borderColor: clash ? "#DC2626" : undefined }}>
                            <h3 style={{ fontSize: 14 }}>Period {row.periodNumber} · {row.startTime || "-"}{row.endTime ? ` – ${row.endTime}` : ""}</h3>
                            {row.breakLabel ? <p style={{ color: "#92400E", fontWeight: 700 }}>{row.breakLabel}</p> : preview ? (
                                <p>{subjectName(cell.subjectId)} · {teacherName(cell.teacherId)}</p>
                            ) : (
                                <>
                                    <select value={cell.subjectId} onChange={(e) => selectSubject(i, selectedDay, e.target.value)} style={{ ...cellStyle, marginBottom: 6 }}>
                                        <option value="">— Free —</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.subjectName}</option>)}
                                    </select>
                                    <select value={cell.teacherId} onChange={(e) => updateCell(i, selectedDay, "teacherId", e.target.value)} style={{ ...cellStyle, borderColor: clash ? "#DC2626" : "#d1d5db" }}>
                                        <option value="">— Teacher —</option>{teacherOptions(cell).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                    </select>
                                    {clash && <p style={{ color: "#B91C1C", fontSize: 12, fontWeight: 700 }}>Teacher clash — resolve before saving.</p>}
                                </>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header">
                        <div><h2>Timetable</h2><p>Set the weekly periods, timings, subjects, and teachers for each class.</p></div>
                        {dirty && <span className="payment-badge mode-upi">Unsaved changes</span>}
                    </div>

                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 18 }}>
                        <select value={className} onChange={(e) => loadClass(e.target.value)} style={{ padding: "8px 12px", borderRadius: 6, border: "1px solid #d1d5db", fontWeight: 600, minWidth: 200 }}>
                            <option value="">Select a class…</option>
                            {classes.map((c) => <option key={c.className} value={c.className}>{classLabel(c)}</option>)}
                        </select>
                        {className && !loading && !preview && <>
                            <button type="button" className="clear-btn" onClick={addRow} disabled={rows.length >= MAX_ROWS}>Add period</button>
                            <button type="button" className="clear-btn" onClick={removeLastRow} disabled={rows.length <= 1}>Remove last</button>
                            <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} style={{ padding: 8, borderRadius: 6, border: "1px solid #d1d5db" }}>
                                <option value="">Copy from class…</option>
                                {classes.filter((c) => c.className !== className).map((c) => <option key={c.className} value={c.className}>{classLabel(c)}</option>)}
                            </select>
                            <button type="button" className="clear-btn" onClick={copyClassTimetable} disabled={!copyFrom}>Copy</button>
                            <select value={copyDayFrom} onChange={(e) => setCopyDayFrom(e.target.value)} style={{ padding: 8, borderRadius: 6, border: "1px solid #d1d5db" }}>
                                {DAYS.map((d) => <option key={d} value={d}>From {DAY_FULL[d]}</option>)}
                            </select>
                            <select value={copyDayTo} onChange={(e) => setCopyDayTo(e.target.value)} style={{ padding: 8, borderRadius: 6, border: "1px solid #d1d5db" }}>
                                {DAYS.map((d) => <option key={d} value={d}>To {DAY_FULL[d]}</option>)}
                            </select>
                            <button type="button" className="clear-btn" onClick={copyDay}>Copy day</button>
                            <button type="button" className="clear-btn" onClick={clearAll}>Clear all</button>
                        </>}
                        {className && !loading && <>
                            <button type="button" className="clear-btn" onClick={() => setViewMode((v) => (v === "grid" ? "day" : "grid"))}>{viewMode === "grid" ? "Day view" : "Grid view"}</button>
                            <button type="button" className="clear-btn" onClick={() => setPreview((p) => !p)}>{preview ? "Edit" : "Preview"}</button>
                            <button type="button" className="clear-btn" onClick={printTimetable}>Print Class</button>
                            <select value={schoolDay} onChange={(e) => setSchoolDay(e.target.value)} title="Day shown in the school-wide timetable">
                                {DAYS.map((d) => <option key={d} value={d}>{DAY_FULL[d]}</option>)}
                            </select>
                            <button type="button" className="clear-btn" onClick={printSchoolTimetable}>Print School</button>
                            <button type="button" className="clear-btn" onClick={exportCsv}>Export CSV</button>
                            <button type="button" className="primary-btn" onClick={saveTimetable} disabled={saving || !dirty || errors.some((e) => !e.startsWith("Maximum"))}>
                                {saving ? "Saving…" : "Save Timetable"}
                            </button>
                        </>}
                    </div>

                    {!className && <p style={{ color: "#6b7280" }}>Pick a class above to build its weekly timetable.</p>}
                    {className && loading && <p>Loading timetable...</p>}
                    {className && !loading && <>
                        {errors.length > 0 && <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", borderRadius: 8, padding: 12, marginBottom: 12, fontSize: 13 }}>
                            <strong>Review before saving:</strong><ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                        </div>}
                        {preview ? <div className="settings-card">{gridView}</div> : (viewMode === "day" ? dayView : gridView)}
                        <p style={{ color: "#64748B", fontSize: 12, marginTop: 12 }}>
                            Leave a cell as "— Free —" for unassigned periods, or choose a named break (Recess / Assembly / PT). Red cells show teacher clashes. Saving updates Audit Logs and notifies affected teachers.
                        </p>
                    </>}
                </div>
            </div>
        </div>
    );
}
