const express = require("express");
const router = express.Router();
const c = require("../controllers/auditController");
const { requireRole } = require("../middleware/authMiddleware");

// Role-gated here; the page key only controls the sidebar/route visibility.
router.get(
    "/logs",
    requireRole("admin", "accountant", "principal", "manager"),
    c.listAuditLogs
);

router.get(
    "/export",
    requireRole("admin", "accountant", "principal", "manager"),
    c.exportAuditLogs
);

module.exports = router;
