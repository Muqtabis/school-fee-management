// SQLite backup / restore service.
// - Backup uses VACUUM INTO: a consistent, compact snapshot with no downtime.
// - Restore attaches the uploaded .db and copies rows table-by-table inside a
//   single transaction, so the live connection never has to be closed.
const fs = require("fs");
const path = require("path");
const db = require("../db");

const DATA_DIR = path.join(__dirname, "..", "data");
const BACKUP_DIR = path.join(__dirname, "..", "backups");

const all = (sql, params = []) =>
    new Promise((resolve, reject) => db.all(sql, params, (e, r) => (e ? reject(e) : resolve(r || []))));
const run = (sql, params = []) =>
    new Promise((resolve, reject) => db.run(sql, params, function (e) { return e ? reject(e) : resolve(this); }));
const get = (sql, params = []) =>
    new Promise((resolve, reject) => db.get(sql, params, (e, r) => (e ? reject(e) : resolve(r))));

const dbPath = () => process.env.SCHOOL_DB_PATH
    ? path.resolve(process.env.SCHOOL_DB_PATH)
    : path.join(DATA_DIR, "school.db");

const safeName = (name) => String(name || "").replace(/[^a-zA-Z0-9._-]/g, "");

const ensureDir = async () => {
    if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
};

const list = async () => {
    await ensureDir();
    return fs.readdirSync(BACKUP_DIR)
        .filter((f) => /\.db$/i.test(f))
        .map((name) => {
            const st = fs.statSync(path.join(BACKUP_DIR, name));
            return { name, size: st.size, createdAt: st.mtime.toISOString() };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

const create = async (user) => {
    await ensureDir();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const name = `school_${stamp}.db`;
    const target = path.join(BACKUP_DIR, name);
    // VACUUM INTO takes a literal path (no bound parameters). Escape quotes.
    const literal = target.replace(/'/g, "''");
    await run(`VACUUM INTO '${literal}'`);
    const st = fs.statSync(target);
    return { name, size: st.size, createdAt: new Date().toISOString(), createdBy: user?.name || "" };
};

const remove = async (name) => {
    const file = path.join(BACKUP_DIR, safeName(name));
    if (!fs.existsSync(file)) throw new Error("Backup not found.");
    fs.unlinkSync(file);
    return true;
};

const filePath = (name) => path.join(BACKUP_DIR, safeName(name));

const quote = (s) => `"${String(s).replace(/"/g, '""')}"`;

// Restore by copying rows into the live database.
const restore = async (sourcePath) => {
    const header = fs.readFileSync(sourcePath).subarray(0, 16).toString("utf8");
    if (header !== "SQLite format 3\0") throw new Error("That file is not a valid SQLite database.");

    await run("ATTACH DATABASE ? AS restore_db", [sourcePath]);
    try {
        const sourceTables = await all(`SELECT name FROM restore_db.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`);
        const liveTables = await all(`SELECT name FROM main.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`);
        const liveNames = new Set(liveTables.map((r) => r.name));
        const tables = sourceTables.map((r) => r.name).filter((n) => liveNames.has(n));
        if (tables.length < 10) throw new Error("The backup does not look like a school ERP database.");

        // foreign_keys cannot be toggled inside a transaction.
        await run("PRAGMA foreign_keys=OFF");
        await run("BEGIN TRANSACTION");
        try {
            for (const table of tables) {
                const t = quote(table);
                const srcCols = await all(`PRAGMA restore_db.table_info(${t})`);
                const dstCols = await all(`PRAGMA main.table_info(${t})`);
                const dstNames = new Set(dstCols.map((c) => c.name));
                const cols = srcCols.map((c) => c.name).filter((c) => dstNames.has(c));
                if (!cols.length) continue;
                const colList = cols.map(quote).join(",");
                await run(`DELETE FROM main.${t}`);
                await run(`INSERT INTO main.${t} (${colList}) SELECT ${colList} FROM restore_db.${t}`);
            }
            // Keep AUTOINCREMENT sequences in sync with restored rows.
            const seqSource = await all(`SELECT name FROM restore_db.sqlite_master WHERE type='table' AND name='sqlite_sequence'`);
            const seqLive = await all(`SELECT name FROM main.sqlite_master WHERE type='table' AND name='sqlite_sequence'`);
            if (seqSource.length && seqLive.length) {
                await run("DELETE FROM main.sqlite_sequence");
                await run("INSERT INTO main.sqlite_sequence SELECT * FROM restore_db.sqlite_sequence");
            }
            await run("COMMIT");
        } catch (e) {
            await run("ROLLBACK");
            throw e;
        } finally {
            await run("PRAGMA foreign_keys=ON");
        }
        return { tables: tables.length };
    } finally {
        await run("DETACH DATABASE restore_db");
    }
};

module.exports = { ensureDir, list, create, remove, filePath, restore, BACKUP_DIR, dbPath };
