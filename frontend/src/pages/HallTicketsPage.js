/* Hall Tickets — placeholder while the feature is being built. */
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";

export default function HallTicketsPage() {
    return (
        <div className="dashboard">
            <Sidebar />
            <div className="main-content">
                <Navbar />
                <div className="page-content">
                    <div className="page-header"><div><h2>Hall Tickets</h2><p>Generate exam hall tickets with seat and room allocation.</p></div></div>
                    <div className="settings-card" style={{ textAlign: "center", padding: "60px 20px" }}>
                        <h2 style={{ margin: 0 }}>Still in development</h2>
                        <p style={{ color: "#64748B", fontSize: 13 }}>Hall tickets will let you allocate seats and rooms, then print exam hall tickets in bulk.</p>
                    </div>
                </div>
            </div>
        </div>
    );
}
