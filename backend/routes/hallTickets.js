const express = require("express");
const router = express.Router();
const c = require("../controllers/hallTicketController");
const { requireRole, requirePage } = require("../middleware/authMiddleware");
const { writeLimiter } = require("../middleware/writeLimiter");

// Page grant controls visibility; writes are admin / principal / manager.
const read = [requirePage("hall_tickets")];
const write = [...read, requireRole("admin", "principal", "manager"), writeLimiter];

// Specific routes BEFORE /:id
router.get("/exams", ...read, c.listExams);
router.get("/students/:examId", ...read, c.listStudents);
router.get("/exam/:examId/pdf", ...read, c.downloadExam);

router.get("/", ...read, c.list);
router.post("/allocate", ...write, c.allocate);

router.get("/:id/pdf", ...read, c.downloadOne);
router.delete("/:id", ...write, c.remove);

module.exports = router;
