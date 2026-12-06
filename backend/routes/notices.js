const express = require("express");
const router = express.Router();
const c = require("../controllers/noticeController");
const { requireRole } = require("../middleware/authMiddleware");
const { writeLimiter } = require("../middleware/writeLimiter");

// Throttles POST/PUT/DELETE only; notice reads stay unlimited.
router.use(writeLimiter);

// READ — every logged-in staff member (admin, principal, manager,
// accountant, teacher, supporting_teacher) can see notices.
router.get("/", requireRole("admin", "accountant", "principal", "manager", "teacher", "supporting_teacher"), c.listNotices);
router.get("/recipients", requireRole("admin"), c.getRecipients);
router.post("/:id/read", requireRole("admin", "accountant", "principal", "manager", "teacher", "supporting_teacher"), c.markRead);
router.post("/:id/ack", requireRole("admin", "accountant", "principal", "manager", "teacher", "supporting_teacher"), c.acknowledge);
router.get("/:id/reads", requireRole("admin"), c.getNoticeReads);

// WRITE — only the admin can create, edit or remove notices.
// Everyone else has a read-only view (personal read/ack actions remain open).
router.post("/", requireRole("admin"), c.createNotice);
router.put("/:id", requireRole("admin"), c.updateNotice);
router.delete("/:id", requireRole("admin"), c.deleteNotice);

module.exports = router;
