/* Backup & Restore — admin-only database snapshot management. */
import { useCallback, useEffect, useState } from "react";
import { toast, confirmDialog } from "../services/notify";
import api from "../services/api";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";

const sizeLabel = (bytes) => {
    if (!bytes) return "-";
    return bytes >= 1024 * 1024
        ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

export default function BackupPage() {
    const [backups, setBackups] = useState([]);
    const [dbPath, setDbPath] = useState("");
    const [busy, setBusy] = useState(null);
    const [file, setFile] = useState(null);

    const load = useCallback(() => {
        api.get("/backup").then((r) => {
            setBackups(Array.isArray(r.data?.backups) ? r.data.backups : []);
            setDbPath(r.data?.dbPath || "");
        }).catch((e) => toast(e.response?.data?.message || "Unable to load backups."));
    }, []);

    useEffect(() => { load(); }, [load]);

    const createBackup = async () => {
        try {
            setBusy("create");
            const r = await api.post("/backup/create");
            toast(r.data?.message || "Backup created.");
            load();
        } catch (e) { toast(e.response?.data?.message || "Unable to create backup."); }
        finally { setBusy(null); }
    };

    const download = async (name) => {
        try {
            const res = await api.get(`/backup/download/${encodeURIComponent(name)}`, { responseType: "blob" });
            const url = URL.createObjectURL(new Blob([res.data]));
            const a = document.createElement("a");
            a.href = url; a.download = name;
            document.body.appendChild(a); a.click(); a.remove();
            URL.revokeObjectURL(url);
        } catch (e) { toast(e.response?.data?.message || "Unable to download backup."); }
    };

    const remove = async (name) => {
        const ok = await confirmDialog({ message: `Delete backup "${name}"?`, confirmLabel: "Delete" });
        if (!ok) return;
        try {
            setBusy(name);
            await api.delete(`/backup/${encodeURIComponent(name)}`);
            toast("Backup deleted.");
            load();
        } catch (e) { toast(e.response?.data?.message || "Unable to delete backup."); }
        finally { setBusy(null); }
    };

    const restore = async () => {
        if (!file) return toast("Choose a .db backup file first.");
        const ok = await confirmDialog({
            message: "Restore will replace all current data with the selected backup. This cannot be undone. Continue?",
            confirmLabel: "Restore"
        });
        if (!ok) return;
        const form = new FormData();
        form.append("file", file);
        try {
            setBusy("restore");
            const r = await api.post("/backup/restore", form, { headers: { "Content-Type": "multipart/form-data" } });
            toast(r.data?.message || "Backup restored.");
            setFile(null);
            load();
        } catch (e) { toast(e.response?.data?.message || "Unable to restore backup."); }
        finally { setBusy(null); }
    };

    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header">
                        <div>
                            <h2>Backup &amp; Restore</h2>
                            <p>Create a snapshot of the database, download it, or restore from a previous file.</p>
                        </div>
                        <button type="button" className="primary-btn" disabled={busy === "create"} onClick={createBackup}>
                            {busy === "create" ? "Creating..." : "Create Backup"}
                        </button>
                    </div>

                    {dbPath && (
                        <p style={{ color: "#64748B", fontSize: 12, margin: "6px 0 14px", overflowWrap: "anywhere" }}>
                            Active database: {dbPath}
                        </p>
                    )}

                    <div className="settings-card">
                        <h3 style={{ marginTop: 0, fontSize: 17 }}>Saved backups</h3>
                        {backups.length === 0 ? (
                            <div className="empty-state"><strong>No backups yet</strong><span>Click “Create Backup” to make the first one.</span></div>
                        ) : (
                            <div className="table-container">
                                <table className="stack-sm">
                                    <thead><tr><th>File</th><th>Size</th><th>Created</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {backups.map((b) => (
                                            <tr key={b.name}>
                                                <td data-label="File">{b.name}</td>
                                                <td data-label="Size">{sizeLabel(b.size)}</td>
                                                <td data-label="Created">{b.createdAt ? new Date(b.createdAt).toLocaleString("en-IN") : "-"}</td>
                                                <td data-label="Actions">
                                                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                                        <button type="button" className="clear-btn" onClick={() => download(b.name)}>Download</button>
                                                        <button type="button" className="cancel-btn" disabled={busy === b.name} onClick={() => remove(b.name)}>Delete</button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    <div className="settings-card" style={{ marginTop: 16 }}>
                        <h3 style={{ marginTop: 0, fontSize: 17 }}>Restore from file</h3>
                        <p style={{ color: "#64748B", fontSize: 13 }}>
                            Restoring replaces every table in the live database with the contents of the selected backup.
                            Create a fresh backup first so you can roll back.
                        </p>
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                            <input
                                type="file"
                                accept=".db,application/x-sqlite3"
                                onChange={(e) => setFile(e.target.files?.[0] || null)}
                            />
                            <button type="button" className="primary-btn" disabled={!file || busy === "restore"} onClick={restore}>
                                {busy === "restore" ? "Restoring..." : "Restore"}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
