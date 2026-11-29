// ml-treatment/services/brainService.js
// موديل "توقع نوع المعالجة" (شبكة عصبونية brain.js). النسخ تُحفظ بـ ml-treatment/models/versions.
const fs = require('fs');
const path = require('path');
const VersionStore = require('../../ml/lib/versionStore');
const DataService = require('./dataService');
const { trainCaseType, restoreNet, predictCaseType } = require('./brainTrainer');

class BrainTreatmentService {
    constructor() {
        this.store = new VersionStore(path.join(__dirname, '../models'));
        this.configPath = path.join(__dirname, '../config/config.json');
        this._active = null; // { meta, model, net }
    }

    loadConfig() {
        try {
            if (fs.existsSync(this.configPath)) {
                const c = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
                return c.training || {};
            }
        } catch (err) {
            console.error('Error loading config:', err.message);
        }
        return {};
    }

    _load() {
        if (this._active) return this._active;
        const a = this.store.loadActive();
        if (!a) return null;
        try {
            this._active = { meta: a.meta, model: a.model, net: restoreNet(a.model) };
        } catch (err) {
            console.error('Error restoring network:', err.message);
            return null;
        }
        return this._active;
    }

    get isTrained() {
        return !!this._load();
    }

    reload() {
        this._active = null;
        return !!this._load();
    }

    // للتوافق مع الكود القديم
    loadModel() {
        return this.reload();
    }

    getActiveMeta() {
        const a = this._load();
        return a ? a.meta : null;
    }

    async train(useImages = false, { startedBy = null, log = (m) => console.log(m) } = {}) {
        try {
            const records = await DataService.loadRecords({ withImages: useImages });
            log(`تم جلب ${records.length} حالة منتهية`);
            const totalRecords = await DataService.getTotalRecordsCount();

            const { model, meta } = trainCaseType(records, { config: this.loadConfig(), useImages, log });
            const saved = this.store.save(model, { ...meta, recordsAtTraining: totalRecords, startedBy });
            this.reload();
            log(`تم حفظ النسخة ${saved.id}`);

            return {
                success: true,
                version: saved.id,
                classes: model.classes.length,
                iterations: meta.iterations,
                error: meta.finalError,
                imageMode: useImages,
                accuracy: meta.accuracy,
                balancedAccuracy: meta.balancedAccuracy,
                totalSamples: meta.samples,
                totalRecords,
                reliability: meta.reliability
            };
        } catch (err) {
            console.error('❌ Training error:', err.message);
            return { success: false, error: err.message };
        }
    }

    /** features: كائن الميزات الخام (نفس حقول الطلب). imageVec اختياري (من ImageService). */
    predict(features, imageVec = null) {
        const a = this._load();
        if (!a) throw new Error('الموديل غير مدرّب بعد. يرجى تدريبه من لوحة الأدمن.');
        const r = predictCaseType(a.model, a.net, features, imageVec);
        return {
            case_type: r.best,
            probability: r.probabilities[r.bestIndex],
            all_probabilities: r.probabilities,
            classes: a.model.classes,
            image_used: r.imageUsed,
            reliability: a.meta.reliability?.level || 'low',
            model_version: a.meta.id
        };
    }
}

module.exports = new BrainTreatmentService();
