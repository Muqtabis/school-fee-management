const express = require("express");
const router = express.Router();
const c = require("../controllers/cardController");
const { requireRole, requirePage } = require("../middleware/authMiddleware");

router.get(
    "/fee-statements/:studentId",
    requireRole("admin", "accountant", "principal", "manager"),
    requirePage("fee_statements"),
    c.getFeeStatement
);

router.get(
    "/generated",
    requireRole("admin", "accountant", "principal", "manager"),
    requirePage("report_cards"),
    c.listGenerated
);

router.get(
    "/stats",
    requireRole("admin", "accountant", "principal", "manager"),
    c.getCardStats
);

module.exports = router;
