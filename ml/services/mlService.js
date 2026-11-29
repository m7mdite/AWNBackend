// ml/services/mlService.js
// موديل "احتمال نجاح معالجة الحالة" (KNN). النسخ تُحفظ بـ ml/models/versions ويمكن الرجوع لأي نسخة.
const path = require('path');
const DataService = require('./dataService');
const VersionStore = require('../lib/versionStore');
const { trainAcceptance, predictAcceptance } = require('../lib/acceptanceTrainer');

class MLService {
    constructor() {
        this.store = new VersionStore(path.join(__dirname, '../models/acceptance'));
        this._active = null; // { meta, model } مخزنة بالذاكرة
    }

    get isTrained() {
        return !!this._load();
    }

    _load() {
        if (!this._active) this._active = this.store.loadActive();
        return this._active;
    }

    /** يعيد قراءة النسخة المفعّلة من القرص (بعد تدريب أو تفعيل نسخة). */
    reload() {
        this._active = null;
        return !!this._load();
    }

    getActiveMeta() {
        const a = this._load();
        return a ? a.meta : null;
    }

    /** تدريب جديد على كل البيانات الحالية. يرجع نتيجة بنفس شكل القديم. */
    async train({ startedBy = null, log = (m) => console.log(m) } = {}) {
        try {
            const records = await DataService.loadRecords();
            log(`تم جلب ${records.length} سجل من قاعدة البيانات`);
            const totalRecords = await DataService.getTotalRecordsCount();

            const { model, meta } = trainAcceptance(records, { log });
            const saved = this.store.save(model, { ...meta, recordsAtTraining: totalRecords, startedBy });
            this.reload();

            log(`تم حفظ النسخة ${saved.id}`);
            return {
                success: true,
                version: saved.id,
                bestK: meta.bestK,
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

    // للتوافق مع npm run ml-full
    async fullTrain() {
        return this.train();
    }

    /** يتنبأ بحالة جديدة. يرمي خطأ واضحاً إذا لا يوجد موديل مدرّب. */
    async predict(patientData) {
        const active = this._load();
        if (!active) throw new Error('الموديل غير مدرّب بعد. يرجى تدريبه من لوحة الأدمن.');

        const r = predictAcceptance(active.model, patientData);
        const warnings = [];
        if (active.meta.reliability?.level === 'low') warnings.push('الموديل مدرّب على بيانات قليلة، النتيجة استرشادية فقط');
        if (r.unknownType) warnings.push('نوع الحالة لم يظهر في بيانات التدريب');
        if (r.farFromTraining) warnings.push('هذه الحالة تختلف كثيراً عن الحالات السابقة');

        return {
            prediction: r.label === 1 ? '✅ مقبولة' : '❌ مرفوضة',
            prediction_code: r.label,
            confidence: (r.confidence * 100).toFixed(2) + '%',
            reliability: active.meta.reliability?.level || 'low',
            warnings,
            model_version: active.meta.id
        };
    }
}

module.exports = new MLService();
