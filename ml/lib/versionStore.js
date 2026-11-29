// ml/lib/versionStore.js
// حفظ نسخ الموديل (كل تدريب = نسخة) مع إمكانية التفعيل/الرجوع لنسخة سابقة.
const fs = require('fs');
const path = require('path');

const KEEP_VERSIONS = 10;

class VersionStore {
    constructor(baseDir) {
        this.dir = path.join(baseDir, 'versions');
        this.activePath = path.join(baseDir, 'active.json');
    }

    _ensure() {
        fs.mkdirSync(this.dir, { recursive: true });
    }

    _readFile(id) {
        if (!/^v\d+$/.test(String(id))) return null; // معرّف صالح فقط (منع الوصول لملفات أخرى)
        const p = path.join(this.dir, `${id}.json`);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
    }

    activeId() {
        try {
            return JSON.parse(fs.readFileSync(this.activePath, 'utf8')).id || null;
        } catch (_) {
            return null;
        }
    }

    /** يحفظ نسخة جديدة ويفعّلها. يرجع meta (مع id). */
    save(model, meta) {
        this._ensure();
        const id = `v${Date.now()}`;
        const full = { meta: { ...meta, id, savedAt: new Date().toISOString() }, model };
        fs.writeFileSync(path.join(this.dir, `${id}.json`), JSON.stringify(full));
        this.activate(id);
        this._prune();
        return full.meta;
    }

    activate(id) {
        if (!this._readFile(id)) throw new Error('النسخة غير موجودة');
        fs.mkdirSync(path.dirname(this.activePath), { recursive: true });
        fs.writeFileSync(this.activePath, JSON.stringify({ id, at: new Date().toISOString() }));
    }

    /** قائمة النسخ (الأحدث أولاً) بدون محتوى الموديل. */
    list() {
        if (!fs.existsSync(this.dir)) return [];
        const active = this.activeId();
        return fs.readdirSync(this.dir)
            .filter((f) => f.endsWith('.json'))
            .map((f) => {
                try {
                    return JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')).meta;
                } catch (_) {
                    return null;
                }
            })
            .filter(Boolean)
            .map((m) => ({ ...m, active: m.id === active }))
            .sort((a, b) => String(b.id).localeCompare(String(a.id)));
    }

    /** النسخة المفعّلة { meta, model } أو null. */
    loadActive() {
        const id = this.activeId();
        return id ? this._readFile(id) : null;
    }

    _prune() {
        const active = this.activeId();
        const ids = this.list().map((m) => m.id);
        ids.slice(KEEP_VERSIONS).forEach((id) => {
            if (id !== active) {
                try { fs.unlinkSync(path.join(this.dir, `${id}.json`)); } catch (_) { /* تجاهل */ }
            }
        });
    }
}

module.exports = VersionStore;
