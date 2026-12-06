// Shared throttling for data-changing requests.
// GETs are skipped so dashboards and pollers are never affected.
const rateLimit = require("express-rate-limit");

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const tooMany = (message) => ({
    success: false,
    message
});

// General write guard: 40 changes per minute per IP is far above
// any real user's typing speed, but stops runaway scripts/loops.
const writeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => !WRITE_METHODS.has(req.method || ""),
    message: tooMany("Too many changes in a short time. Please wait a minute and try again.")
});

// Stricter guard for security-sensitive writes (user/password changes).
const sensitiveWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => !WRITE_METHODS.has(req.method || ""),
    message: tooMany("Too many account changes. Please try again later.")
});

module.exports = { writeLimiter, sensitiveWriteLimiter };
