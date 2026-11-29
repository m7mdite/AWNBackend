// ml/routes/mlAdminRoutes.js
// إدارة الموديلات للأدمن: الحالة، تدريب بالخلفية، النسخ والرجوع، وسجل التدريب.
// يُركَّب بـ app.js على المسار /api/admin/ml
const express = require('express');
const router = express.Router();
const verifyToken = require('../../Middlewares/verifyToken');
const { requireAdmin } = require('../../Middlewares/roles');
const jobManager = require('../jobs/jobManager');
const MlTrainingRun = require('../../models/MlTrainingRun');
const Treatment = require('../../models/Treatment');

router.use(verifyToken, requireAdmin);

const MODELS = {
    acceptance: {
        title: 'احتمال نجاح المعالجة',
        description: 'KNN: يتنبأ إذا كانت الحالة ستُقبل وتُنهى أم ستُرفض، بناءً على الحالات السابقة (منتهية / مرفوضة).',
        supportsImages: false
    },
    case_type: {
        title: 'توقع نوع المعالجة',
        description: 'شبكة عصبونية: تقترح نوع المعالجة من بيانات المريض (وصورة السن اختيارياً) بناءً على الحالات المنتهية.',
        supportsImages: true
    }
};

const svcOf = (key) => jobManager.services()[key];
const dataOf = (key) => (key === 'acceptance' ? require('../services/dataService') : require('../../ml-treatment/services/dataService'));

const validKey = (req, res, next) => {
    if (!MODELS[req.params.key]) {
        return res.status(404).json({ status: 'error', message: 'موديل غير معروف' });
    }
    next();
};

// أسماء أنواع المعالجة بدل المعرّفات
async function withNames(classes) {
    const ids = classes.map((c) => c.label).filter((l) => /^[a-f\d]{24}$/i.test(l));
    if (!ids.length) return classes;
    const ts = await Treatment.find({ _id: { $in: ids } }).select('case_type').lean();
    const names = Object.fromEntries(ts.map((t) => [String(t._id), t.case_type]));
    return classes.map((c) => ({ ...c, label: names[c.label] || c.label }));
}

// هل يمكن التدريب بالبيانات الحالية؟ (تقدير قبل حذف المكرر)
function trainability(key, summary) {
    const counts = summary.classes.map((c) => c.count);
    if (key === 'acceptance') {
        const [acc, rej] = counts;
        if (summary.total < 10 || acc < 3 || rej < 3) {
            return `البيانات غير كافية: ${acc} مقبولة و${rej} مرفوضة (المطلوب 3 على الأقل من كل نوع و10 سجلات إجمالاً)`;
        }
        return null;
    }
    const eligible = counts.filter((c) => c >= 3).length;
    return eligible < 2
        ? `يلزم نوعا معالجة مختلفان على الأقل بكل منهما 3 حالات منتهية. الموجود: ${eligible} نوع مؤهل`
        : null;
}

async function describe(key) {
    const svc = svcOf(key);
    const meta = svc.getActiveMeta();
    const summary = await dataOf(key).summary();
    const lastRun = await MlTrainingRun.findOne({ model: key }).sort({ startedAt: -1 }).lean();
    const reason = trainability(key, summary);

    return {
        key,
        title: MODELS[key].title,
        description: MODELS[key].description,
        supports_images: MODELS[key].supportsImages,
        trained: !!meta,
        active_version: meta ? meta.id : null,
        trained_at: meta ? meta.trainedAt : null,
        accuracy: meta ? meta.accuracy : null,
        balanced_accuracy: meta ? meta.balancedAccuracy : null,
        baseline_accuracy: meta ? meta.baselineAccuracy ?? null : null,
        samples: meta ? meta.samples : null,
        image_mode: meta ? !!meta.imageMode : false,
        class_counts: meta ? await withNames(meta.classCounts.map((c) => ({
            label: key === 'acceptance' ? (c.label === '1' ? 'مقبولة' : 'مرفوضة') : c.label,
            count: c.count
        }))) : [],
        reliability: meta ? meta.reliability : null,
        is_training: jobManager.isRunning(key),
        last_run: lastRun ? {
            status: lastRun.status,
            started_at: lastRun.startedAt,
            finished_at: lastRun.finishedAt || null,
            error: lastRun.error || null,
            auto: !!lastRun.auto
        } : null,
        data: {
            total: summary.total,
            classes: await withNames(summary.classes),
            new_since_training: meta ? Math.max(0, summary.total - (meta.recordsAtTraining || 0)) : summary.total
        },
        can_train: !reason,
        cannot_train_reason: reason
    };
}

/** GET /api/admin/ml/models — حالة الموديلين */
router.get('/models', async (req, res) => {
    try {
        const data = await Promise.all(Object.keys(MODELS).map(describe));
        res.status(200).json({ status: 'success', data });
    } catch (err) {
        console.error('ml/models error:', err.message);
        res.status(500).json({ status: 'error', message: 'تعذر جلب حالة الموديلات' });
    }
});

/** POST /api/admin/ml/:key/train  body: { use_images?: bool } — يبدأ التدريب بالخلفية */
router.post('/:key/train', validKey, async (req, res) => {
    const { key } = req.params;
    try {
        const useImages = key === 'case_type' && (req.body.use_images === true || req.body.use_images === 'true');
        const run = await jobManager.start(key, { userId: req.user.id, useImages });
        res.status(202).json({ status: 'success', message: 'بدأ التدريب بالخلفية', data: { run_id: run.id } });
    } catch (err) {
        const code = err.code === 'ALREADY_RUNNING' ? 409 : 500;
        res.status(code).json({ status: 'error', message: err.message });
    }
});

/** GET /api/admin/ml/:key/status — حالة التدريب الجاري (للمتابعة كل بضع ثوان) */
router.get('/:key/status', validKey, async (req, res) => {
    const { key } = req.params;
    const state = jobManager.getState(key);
    const lastRun = await MlTrainingRun.findOne({ model: key }).sort({ startedAt: -1 }).lean();
    res.status(200).json({
        status: 'success',
        data: {
            is_training: state.running,
            started_at: state.startedAt || null,
            log: state.running ? state.log : (lastRun?.log || []).slice(-30),
            last_run: lastRun ? {
                status: lastRun.status,
                finished_at: lastRun.finishedAt || null,
                error: lastRun.error || null,
                result: lastRun.result || null
            } : null
        }
    });
});

/** GET /api/admin/ml/:key/versions — نسخ الموديل المحفوظة */
router.get('/:key/versions', validKey, (req, res) => {
    const list = svcOf(req.params.key).store.list().map((m) => ({
        id: m.id,
        trained_at: m.trainedAt,
        samples: m.samples,
        accuracy: m.accuracy,
        balanced_accuracy: m.balancedAccuracy,
        reliability: m.reliability?.level || null,
        image_mode: !!m.imageMode,
        active: !!m.active
    }));
    res.status(200).json({ status: 'success', data: list });
});

/** POST /api/admin/ml/:key/activate/:versionId — الرجوع لنسخة سابقة */
router.post('/:key/activate/:versionId', validKey, (req, res) => {
    const { key, versionId } = req.params;
    if (jobManager.isRunning(key)) {
        return res.status(409).json({ status: 'error', message: 'لا يمكن تغيير النسخة أثناء التدريب' });
    }
    try {
        const svc = svcOf(key);
        svc.store.activate(versionId);
        svc.reload();
        res.status(200).json({ status: 'success', message: 'تم تفعيل النسخة' });
    } catch (err) {
        res.status(404).json({ status: 'error', message: 'النسخة غير موجودة' });
    }
});

/** GET /api/admin/ml/:key/runs?limit=10 — سجل عمليات التدريب */
router.get('/:key/runs', validKey, async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
    const runs = await MlTrainingRun.find({ model: req.params.key }).sort({ startedAt: -1 }).limit(limit).lean();
    res.status(200).json({
        status: 'success',
        data: runs.map((r) => ({
            id: r._id,
            status: r.status,
            auto: !!r.auto,
            started_at: r.startedAt,
            finished_at: r.finishedAt || null,
            error: r.error || null,
            result: r.result || null
        }))
    });
});

module.exports = router;
