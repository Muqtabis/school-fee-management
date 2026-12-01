/* Shared pagination control for the main list pages (client-side slicing). */
export default function Pagination({ page, pages, total, limit, onPage, onLimit }) {
    const p = Math.max(1, Number(page) || 1);
    const totalPages = Math.max(1, Number(pages) || 1);
    return (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
            <button type="button" className="clear-btn" disabled={p <= 1} onClick={() => onPage(p - 1)}>Previous</button>
            <span style={{ fontSize: 13 }}>Page {p} of {totalPages} · {Number(total) || 0} records</span>
            <button type="button" className="clear-btn" disabled={p >= totalPages} onClick={() => onPage(p + 1)}>Next</button>
            <label style={{ fontSize: 12, marginLeft: "auto" }}>Rows per page
                <select value={limit} onChange={(e) => onLimit(Number(e.target.value))} style={{ marginLeft: 6, padding: 6, borderRadius: 6 }}>
                    {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
            </label>
        </div>
    );
}
