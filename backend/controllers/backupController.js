// Backup administration — admin-only SQLite snapshot management.
const fs = require("fs");
const multer = require("multer");
const backup = require("../utils/backupService");
const logAudit = require("../utils/auditLogger");

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 200 * 1024 * 1024 }
});

exports.list = async (req, res) => {
    try {
        res.json({ success: true, backups: await backup.list(), dbPath: backup.dbPath() });
    } catch (e) {
        console.error("Backup list error:", e);
        res.status(500).json({ success: false, message: "Unable to list backups." });
    }
};

exports.create = async (req, res) => {
    try {
        const item = await backup.create(req.user);
        logAudit({ userId: req.user.id, action: "BACKUP_CREATED", entityType: "backup", details: { name: item.name } }).catch(() => {});
        res.json({ success: true, backup: item });
    } catch (e) {
        console.error("Backup create error:", e);
        res.status(500).json({ success: false, message: "Unable to create backup." });
    }
};

exports.download = async (req, res) => {
    try {
        const name = String(req.params.name || "").replace(/[^a-zA-Z0-9._-]/g, "");
        const file = backup.filePath(name);
        if (!file.startsWith(backup.BACKUP_DIR) || !fs.existsSync(file)) {
            return res.status(404).json({ success: false, message: "Backup not found." });
        }
        logAudit({ userId: req.user.id, action: "BACKUP_DOWNLOADED", entityType: "backup", details: { name } }).catch(() => {});
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
        fs.createReadStream(file).pipe(res);
    } catch (e) {
        console.error("Backup download error:", e);
        res.status(500).json({ success: false, message: "Unable to download backup." });
    }
};

exports.remove = async (req, res) => {
    try {
        await backup.remove(req.params.name);
        logAudit({ userId: req.user.id, action: "BACKUP_DELETED", entityType: "backup", details: { name: req.params.name } }).catch(() => {});
        res.json({ success: true });
    } catch (e) {
        res.status(400).json({ success: false, message: e.message || "Unable to delete backup." });
    }
};

exports.restore = async (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "Choose a .db backup file." });
    const temp = require("path").join(require("os").tmpdir(), `erp_restore_${Date.now()}.db`);
    try {
        fs.writeFileSync(temp, req.file.buffer);
        const result = await backup.restore(temp);
        logAudit({ userId: req.user.id, action: "BACKUP_RESTORED", entityType: "backup", details: { name: req.file.originalname, tables: result.tables } }).catch(() => {});
        res.json({ success: true, message: `Restored ${result.tables} tables.`, tables: result.tables });
    } catch (e) {
        console.error("Backup restore error:", e);
        res.status(400).json({ success: false, message: e.message || "Unable to restore backup." });
    } finally {
        try { fs.unlinkSync(temp); } catch (err) { /* already gone */ }
    }
};

exports.uploadMiddleware = upload.single("file");
