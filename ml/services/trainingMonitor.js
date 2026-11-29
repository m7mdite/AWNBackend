// ml/services/trainingMonitor.js
// تدريب تلقائي دوري: كل ساعة نفحص عدد السجلات الجديدة، وإذا وصلت 10 نشغّل تدريباً بالخلفية.
// (قبل: كان الفحص يُنفَّذ مع كل طلب HTTP وقبل التحقق من التوكن).
const DataService = require('./dataService');
const MLService = require('./mlService');

const MIN_NEW_RECORDS = 10;
const CHECK_EVERY_MS = 60 * 60 * 1000;

class TrainingMonitor {
    constructor() {
        this.timer = null;
    }

    /** عدد السجلات الجديدة منذ آخر تدريب (للعرض بلوحة الأدمن). */
    async newRecordsSinceTraining() {
        const meta = MLService.getActiveMeta();
        const total = await DataService.getTotalRecordsCount();
        return { total, since: meta ? Math.max(0, total - (meta.recordsAtTraining || 0)) : total, trained: !!meta };
    }

    async checkAndTrain() {
        // require متأخر لتجنب الاعتماد الدائري
        const jobManager = require('../jobs/jobManager');
        try {
            const { since, trained } = await this.newRecordsSinceTraining();
            if (trained && since < MIN_NEW_RECORDS) return { started: false, reason: 'no_new_data' };
            if (!trained && since < MIN_NEW_RECORDS) return { started: false, reason: 'not_enough_data' };
            await jobManager.start('acceptance', { userId: null, auto: true });
            return { started: true };
        } catch (err) {
            // مثلاً: يوجد تدريب شغّال أصلاً
            return { started: false, reason: err.message };
        }
    }

    startScheduler() {
        if (this.timer || process.env.ML_AUTO_TRAIN === 'false') return;
        this.timer = setInterval(() => this.checkAndTrain().catch(() => {}), CHECK_EVERY_MS);
        this.timer.unref();
    }

    getStatus() {
        const jobManager = require('../jobs/jobManager');
        return { isTraining: jobManager.isRunning('acceptance'), isModelTrained: MLService.isTrained };
    }
}

module.exports = new TrainingMonitor();
