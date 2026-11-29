// ml/routes/mlRoutes.js
// تنبؤ "احتمال نجاح المعالجة" للمستخدمين. إدارة التدريب انتقلت لـ /api/admin/ml (أدمن فقط).
const express = require('express');
const router = express.Router();
const verifyToken = require('../../Middlewares/verifyToken');
const MLService = require('../services/mlService');
const TrainingMonitor = require('../services/trainingMonitor');

// تدريب تلقائي دوري بالخلفية (كل ساعة). قبل كان يعمل مع كل طلب HTTP وقبل التحقق من التوكن.
TrainingMonitor.startScheduler();

/**
 * @route POST /api/ml/predict
 * @access Private (أي مستخدم مسجّل)
 */
router.post('/predict', verifyToken, async (req, res) => {
    try {
        const b = req.body || {};
        const result = await MLService.predict({
            age: b.age,
            gender: b.gender,
            pain_severity: b.pain_severity,
            pain_time: b.pain_time,
            tooth_location: b.tooth_location,
            is_pregnant: b.is_pregnant,
            previous_treatment: b.previous_treatment,
            medicines: b.medicines,
            chronic_diseases: b.chronic_diseases,
            notes: b.notes,
            case_type: b.case_type
        });

        res.status(200).json({ status: 'success', message: 'تم التنبؤ بنجاح', data: result });
    } catch (error) {
        // الموديل غير مدرّب = 503 برسالة مفهومة (وليس 500)
        const untrained = /غير مدرّب/.test(error.message);
        console.error('❌ Prediction error:', error.message);
        res.status(untrained ? 503 : 500).json({
            status: 'error',
            message: untrained ? error.message : 'حدث خطأ أثناء التنبؤ'
        });
    }
});

/**
 * @route GET /api/ml/info
 * @access Private
 */
router.get('/info', verifyToken, (req, res) => {
    const meta = MLService.getActiveMeta();
    res.status(200).json({
        status: 'success',
        data: meta
            ? {
                isTrained: true,
                version: meta.id,
                trainedAt: meta.trainedAt,
                accuracy: meta.accuracy,
                balancedAccuracy: meta.balancedAccuracy,
                samples: meta.samples,
                reliability: meta.reliability
            }
            : { isTrained: false }
    });
});

module.exports = router;
