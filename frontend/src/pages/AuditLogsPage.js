/* Audit Logs — paginated, filterable audit trail with row details. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "../services/notify";
import api from "../services/api";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import OverlayDialog from "../components/OverlayDialog";

const fmtDate = (v) => {
    if (!v) return "-";
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString("en-IN", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
    });
};
const actionLabel = (a) => String(a || "").replace(/_/g, " ");

export default function AuditLogsPage() {
    const [filters, setFilters] = useState({ from: "", to: "", action: "", module: "", userId: "", q: "" });
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(20);
    const [sort, setSort] = useState("when");
    const [dir, setDir] = useState("desc");
    const [data, setData] = useState({ rows: [], total: 0, pages: 1, facets: { actions: [], modules: [], actors: [] } });
    const [loading, setLoading] = useState(true);
    const [selected, setSelected] = useState(null);

    const setFilter = (key, value) => {
        setFilters((f) => ({ ...f, [key]: value }));
        setPage(1);
    };

    const load = useCallback(async () => {
        try {
            setLoading(true);
            const params = { page, limit, sort, dir };
            Object.entries(filters).forEach(([k, v]) => { if (v) params[k] = v; });
            const res = await api.get("/audit/logs", { params });
            setData(res.data || {});
        } catch (error) {
            toast(error.response?.data?.message || "Unable to load audit logs.");
        } finally {
            setLoading(false);
        }
    }, [page, limit, sort, dir, filters]);

    useEffect(() => { load(); }, [load]);

    const toggleSort = (key) => {
        if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
        else { setSort(key); setDir("asc"); }
        setPage(1);
    };

    const sortMark = (key) => (sort === key ? (dir === "asc" ? " ▲" : " ▼") : "");
    const facets = data.facets || { actions: [], modules: [], actors: [] };
    const rows = data.rows || [];

    const detailText = selected ? (() => {
        try { return JSON.stringify(JSON.parse(selected.details || "{}"), null, 2); }
        catch (e) { return selected.details || "No details recorded."; }
    })() : "";

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header">
                        <div>
                            <h2>Audit Logs</h2>
                            <p>Full, filterable activity trail across the school ERP.</p>
                        </div>
                        <button type="button" className="cancel-btn" onClick={load} disabled={loading}>
                            {loading ? "Loading..." : "Refresh"}
                        </button>
                    </div>

                    <div className="settings-card" style={{ marginTop: 18 }}>
                        <div className="attendance-filters">
                            <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter("from", e.target.value)} /></label>
                            <label>To<input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter("to", e.target.value)} /></label>
                            <label>Action
                                <select value={filters.action} onChange={(e) => setFilter("action", e.target.value)}>
                                    <option value="">All actions</option>
                                    {facets.actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
                                </select>
                            </label>
                            <label>Module
                                <select value={filters.module} onChange={(e) => setFilter("module", e.target.value)}>
                                    <option value="">All modules</option>
                                    {facets.modules.map((m) => <option key={m} value={m}>{m}</option>)}
                                </select>
                            </label>
                            <label>Staff
                                <select value={filters.userId} onChange={(e) => setFilter("userId", e.target.value)}>
                                    <option value="">All staff</option>
                                    {facets.actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                                </select>
                            </label>
                            <input type="search" className="search-input" placeholder="Search details, action, staff..."
                                value={filters.q} onChange={(e) => setFilter("q", e.target.value)} />
                            <button type="button" className="clear-btn" onClick={() => { setFilters({ from: "", to: "", action: "", module: "", userId: "", q: "" }); setPage(1); }}>Clear</button>
                        </div>
                    </div>

                    <div className="dashboard-table" style={{ marginTop: 14 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                            <h3 style={{ margin: 0 }}>Activity</h3>
                            <span style={{ color: "#64748B", fontSize: 12 }}>{data.total || 0} result{Number(data.total) === 1 ? "" : "s"}</span>
                        </div>

                        {loading ? (
                            <p className="empty-note">Loading activity...</p>
                        ) : rows.length === 0 ? (
                            <p className="empty-note">No activity matches these filters.</p>
                        ) : (
                            <table className="stack-sm">
                                <thead>
                                    <tr>
                                        <th><button type="button" className="clear-btn" onClick={() => toggleSort("action")}>Action{sortMark("action")}</button></th>
                                        <th><button type="button" className="clear-btn" onClick={() => toggleSort("user")}>By{sortMark("user")}</button></th>
                                        <th><button type="button" className="clear-btn" onClick={() => toggleSort("module")}>Module{sortMark("module")}</button></th>
                                        <th><button type="button" className="clear-btn" onClick={() => toggleSort("when")}>When{sortMark("when")}</button></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((a) => (
                                        <tr key={a.id} onClick={() => setSelected(a)} style={{ cursor: "pointer" }}>
                                            <td data-label="Action"><span className="payment-badge mode-default">{actionLabel(a.action)}</span></td>
                                            <td data-label="By">{a.userName || "System"}</td>
                                            <td data-label="Module">{a.entityType || "-"}</td>
                                            <td data-label="When">{fmtDate(a.createdAt)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}

                        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
                            <button type="button" className="cancel-btn" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Previous</button>
                            <span style={{ fontSize: 13 }}>Page {page} of {data.pages || 1}</span>
                            <button type="button" className="cancel-btn" disabled={page >= (data.pages || 1) || loading} onClick={() => setPage((p) => p + 1)}>Next</button>
                            <label style={{ fontSize: 12, marginLeft: "auto" }}>Rows
                                <select value={limit} onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}>
                                    <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
                                </select>
                            </label>
                        </div>
                    </div>
                </div>
            </div>

            {selected && (
                <OverlayDialog onClose={() => setSelected(null)} ariaLabel="Activity details">
                    <div className="student-modal" style={{ maxWidth: 560, maxHeight: "88vh", overflowY: "auto" }}>
                        <div className="modal-header" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 10 }}>
                            <div>
                                <h2>Activity Details</h2>
                                <p>Log #{selected.id}</p>
                            </div>
                            <button type="button" className="close-btn" onClick={() => setSelected(null)}>✕</button>
                        </div>
                        <div style={{ padding: 20, fontSize: 14 }}>
                            <div style={{ marginBottom: 10 }}><span className="payment-badge mode-default">{actionLabel(selected.action)}</span></div>
                            <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: "6px 12px" }}>
                                <strong>By</strong><span>{selected.userName || "System"}{selected.userRole ? ` (${selected.userRole})` : ""}</span>
                                <strong>When</strong><span>{fmtDate(selected.createdAt)}</span>
                                <strong>Module</strong><span>{selected.entityType || "-"}</span>
                                <strong>Record ID</strong><span>{selected.entityId ?? "-"}</span>
                            </div>
                            <h4 style={{ margin: "18px 0 6px", fontSize: 14, color: "#475569" }}>Details</h4>
                            <pre style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: 12, fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0 }}>{detailText}</pre>
                        </div>
                    </div>
                </OverlayDialog>
            )}
        </div>
    );
}
