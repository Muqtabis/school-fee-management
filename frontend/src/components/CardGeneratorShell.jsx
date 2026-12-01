/* Shared shell for card-generator pages: persisted filters + search-only picker. */
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";

export default function CardGeneratorShell({ title, description, students, classes = [], classFilter = "all", onClassFilter, search, onSearch, selected, onSelect, children, footer }) {
    const location = useLocation();
    const storageKey = `card_filters_${location.pathname.replace(/[^a-z0-9]/gi, "_")}`;
    const readSaved = () => { try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch (e) { return {}; } };
    const saved = readSaved();
    const [cls, setCls] = useState(saved.classFilter ?? classFilter);
    const [q, setQ] = useState(saved.search ?? search);

    useEffect(() => {
        try { localStorage.setItem(storageKey, JSON.stringify({ classFilter: cls, search: q })); } catch (e) { /* storage unavailable */ }
    }, [storageKey, cls, q]);

    const setFilter = (v) => { setCls(v); if (onClassFilter) onClassFilter(v); };
    const setSearch = (v) => { setQ(v); if (onSearch) onSearch(v); };

    const query = String(q || "").trim().toLowerCase();
    const shown = students.filter((s) => {
        const matchesClass = cls === "all" || s.className === cls;
        return matchesClass && (!query || `${s.studentName} ${s.rollNumber} ${s.className} ${s.admissionNumber || ""}`.toLowerCase().includes(query));
    });

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header"><div><h2>{title}</h2><p>{description}</p></div></div>

                    <div className={`card-workspace ${selected ? "" : "card-workspace-single"}`} style={{ marginTop: 14 }}>
                    <div className="card-workspace-picker settings-card">
                        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                            <select value={cls} onChange={(e) => setFilter(e.target.value)} title="Filter by class">
                                <option value="all">All Classes</option>
                                {classes.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                            <div style={{ position: "relative" }}>
                                <input type="search" className="search-input" placeholder="Search name, roll or admission no..." value={q} onChange={(e) => setSearch(e.target.value)} style={{ width: "100%" }} />
                                {(q.trim() || cls !== "all") && (
                                    <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 30, marginTop: 4, background: "#fff", border: "1px solid #E2E8F0", borderRadius: 8, boxShadow: "0 12px 28px rgba(15,23,42,.14)", maxHeight: 260, overflowY: "auto" }}>
                                        {shown.length === 0 ? (
                                            <div style={{ padding: 12, fontSize: 13, color: "#64748B" }}>No matching students.</div>
                                        ) : shown.slice(0, 12).map((s) => (
                                            <button key={s.id} type="button" onClick={() => { onSelect(s); setSearch(""); }}
                                                style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 12px", border: 0, borderBottom: "1px solid #F1F5F9", background: selected?.id === s.id ? "#F0FDF4" : "#fff", cursor: "pointer" }}>
                                                <strong style={{ fontSize: 13, color: "#0F172A" }}>{s.studentName}</strong>
                                                <span style={{ display: "block", fontSize: 11, color: "#64748B", marginTop: 2 }}>{s.className} · Roll {s.rollNumber || "-"}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                <span style={{ fontSize: 12, color: "#64748B" }}>{q.trim() || cls !== "all" ? `${shown.length} match${shown.length === 1 ? "" : "es"}` : "Search or choose a class"}</span>
                                <button type="button" className="clear-btn" onClick={() => { setSearch(""); setFilter("all"); }}>Clear</button>
                            </div>
                        </div>
                        {selected && (
                            <div style={{ marginTop: 14, padding: 12, borderRadius: 8, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                                <span style={{ fontSize: 10, fontWeight: 700, color: "#64748B", textTransform: "uppercase" }}>Selected student</span>
                                <strong style={{ display: "block", fontSize: 14, marginTop: 3 }}>{selected.studentName}</strong>
                                <span style={{ fontSize: 12, color: "#64748B" }}>{selected.className} · Roll {selected.rollNumber || "-"}</span>
                                <button type="button" className="clear-btn" style={{ marginTop: 8 }} onClick={() => setSearch("")}>Change student</button>
                            </div>
                        )}
                    </div>

                    <div className="card-workspace-detail">
                        {selected ? children : (
                            <div className="settings-card" style={{ textAlign: "center", padding: "60px 20px" }}>
                                <strong style={{ color: "#334155", fontSize: 15 }}>Search and select a student to begin</strong>
                                <p style={{ color: "#64748B", fontSize: 13, marginTop: 6 }}>Their card options will appear here.</p>
                            </div>
                        )}
                    </div>
                    </div>
                    {footer && <div style={{ marginTop: 16 }}>{footer}</div>}
                </div>
            </div>
        </div>
    );
}
