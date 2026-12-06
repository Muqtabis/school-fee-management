/* Notice Board — advanced staff announcements. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast, confirmDialog } from "../services/notify";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import OverlayDialog from "../components/OverlayDialog";

const AUDIENCES = [
    ["all", "Everyone"], ["admin", "Admin"], ["principal", "Principal"], ["manager", "Manager"],
    ["accountant", "Accountant"], ["teacher", "Teachers"], ["supporting_teacher", "Supporting Teachers"]
];
const CATEGORIES = [
    ["general", "General"], ["academic", "Academic"], ["event", "Event"],
    ["fee", "Fee"], ["holiday", "Holiday"], ["half_day", "Half-day"], ["transport", "Transport"]
];
const TEMPLATES = [
    { name: "Event", title: "Event announcement", body: "**Event:** Name of event\n**Date:** DD-MM-YYYY\n**Venue:** Place\n\nAll concerned staff are informed." },
    { name: "Holiday", title: "School holiday", body: "The school will remain closed on **DD-MM-YYYY** on account of the occasion. Classes will resume as scheduled." },
    { name: "Half-day", title: "Half-day notice", body: "School will function as a **half-day** on **DD-MM-YYYY**. Classes will end at **12:30 PM**. Staff are requested to plan accordingly." },
    { name: "Fee", title: "Fee reminder", body: "Kindly complete the pending fee collections by **DD-MM-YYYY** and update the ledger." },
    { name: "Academic", title: "Academic update", body: "**Notice:** Details of the academic update.\n\nPlease check the relevant page for details." }
];
const labelFor = (list, v) => (list.find((x) => x[0] === v) || [null, v])[1] || v;
const fmtDate = (v) => v ? new Date(v).toLocaleDateString("en-IN") : "-";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const richText = (text) => {
    let s = esc(text);
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*(.+?)\*/g, "<em>$1</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s.replace(/\n/g, "<br>");
};
const emptyForm = () => ({
    title: "", body: "", audience: "all", category: "general",
    publishDate: new Date().toISOString().slice(0, 10), expiryDate: "", eventDate: "", pinned: false,
    requireAck: false, targetUsers: [], targetClasses: [], attachmentName: "", attachmentData: ""
});

export default function NoticeBoardPage() {
    const { user } = useAuth();
    // Notices are read-only for everyone except the admin.
    const canManage = user?.role === "admin";
    const [tab, setTab] = useState("board");
    const [notices, setNotices] = useState([]);
    const [manageNotices, setManageNotices] = useState([]);
    const [recipients, setRecipients] = useState({ users: [], classes: [] });
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [form, setForm] = useState(emptyForm());
    const [editing, setEditing] = useState(null);
    const [saving, setSaving] = useState(false);
    const [reads, setReads] = useState(null);

    const load = useCallback(async () => {
        try {
            setLoading(true);
            const [board, manage] = await Promise.all([
                api.get("/notices"),
                canManage ? api.get("/notices", { params: { all: "true" } }) : Promise.resolve({ data: [] })
            ]);
            setNotices(Array.isArray(board.data) ? board.data : []);
            setManageNotices(Array.isArray(manage.data) ? manage.data : []);
        } catch (e) { toast(e.response?.data?.message || "Unable to load notices."); }
        finally { setLoading(false); }
    }, [canManage]);
    useEffect(() => { load(); }, [load]);

    useEffect(() => {
        if (!canManage) return;
        api.get("/notices/recipients").then((r) => setRecipients(r.data || { users: [], classes: [] })).catch(() => {});
    }, [canManage]);

    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = notices.filter((n) =>
            (categoryFilter === "all" || n.category === categoryFilter) &&
            (!q || `${n.title} ${n.body} ${n.createdByName || ""}`.toLowerCase().includes(q))
        );
        return { list: filtered, count: filtered.length };
    }, [notices, search, categoryFilter]);

    const shownCount = shown.count;
    const shownList = shown.list;

    const openNew = () => { setEditing(null); setForm(emptyForm()); setTab("manage"); };
    const openEdit = (n) => {
        setEditing(n);
        setForm({
            title: n.title || "", body: n.body || "", audience: n.audience || "all", category: n.category || "general",
            publishDate: n.publishDate || "", expiryDate: n.expiryDate || "", eventDate: n.eventDate || n.publishDate || "", pinned: !!n.pinned,
            requireAck: !!n.requireAck, targetUsers: (() => { try { return JSON.parse(n.targetUsers || "[]"); } catch (e) { return []; } })(),
            targetClasses: (() => { try { return JSON.parse(n.targetClasses || "[]"); } catch (e) { return []; } })(),
            attachmentName: n.attachmentName || "", attachmentData: n.attachmentData || ""
        });
        setTab("manage");
    };

    const onFile = (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        if (f.size > 2_000_000) return toast("Attachment must be under 2 MB.");
        const reader = new FileReader();
        reader.onload = () => setForm((v) => ({ ...v, attachmentName: f.name, attachmentData: String(reader.result) }));
        reader.readAsDataURL(f);
    };

    const save = async (e) => {
        e.preventDefault();
        if (!form.title.trim() || !form.body.trim()) return toast("Title and message are required.");
        try {
            setSaving(true);
            const payload = { ...form, targetUsers: form.targetUsers.map(Number), targetClasses: form.targetClasses.map(String) };
            if (editing) await api.put(`/notices/${editing.id}`, payload);
            else await api.post("/notices", payload);
            toast(editing ? "Notice updated." : (form.publishDate > new Date().toISOString().slice(0, 10) ? "Notice scheduled." : "Notice published."));
            setEditing(null); setForm(emptyForm()); setTab("board");
            await load();
        } catch (err) { toast(err.response?.data?.message || "Unable to save notice."); }
        finally { setSaving(false); }
    };

    const remove = async (n) => {
        if (!(await confirmDialog({ message: `Remove notice "${n.title}"?`, confirmLabel: "Remove", danger: true }))) return;
        try { await api.delete(`/notices/${n.id}`); toast("Notice removed."); await load(); }
        catch (e) { toast(e.response?.data?.message || "Unable to remove notice."); }
    };
    const markRead = async (n) => {
        try { await api.post(`/notices/${n.id}/read`, {}); toast("Marked as read."); await load(); }
        catch (e) { toast(e.response?.data?.message || "Unable to mark notice as read."); }
    };
    const acknowledge = async (n) => {
        try { const r = await api.post(`/notices/${n.id}/ack`, {}); toast(r.data?.message || "Acknowledged."); await load(); }
        catch (e) { toast(e.response?.data?.message || "Unable to acknowledge notice."); }
    };
    const openReads = async (n) => {
        try { const r = await api.get(`/notices/${n.id}/reads`); setReads(r.data); }
        catch (e) { toast(e.response?.data?.message || "Unable to load read receipts."); }
    };
    const remindUnread = () => {
        if (!reads?.unread?.length) return;
        const emails = reads.unread.map((u) => u.email).filter(Boolean).join(",");
        window.location.href = `mailto:${emails}?subject=${encodeURIComponent(`Please read: ${reads.noticeTitle || "Notice"}`)}&body=${encodeURIComponent("Please read the notice on the school ERP Notice Board.")}`;
    };

    const statusBadge = (n) => {
        const s = n.status || "live";
        const cls = s === "scheduled" ? "mode-upi" : s === "expired" ? "mode-card" : "mode-default";
        return <span className={`payment-badge ${cls}`}>{s}</span>;
    };

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header">
                        <div><h2>Notice Board</h2><p>School announcements for staff — filtered by your role and targeting.</p></div>
                        <button type="button" className="cancel-btn" onClick={load} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                    </div>

                    <div className="exam-tabbar" style={{ marginTop: 16 }}>
                        <button type="button" className={`exam-tab ${tab === "board" ? "exam-tab-active" : ""}`} onClick={() => setTab("board")}>Notice Board <span className="exam-badge">{shownCount}</span></button>
                        {canManage && <button type="button" className={`exam-tab ${tab === "manage" ? "exam-tab-active" : ""}`} onClick={() => { setTab("manage"); if (!editing) setForm(emptyForm()); }}>Manage Notices</button>}
                    </div>

                    {tab === "board" && (
                        <>
                            <div className="attendance-filters" style={{ marginTop: 16 }}>
                                <input type="search" className="search-input" placeholder="Search notices..." value={search} onChange={(e) => setSearch(e.target.value)} />
                                <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                                    <option value="all">All categories</option>
                                    {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                                </select>
                                <button type="button" className="clear-btn" onClick={() => { setSearch(""); setCategoryFilter("all"); }}>Clear</button>
                            </div>

                            {loading ? <p style={{ color: "#666", marginTop: 16 }}>Loading notices...</p> : shownCount === 0 ? (
                                <div className="settings-card" style={{ marginTop: 16 }}><div className="empty-state"><strong>No notices</strong><span>Nothing posted for your role in this range.</span></div></div>
                            ) : (
                                <div className="cards" style={{ marginTop: 16 }}>
                                    {shownList.map((n) => (
                                        <div key={n.id} className="settings-card" style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "stretch" }}>
                                            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                                                <strong style={{ flex: 1, fontSize: 15 }}>{n.pinned ? "Pinned: " : ""}{n.title}</strong>
                                                <span className="payment-badge mode-default">{labelFor(CATEGORIES, n.category || "general")}</span>
                                                <span className="payment-badge mode-default">{labelFor(AUDIENCES, n.audience)}</span>
                                            </div>
                                            <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.6, flex: 1, marginBottom: 12 }} dangerouslySetInnerHTML={{ __html: richText(n.body) }} />
                                            {n.attachmentName && (
                                                <a href={n.attachmentData} download={n.attachmentName} style={{ fontSize: 12, marginBottom: 8 }}>Attachment: {n.attachmentName}</a>
                                            )}
                                            <small style={{ color: "#64748B", marginBottom: 10 }}>
                                                {fmtDate(n.publishDate || n.createdAt)}{n.eventDate && ["holiday", "half_day"].includes(n.category) ? ` · applies ${fmtDate(n.eventDate)}` : ""}{n.expiryDate ? ` · till ${fmtDate(n.expiryDate)}` : ""} · by {n.createdByName || "Staff"} · {Number(n.readCount || 0)} read
                                                {Number(n.ackCount || 0) > 0 ? ` · ${Number(n.ackCount)} acknowledged` : ""}
                                            </small>
                                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                                {n.requireAck && !n.hasAcked ? (
                                                    <button type="button" className="save-btn" onClick={() => acknowledge(n)}>Acknowledge</button>
                                                ) : (
                                                    <button type="button" className="clear-btn" onClick={() => markRead(n)}>Mark as read</button>
                                                )}
                                                {canManage && <button type="button" className="clear-btn" onClick={() => openReads(n)}>Read receipts</button>}
                                                {canManage && <button type="button" className="edit-btn" onClick={() => openEdit(n)}>Edit</button>}
                                                {canManage && <button type="button" className="delete-btn" onClick={() => remove(n)}>Delete</button>}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </>
                    )}

                    {tab === "manage" && canManage && (
                        <div className="settings-card" style={{ marginTop: 16 }}>
                            <h3 style={{ margin: 0, fontSize: 17 }}>{editing ? "Edit Notice" : "Post a Notice"}</h3>
                            <p style={{ color: "#666", fontSize: 13, marginTop: 6 }}>Pick a category tab, then fill in the details below.</p>

                            <div className="exam-tabbar" style={{ marginTop: 14, marginBottom: 4 }}>
                                {CATEGORIES.map(([v, l]) => (
                                    <button key={v} type="button" className={`exam-tab ${form.category === v ? "exam-tab-active" : ""}`}
                                        onClick={() => setForm((f) => ({ ...f, category: v }))}>{l}</button>
                                ))}
                            </div>
                            {["holiday", "half_day"].includes(form.category) && (
                                <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, background: "#F0FDF4", border: "1px solid #BBF7D0", color: "#15803D", fontSize: 13 }}>
                                    This {form.category === "holiday" ? "Holiday" : "Half-day"} notice will automatically mark attendance for the selected applicable date.
                                </div>
                            )}
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "10px 0 4px" }}>
                                <span style={{ fontSize: 11, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>Quick templates</span>
                                {TEMPLATES.map((t) => <button key={t.name} type="button" className="clear-btn" onClick={() => setForm((f) => ({ ...f, title: t.title, body: t.body }))}>{t.name}</button>)}
                            </div>

                            <form onSubmit={save} style={{ marginTop: 12 }}>
                                <h4 style={{ fontSize: 12, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em", margin: "16px 0 8px" }}>Notice details</h4>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
                                    <label style={{ display: "block", fontSize: 12, fontWeight: 600 }}>Title
                                        <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ width: "100%", marginTop: 6 }} required />
                                    </label>
                                    <label style={{ display: "block", fontSize: 12, fontWeight: 600 }}>Audience
                                        <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} style={{ width: "100%", marginTop: 6 }}>
                                            {AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                                        </select>
                                    </label>
                                    <label style={{ display: "block", fontSize: 12, fontWeight: 600 }}>Publish date
                                        <input type="date" value={form.publishDate || ""} onChange={(e) => setForm({ ...form, publishDate: e.target.value })} style={{ width: "100%", marginTop: 6 }} />
                                    </label>
                                    <label style={{ display: "block", fontSize: 12, fontWeight: 600 }}>Expiry date
                                        <input type="date" value={form.expiryDate || ""} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} style={{ width: "100%", marginTop: 6 }} />
                                    </label>
                                    {["holiday", "half_day"].includes(form.category) && (
                                        <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#15803D" }}>Applicable date *
                                            <input type="date" value={form.eventDate || ""} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} style={{ width: "100%", marginTop: 6 }} />
                                            <span style={{ display: "block", color: "#64748B", fontWeight: 400, marginTop: 3 }}>Attendance will be marked for this date.</span>
                                        </label>
                                    )}
                                </div>

                                <h4 style={{ fontSize: 12, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em", margin: "20px 0 8px" }}>Message</h4>
                                <textarea rows={5} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Write the announcement…" style={{ width: "100%", boxSizing: "border-box" }} required />
                                <p style={{ color: "#94A3B8", fontSize: 11, marginTop: 4 }}>Formatting: **bold**, *italic*, [link](https://…)</p>

                                <h4 style={{ fontSize: 12, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em", margin: "20px 0 8px" }}>Delivery (optional)</h4>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
                                    <label style={{ display: "block", fontSize: 12, fontWeight: 600 }}>Specific staff
                                        <select multiple value={form.targetUsers} onChange={(e) => setForm({ ...form, targetUsers: [...e.target.selectedOptions].map((o) => o.value) })} style={{ width: "100%", minHeight: 90, marginTop: 6 }}>
                                            {recipients.users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
                                        </select>
                                    </label>
                                    <label style={{ display: "block", fontSize: 12, fontWeight: 600 }}>Classes
                                        <select multiple value={form.targetClasses} onChange={(e) => setForm({ ...form, targetClasses: [...e.target.selectedOptions].map((o) => o.value) })} style={{ width: "100%", minHeight: 90, marginTop: 6 }}>
                                            {recipients.classes.map((c) => <option key={c} value={c}>{c}</option>)}
                                        </select>
                                    </label>
                                </div>

                                <h4 style={{ fontSize: 12, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.04em", margin: "20px 0 8px" }}>Options</h4>
                                <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center" }}>
                                    <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} /> Pin to top</label>
                                    <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={form.requireAck} onChange={(e) => setForm({ ...form, requireAck: e.target.checked })} /> Require acknowledgement</label>
                                    <label style={{ fontSize: 13 }}>Attachment (max 2 MB)
                                        <input type="file" onChange={onFile} style={{ display: "block", marginTop: 6 }} />
                                    </label>
                                    {form.attachmentName && <button type="button" className="clear-btn" onClick={() => setForm((f) => ({ ...f, attachmentName: "", attachmentData: "" }))}>Remove {form.attachmentName}</button>}
                                </div>

                                <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
                                    <button type="submit" className="primary-btn" disabled={saving}>{saving ? "Saving..." : (editing ? "Update Notice" : "Publish Notice")}</button>
                                    <button type="button" className="cancel-btn" onClick={() => { setEditing(null); setForm(emptyForm()); }}>Clear</button>
                                </div>
                            </form>

                            <h3 style={{ fontSize: 15, marginTop: 24 }}>All notices ({manageNotices.length})</h3>
                            <div className="table-container">
                                <table className="stack-sm">
                                    <thead><tr><th>Title</th><th>Category</th><th>Audience</th><th>Status</th><th>Published</th><th>Pinned</th><th>Reads</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {manageNotices.length === 0 ? <tr><td colSpan="8">No notices yet.</td></tr> : manageNotices.map((n) => (
                                            <tr key={n.id}>
                                                <td data-label="Title">{n.title}</td>
                                                <td data-label="Category">{labelFor(CATEGORIES, n.category || "general")}</td>
                                                <td data-label="Audience">{labelFor(AUDIENCES, n.audience)}</td>
                                                <td data-label="Status">{statusBadge(n)}</td>
                                                <td data-label="Published">{fmtDate(n.publishDate || n.createdAt)}</td>
                                                <td data-label="Pinned">{n.pinned ? "Yes" : "-"}</td>
                                                <td data-label="Reads">{Number(n.readCount || 0)}/{Number(n.ackCount || 0)} ack</td>
                                                <td data-label="Actions">
                                                    <button type="button" className="edit-btn" style={{ marginRight: 8 }} onClick={() => openEdit(n)}>Edit</button>
                                                    <button type="button" className="clear-btn" style={{ marginRight: 8 }} onClick={() => openReads(n)}>Receipts</button>
                                                    <button type="button" className="delete-btn" onClick={() => remove(n)}>Delete</button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {reads && (
                <OverlayDialog onClose={() => setReads(null)} ariaLabel="Notice read receipts">
                    <div className="student-modal" style={{ maxWidth: 560, maxHeight: "88vh", overflowY: "auto" }}>
                        <div className="modal-header" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 10 }}>
                            <div><h2>Read Receipts</h2><p>{reads.readers?.length || 0} read · {reads.unread?.length || 0} unread</p></div>
                            <button type="button" className="close-btn" onClick={() => setReads(null)}>✕</button>
                        </div>
                        <div style={{ padding: 20 }}>
                            <h4 style={{ fontSize: 14 }}>Read</h4>
                            <div style={{ fontSize: 13 }}>
                                {(reads.readers || []).length === 0 ? <p style={{ color: "#64748B" }}>No one has read this yet.</p> : reads.readers.map((r) => (
                                    <div key={r.id} style={{ padding: "5px 0", borderBottom: "1px solid #F1F5F9" }}>{r.name} · {r.role} · {fmtDate(r.readAt)}</div>
                                ))}
                            </div>
                            <h4 style={{ fontSize: 14, marginTop: 16 }}>Unread</h4>
                            <div style={{ fontSize: 13 }}>
                                {(reads.unread || []).length === 0 ? <p style={{ color: "#64748B" }}>Everyone has read this.</p> : reads.unread.map((u) => (
                                    <div key={u.id} style={{ padding: "5px 0", borderBottom: "1px solid #F1F5F9" }}>{u.name} · {u.role} · {u.email || "-"}</div>
                                ))}
                            </div>
                            {(reads.unread || []).length > 0 && <button type="button" className="primary-btn" style={{ marginTop: 16 }} onClick={remindUnread}>Remind unread</button>}
                        </div>
                    </div>
                </OverlayDialog>
            )}
        </div>
    );
}
