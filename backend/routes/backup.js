const express = require("express");
const router = express.Router();
const c = require("../controllers/backupController");
const { requireAdmin } = require("../middleware/authMiddleware");
const { sensitiveWriteLimiter } = require("../middleware/writeLimiter");

// Every backup action is admin-only. The stricter limiter covers the
// create / restore / delete writes; reads stay unlimited.
router.use(requireAdmin);

router.get("/", c.list);
router.post("/create", sensitiveWriteLimiter, c.create);
router.get("/download/:name", c.download);
router.delete("/:name", sensitiveWriteLimiter, c.remove);
router.post("/restore", sensitiveWriteLimiter, c.uploadMiddleware, c.restore);

module.exports = router;
