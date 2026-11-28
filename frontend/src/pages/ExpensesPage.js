import { toast, confirmDialog } from "../services/notify";
import {
    useEffect,
    useState,
    useMemo
} from "react";

import Sidebar
    from "../components/Sidebar";

import Navbar
    from "../components/Navbar";
import Pagination from "../components/Pagination";

import ExpenseForm
    from "../components/ExpenseForm";

import OverlayDialog
    from "../components/OverlayDialog";

import PromptDialog
    from "../components/PromptDialog";

import { useAuth }
    from "../context/AuthContext";

import api
    from "../services/api";


function ExpensesPage() {

    const { user } = useAuth();
    // Finance actions (reverse, categories) stay admin-only.
    const isAdmin = user?.role === "admin";
    const isApprover = user?.role === "admin" || user?.role === "principal";

    const [
        expenses,
        setExpenses
    ] = useState([]);


    const [
        filteredExpenses,
        setFilteredExpenses
    ] = useState([]);


    const [
        selectedExpense,
        setSelectedExpense
    ] = useState(null);


    const [
        showForm,
        setShowForm
    ] = useState(false);


    const [
        search,
        setSearch
    ] = useState("");


    const [
        category,
        setCategory
    ] = useState("all");


    const [
        categories,
        setCategories
    ] = useState([]);


    const [
        showCategoryManager,
        setShowCategoryManager
    ] = useState(false);


    // =====================================================
    // LOAD CATEGORIES
    // =====================================================

    const fetchCategories =
        async () => {

            try {

                const res =
                    await api.get(
                        "/expenses/categories"
                    );

                setCategories(
                    Array.isArray(res.data)
                        ? res.data
                        : []
                );

            } catch (error) {

                console.error(
                    "Category Error:",
                    error
                );

            }

        };


    // =====================================================
    // LOAD
    // =====================================================

    const fetchExpenses =
        async () => {

            try {

                const res =
                    await api.get(
                        "/expenses"
                    );


                const data =
                    Array.isArray(
                        res.data
                    )
                        ? res.data
                        : [];


                setExpenses(
                    data
                );


                setFilteredExpenses(
                    data
                );

            } catch (
                error
            ) {

                console.error(
                    "Payment Error:",
                    error
                );

            }

        };


    useEffect(
        () => {

            fetchExpenses();
            fetchCategories();
            fetchReverseRequests();
            fetchEditRequests();

        },
        []
    );


    // =====================================================
    // FILTER
    // =====================================================

    useEffect(
        () => {

            let result =
                [...expenses];


            if (
                search.trim()
            ) {

                const value =
                    search
                        .toLowerCase();


                result =
                    result.filter(
                        expense =>
                            expense.expenseName
                                ?.toLowerCase()
                                .includes(
                                    value
                                ) ||

                            expense.category
                                ?.toLowerCase()
                                .includes(
                                    value
                                ) ||

                            expense.paidTo
                                ?.toLowerCase()
                                .includes(
                                    value
                                )
                    );

            }


            if (
                category !==
                "all"
            ) {

                result =
                    result.filter(
                        expense =>
                            expense.category ===
                            category
                    );

            }


            setFilteredExpenses(
                result
            );

        },
        [
            search,
            category,
            expenses
        ]
    );


    // =====================================================
    // MONEY
    // =====================================================

    const money =
        value =>
            `₹${Number(
                value || 0
            ).toLocaleString(
                "en-IN",
                {
                    minimumFractionDigits:
                        2,

                    maximumFractionDigits:
                        2
                }
            )}`;


    // =====================================================
    // ACTIVE EXPENSE TOTAL
    // =====================================================

    const totalExpense =
        filteredExpenses
            .filter(
                expense =>
                    expense.status !==
                    "reversed"
            )
            .reduce(
                (
                    total,
                    expense
                ) =>
                    total +
                    Number(
                        expense.amount ||
                        0
                    ),
                0
            );


    // =====================================================
    // ACTIVE TRANSACTION COUNT
    // =====================================================

    const activeCount =
        filteredExpenses.filter(
            expense =>
                expense.status !==
                "reversed"
        ).length;


    // =====================================================
    // ADD
    // =====================================================

    const handleAdd =
        () => {

            setSelectedExpense(
                null
            );

            setShowForm(
                true
            );

        };


    // =====================================================
    // EDIT
    // =====================================================

    const handleEdit =
        expense => {

            if (
                expense.status ===
                "reversed"
            ) {

                return;

            }


            setSelectedExpense(
                expense
            );


            setShowForm(
                true
            );

        };


    // =====================================================
    // REVERSE
    // =====================================================

    const [reverseTarget, setReverseTarget] = useState(null);
    const [reversing, setReversing] = useState(false);
    const [reverseRequests, setReverseRequests] = useState([]);
    const [editRequests, setEditRequests] = useState([]);
    const [tab, setTab] = useState("completed");
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(20);

    const fetchReverseRequests = async () => {
        if (!isApprover) return;
        try {
            const res = await api.get("/expenses/reverse-requests");
            setReverseRequests(Array.isArray(res.data) ? res.data : []);
        } catch (e) { console.error("Reverse requests error:", e); }
    };

    const fetchEditRequests = async () => {
        if (!isApprover) return;
        try {
            const res = await api.get("/expenses/edit-requests");
            setEditRequests(Array.isArray(res.data) ? res.data : []);
        } catch (e) { console.error("Edit requests error:", e); }
    };

    const reviewEditRequest = async (id, action) => {
        try {
            const res = await api.post(`/expenses/edit-requests/${id}/${action}`, {});
            toast(res.data?.message || "Request updated.");
            fetchExpenses();
            fetchEditRequests();
        } catch (e) { toast(e.response?.data?.message || "Unable to review request."); }
    };

    const reviewRequest = async (id, action) => {
        try {
            const res = await api.post(`/expenses/reverse-requests/${id}/${action}`, {});
            toast(res.data?.message || "Request updated.");
            fetchExpenses();
            fetchReverseRequests();
        } catch (e) {
            toast(e.response?.data?.message || "Unable to review request.");
        }
    };

    const handleReverse = (expense) => {
        if (expense.status === "reversed") return;
        setReverseTarget(expense);
    };

    // Reverse flow: centered PromptDialog replaces the old
    // window.prompt + window.confirm pair.
    const confirmReverse = async (reason) => {
        if (!reverseTarget) return;
        setReversing(true);
        try {
            const res = await api.post(`/expenses/${reverseTarget.id}/reverse`, { reason });
            toast(res.data?.message || (isApprover ? "Payment reversed successfully." : "Reverse request submitted for admin approval."));
            setReverseTarget(null);
            fetchExpenses();
            fetchReverseRequests();
        } catch (error) {
            toast(error.response?.data?.message || "Unable to reverse payment.");
        } finally {
            setReversing(false);
        }
    };


    const completedExpenses = useMemo(
        () => filteredExpenses.filter((e) => e.status !== "reversed"),
        [filteredExpenses]
    );
    const reversedExpenses = useMemo(
        () => filteredExpenses.filter((e) => e.status === "reversed"),
        [filteredExpenses]
    );
    const visibleExpenses = tab === "reversed" ? reversedExpenses : completedExpenses;
    const pagedExpenses = useMemo(() => visibleExpenses.slice((page - 1) * limit, page * limit), [visibleExpenses, page, limit]);

    return (

        <div
            className="dashboard"
        >

            <Sidebar />


            <div
                className="main-content"
            >

                <Navbar />


                <div
                    className="page-content"
                >

                    {/* HEADER */}

                    <div
                        className="page-header"
                    >

                        <div>

                            <h2>
                                Payment
                            </h2>

                            <p>
                                Manage school payments
                            </p>

                        </div>


                        <button
                            className="primary-btn"
                            onClick={
                                handleAdd
                            }
                        >

                            + Add Payment

                        </button>

                    </div>


                    {/* SUMMARY */}

                    <div
                        className="cards"
                    >

                        <div
                            className="dashboard-card"
                        >

                            <h3>
                                Active Payment
                            </h3>

                            <h1>
                                {money(
                                    totalExpense
                                )}
                            </h1>

                        </div>


                        <div
                            className="dashboard-card"
                        >

                            <h3>
                                Active Transactions
                            </h3>

                            <h1>
                                {
                                    activeCount
                                }
                            </h1>

                        </div>

                    </div>


                    {/* FILTER */}

                    <div
                        className="expense-filters"
                        style={{
                            display:
                                "flex",

                            gap:
                                "12px",

                            marginBottom:
                                "20px"
                        }}
                    >

                        <input
                            type="text"
                            placeholder="Search payments..."
                            value={
                                search
                            }
                            onChange={
                                e =>
                                    setSearch(
                                        e.target.value
                                    )
                            }
                        />


                        <select
                            value={
                                category
                            }
                            onChange={
                                e =>
                                    setCategory(
                                        e.target.value
                                    )
                            }
                        >

                            <option value="all">
                                All Categories
                            </option>


                            {
                                categories.map(
                                    item => (

                                        <option
                                            key={
                                                item.id
                                            }
                                            value={
                                                item.categoryName
                                            }
                                        >

                                            {
                                                item.categoryName
                                            }

                                        </option>

                                    )
                                )
                            }

                        </select>


                        {
                            isAdmin && (

                                <button
                                    type="button"
                                    onClick={() =>
                                        setShowCategoryManager(true)
                                    }
                                    style={{
                                        padding: "10px 16px",
                                        backgroundColor: "#F1F5F9",
                                        border: "1px solid #CBD5E1",
                                        borderRadius: "8px",
                                        color: "#334155",
                                        fontWeight: "600",
                                        cursor: "pointer",
                                        whiteSpace: "nowrap"
                                    }}
                                >
                                    Manage Categories
                                </button>

                            )
                        }

                        <button type="button" className="clear-btn" onClick={() => { setSearch(""); setCategory("all"); }}>Clear</button>

                    </div>


                    {/* TABS */}
                    <div className="exam-tabbar" style={{ marginBottom: "18px" }}>
                        <button type="button" className={`exam-tab ${tab === "completed" ? "exam-tab-active" : ""}`} onClick={() => setTab("completed")}>
                            Completed <span className="exam-badge">{completedExpenses.length}</span>
                        </button>
                        {isApprover && (
                            <>
                                <button type="button" className={`exam-tab ${tab === "reversed" ? "exam-tab-active" : ""}`} onClick={() => setTab("reversed")}>
                                    Reversed <span className="exam-badge">{reversedExpenses.length}</span>
                                </button>
                                <button type="button" className={`exam-tab ${tab === "requests" ? "exam-tab-active" : ""}`} onClick={() => { setTab("requests"); fetchReverseRequests(); }}>
                                    Reverse Requests <span className="exam-badge">{reverseRequests.length}</span>
                                </button>
                                <button type="button" className={`exam-tab ${tab === "editRequests" ? "exam-tab-active" : ""}`} onClick={() => { setTab("editRequests"); fetchEditRequests(); }}>
                                    Edit Requests <span className="exam-badge">{editRequests.length}</span>
                                </button>
                            </>
                        )}
                    </div>

                    {tab === "requests" && isApprover && (
                        <div className="settings-card" style={{ marginBottom: "18px" }}>
                            <h3 style={{ margin: "0 0 12px 0" }}>Pending Reverse Requests ({reverseRequests.length})</h3>
                            {reverseRequests.length === 0 ? (
                                <p style={{ color: "#64748B", fontSize: "13px" }}>No pending reverse requests.</p>
                            ) : (
                                <div className="table-container">
                                    <table className="compact-table stack-sm">
                                        <thead><tr><th>Payment</th><th>Amount</th><th>Requested by</th><th>Reason</th><th>Action</th></tr></thead>
                                        <tbody>
                                            {reverseRequests.map((r) => (
                                                <tr key={r.id}>
                                                    <td data-label="Payment">{r.expenseName || "-"}</td>
                                                    <td data-label="Amount">{money(r.amount)}</td>
                                                    <td data-label="Requested by">{r.requestedByName || "-"}</td>
                                                    <td data-label="Reason">{r.reason || "-"}</td>
                                                    <td data-label="Action">
                                                        <button className="save-btn" onClick={() => reviewRequest(r.id, "approve")}>Approve</button>
                                                        <button className="cancel-btn" onClick={() => reviewRequest(r.id, "reject")}>Reject</button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}

                    {tab === "editRequests" && isApprover && (
                        <div className="settings-card" style={{ marginBottom: "18px" }}>
                            <h3 style={{ margin: "0 0 12px 0" }}>Pending Edit Requests ({editRequests.length})</h3>
                            {editRequests.length === 0 ? (
                                <p style={{ color: "#64748B", fontSize: "13px" }}>No pending edit requests.</p>
                            ) : (
                                <div className="table-container">
                                    <table className="compact-table stack-sm">
                                        <thead><tr><th>Item</th><th>Current → Proposed</th><th>Reason</th><th>Requested by</th><th>Action</th></tr></thead>
                                        <tbody>
                                            {editRequests.map((r) => (
                                                <tr key={r.id}>
                                                    <td data-label="Item">{r.itemLabel || "-"}</td>
                                                    <td data-label="Amount">₹{Number(r.amount || 0).toLocaleString("en-IN")} → ₹{Number(r.proposed?.amount || 0).toLocaleString("en-IN")}</td>
                                                    <td data-label="Reason">{r.reason || "-"}</td>
                                                    <td data-label="Requested by">{r.displayRequester || r.requestedByName || "-"}</td>
                                                    <td data-label="Action">
                                                        <button className="save-btn" onClick={() => reviewEditRequest(r.id, "approve")}>Approve</button>
                                                        <button className="cancel-btn" onClick={() => reviewEditRequest(r.id, "reject")}>Reject</button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                    {tab !== "requests" && tab !== "editRequests" && (

                    <div
                        className="table-container"
                    >

                        <table className="stack-sm">

                            <thead>

                                <tr>

                                    <th>
                                        Date
                                    </th>

                                    <th>
                                        Payment
                                    </th>

                                    <th>
                                        Category
                                    </th>

                                    <th>
                                        Paid To
                                    </th>

                                    <th>
                                        Payment Mode
                                    </th>

                                    <th>
                                        Amount
                                    </th>

                                    <th>
                                        Status
                                    </th>

                                    <th>
                                        Actions
                                    </th>

                                </tr>

                            </thead>


                            <tbody>

                                {
                                    visibleExpenses.length ===
                                    0 ? (

                                        <tr>

                                            <td
                                                colSpan="8"
                                                style={{
                                                    textAlign:
                                                        "center"
                                                }}
                                            >

                                                No Payment Found

                                            </td>

                                        </tr>

                                    ) : (

                                        pagedExpenses.map(
                                            expense => (

                                                <tr
                                                    key={
                                                        expense.id
                                                    }
                                                    style={
                                                        expense.status ===
                                                        "reversed"
                                                            ? {
                                                                opacity:
                                                                    0.65
                                                            }
                                                            : {}
                                                    }
                                                >

                                                    <td data-label="Date">
                                                        {
                                                            expense.expenseDate
                                                        }
                                                    </td>


                                                    <td data-label="Payment">
                                                        {
                                                            expense.expenseName
                                                        }
                                                    </td>


                                                    <td data-label="Category">
                                                        {
                                                            expense.category
                                                        }
                                                    </td>


                                                    <td data-label="Paid To">
                                                        {
                                                            expense.paidTo ||
                                                            "-"
                                                        }
                                                    </td>


                                                    <td data-label="Payment Mode">
                                                        {
                                                            expense.paymentMode
                                                        }
                                                    </td>


                                                    <td data-label="Amount">

                                                        <strong>
                                                            {
                                                                money(
                                                                    expense.amount
                                                                )
                                                            }
                                                        </strong>

                                                    </td>


                                                    <td data-label="Status">

                                                        {
                                                            expense.status ===
                                                            "reversed" ? (

                                                                <span
                                                                    className="payment-badge mode-default"
                                                                >
                                                                    Reversed
                                                                </span>

                                                            ) : (

                                                                <span
                                                                    className="payment-badge mode-upi"
                                                                >
                                                                    Completed
                                                                </span>

                                                            )
                                                        }

                                                    </td>


                                                    <td data-label="">

                                                        <div
                                                            className="action-buttons"
                                                        >

                                                            {
                                                                expense.status ===
                                                                "reversed" ? (

                                                                    <span
                                                                        className="payment-badge mode-default"
                                                                    >
                                                                        Reversed
                                                                    </span>

                                                                ) : (

                                                                    <>

                                                                        {Number(expense.editCount || 0) < 1 && (
                                                                        <button
                                                                            className="edit-btn"
                                                                            onClick={() =>
                                                                                handleEdit(
                                                                                    expense
                                                                                )
                                                                            }
                                                                        >
                                                                            Edit
                                                                        </button>
                                                                        )}


                                                                        <button
                                                                            className="delete-btn"
                                                                            onClick={() =>
                                                                                handleReverse(
                                                                                    expense
                                                                                )
                                                                            }
                                                                        >
                                                                            Reverse
                                                                        </button>

                                                                    </>

                                                                )
                                                            }

                                                        </div>

                                                    </td>

                                                </tr>

                                            )
                                        )

                                    )
                                }

                            </tbody>

                        </table>
                        <Pagination page={page} pages={Math.ceil(visibleExpenses.length / limit)} total={visibleExpenses.length} limit={limit} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} />

                    </div>
                    )}

                </div>

            </div>


            {
                showForm && (

                    <ExpenseForm
                        isApprover={isApprover}

                        expense={
                            selectedExpense
                        }

                        onClose={() => {

                            setShowForm(
                                false
                            );

                            setSelectedExpense(
                                null
                            );

                            fetchExpenses();

                        }}

                    />

                )
            }


            {
                showCategoryManager && (

                    <CategoryManagerModal
                        categories={categories}
                        refreshCategories={fetchCategories}
                        onClose={() =>
                            setShowCategoryManager(false)
                        }
                    />

                )
            }

            <PromptDialog
                open={!!reverseTarget}
                onClose={() => setReverseTarget(null)}
                onConfirm={confirmReverse}
                title={reverseTarget ? `Reverse "${reverseTarget.expenseName}"?` : ""}
                message={
                    reverseTarget
                        ? `Amount: ${money(reverseTarget.amount)}\n` +
                          `Category: ${reverseTarget.category || "-"}\n\n` +
                          `The payment will NOT be deleted.`
                        : ""
                }
                multiline
                requireValue
                placeholder={isApprover ? "Reason for reversing (required)" : "Reason for requesting reversal (required)"}
                confirmLabel={isApprover ? "Reverse" : "Send Request"}
                busy={reversing}
            />

        </div>

    );

}


// =====================================================
// EXPENSE CATEGORY MANAGER MODAL (admin)
// =====================================================

function CategoryManagerModal({ categories, refreshCategories, onClose }) {

    const [newName, setNewName] = useState("");
    const [loading, setLoading] = useState(false);
    const [busyId, setBusyId] = useState(null);
    const [search, setSearch] = useState("");

    const [editingId, setEditingId] = useState(null);
    const [editName, setEditName] = useState("");

    const handleAdd = async (e) => {
        e.preventDefault();
        if (!newName.trim()) return;
        setLoading(true);
        try {
            await api.post("/expenses/categories", { categoryName: newName.trim() });
            setNewName("");
            refreshCategories();
        } catch (error) {
            toast(error.response?.data?.message || "Failed to add category.");
        } finally {
            setLoading(false);
        }
    };

    const startEdit = (cat) => {
        setEditingId(cat.id);
        setEditName(cat.categoryName);
    };

    const cancelEdit = () => {
        setEditingId(null);
        setEditName("");
    };

    const saveEdit = async (id) => {
        if (!editName.trim()) return toast("Category name is required.");
        setBusyId(id);
        try {
            await api.put(`/expenses/categories/${id}`, { categoryName: editName.trim() });
            cancelEdit();
            refreshCategories();
        } catch (error) {
            toast(error.response?.data?.message || "Failed to rename category.");
        } finally {
            setBusyId(null);
        }
    };

    const handleDelete = async (cat) => {
        if (!(await confirmDialog({ message: `Delete the category "${cat.categoryName}"?`, confirmLabel: "Delete", danger: true }))) return;
        setBusyId(cat.id);
        try {
            await api.delete(`/expenses/categories/${cat.id}`);
            refreshCategories();
        } catch (error) {
            toast(error.response?.data?.message || "Failed to delete category.");
        } finally {
            setBusyId(null);
        }
    };

    const keyword = search.toLowerCase().trim();
    const visible = categories.filter(
        (c) => !keyword || c.categoryName.toLowerCase().includes(keyword)
    );

    return (
        <OverlayDialog onClose={onClose} ariaLabel="Manage payment categories">
            <div style={{ backgroundColor: "#ffffff", borderRadius: "14px", width: "100%", maxWidth: "520px", maxHeight: "90vh", display: "flex", flexDirection: "column", boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)" }}>
                <div style={{ padding: "16px 20px", borderBottom: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <h2 style={{ fontSize: "17px", fontWeight: "700", color: "#0F172A", margin: 0 }}>Manage Payment Category</h2>
                    <button onClick={onClose} style={{ background: "#F1F5F9", border: "none", fontSize: "14px", color: "#475569", cursor: "pointer", width: "28px", height: "28px", borderRadius: "50%", fontWeight: "bold" }}>✕</button>
                </div>
                <div style={{ padding: "20px", overflowY: "auto" }}>
                    <form onSubmit={handleAdd} style={{ display: "flex", gap: "10px", marginBottom: "16px", padding: "16px", backgroundColor: "#F8FAFC", borderRadius: "8px", border: "1px solid #E2E8F0", alignItems: "flex-end" }}>
                        <div style={{ flex: 1 }}>
                            <label style={{ display: "block", fontSize: "12px", fontWeight: "600", marginBottom: "4px", color: "#475569" }}>New Category *</label>
                            <input type="text" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Lab Equipment" style={{ width: "100%", padding: "8px", borderRadius: "6px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
                        </div>
                        <button type="submit" disabled={loading || !newName.trim()} style={{ padding: "8px 16px", backgroundColor: newName.trim() ? "#0F172A" : "#94A3B8", color: "#fff", border: "none", borderRadius: "6px", fontWeight: "600", cursor: newName.trim() ? "pointer" : "not-allowed", height: "35px" }}>{loading ? "Adding..." : "Add"}</button>
                    </form>

                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search categories..."
                        style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #CBD5E1", boxSizing: "border-box", marginBottom: "12px" }}
                    />

                    <div style={{ fontSize: "12px", fontWeight: "700", color: "#475569", marginBottom: "8px", textTransform: "uppercase" }}>Existing Categories ({visible.length})</div>
                    <div style={{ border: "1px solid #E2E8F0", borderRadius: "8px", overflow: "hidden" }}>
                        {visible.length === 0 ? (
                            <div style={{ padding: "16px", textAlign: "center", color: "#64748B", fontSize: "13px" }}>No categories found.</div>
                        ) : visible.map((cat, idx) => {
                            const isEditing = editingId === cat.id;
                            const busy = busyId === cat.id;
                            return (
                                <div key={cat.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", padding: "10px 14px", borderBottom: idx !== visible.length - 1 ? "1px solid #F1F5F9" : "none", fontSize: "14px", color: "#334155" }}>
                                    {isEditing ? (
                                        <>
                                            <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} style={{ flex: 1, padding: "6px", borderRadius: "6px", border: "1px solid #CBD5E1", boxSizing: "border-box" }} />
                                            <div style={{ display: "flex", gap: "6px" }}>
                                                <button onClick={() => saveEdit(cat.id)} disabled={busy} style={{ background: "#0F172A", border: "none", color: "#fff", fontSize: "12px", cursor: "pointer", fontWeight: "600", padding: "6px 10px", borderRadius: "6px" }}>{busy ? "..." : "Save"}</button>
                                                <button onClick={cancelEdit} style={{ background: "#F1F5F9", border: "1px solid #CBD5E1", color: "#475569", fontSize: "12px", cursor: "pointer", fontWeight: "600", padding: "6px 10px", borderRadius: "6px" }}>Cancel</button>
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <span style={{ fontWeight: "600" }}>{cat.categoryName}</span>
                                            <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                                                <button onClick={() => startEdit(cat)} style={{ background: "none", border: "none", color: "#2563EB", fontSize: "12px", cursor: "pointer", fontWeight: "600" }}>Edit</button>
                                                <button onClick={() => handleDelete(cat)} disabled={busy} style={{ background: "none", border: "none", color: "#EF4444", fontSize: "12px", cursor: "pointer", fontWeight: "600" }}>Delete</button>
                                            </div>
                                        </>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <p style={{ fontSize: "12px", color: "#64748B", marginTop: "12px", lineHeight: 1.5 }}>
                        A category that is still used by a payment cannot be deleted. Renaming a category updates it on all of its existing payments.
                    </p>
                </div>
            </div>
        </OverlayDialog>
    );
}


export default ExpensesPage;