// ml-treatment/routes/treatmentRoutes.js
// توقع نوع المعالجة (نص + صورة اختيارية). إدارة التدريب بـ /api/admin/ml (أدمن فقط).
const express = require('express');
const router = express.Router();
const multer = require('multer');
const verifyToken = require('../../Middlewares/verifyToken');
const BrainService = require('../services/brainService');
const ImageService = require('../services/imageService');
const Treatment = require('../../models/Treatment');

// الصورة تُعالج بالذاكرة (بدون ملفات مؤقتة على القرص)، صور فقط، حد 5 ميجا
const path = require('path');

const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const mimeOk = /^image\/(jpe?g|png|webp)$/.test(file.mimetype || '');
        if (mimeOk || ALLOWED_EXT.includes(ext)) cb(null, true);
        else cb(new Error('INVALID_IMAGE_TYPE'), false);
    }
});

const uploadOptionalImage = (req, res, next) => {
    upload.single('image')(req, res, (err) => {
        if (!err) return next();
        console.error('upload error:', err.code || err.message);

        let message = 'نوع الملف غير مدعوم، المسموح: jpg, png, webp';
        if (err.code === 'LIMIT_FILE_SIZE') message = 'حجم الصورة يتجاوز 5 ميجا';
        else if (err.code === 'LIMIT_UNEXPECTED_FILE') message = 'اسم حقل الصورة غير صحيح';

        return res.status(400).json({ status: 'error', message });
    });
};
async function predictHandler(req, res) {
    try {
        const b = req.body || {};

        if (!b.age || !b.gender || !b.pain_severity || !b.pain_time || !b.tooth_location) {
            return res.status(400).json({ status: 'error', message: 'الرجاء إدخال جميع البيانات المطلوبة' });
        }

        if (!BrainService.isTrained) {
            return res.status(503).json({
                status: 'error',
                message: 'الموديل غير مدرّب بعد. يرجى تدريبه من لوحة الأدمن.'
            });
        }

        let imageVec = null;
        if (req.file) {
            try {
                imageVec = await ImageService.fromBuffer(req.file.buffer);
            } catch (err) {
                console.error('❌ Image processing error:', err.message);
            }
        }

        const r = BrainService.predict({
            age: b.age,
            gender: b.gender,
            pain_severity: b.pain_severity,
            pain_time: b.pain_time,
            tooth_location: b.tooth_location,
            is_pregnant: b.is_pregnant,
            previous_treatment: b.previous_treatment,
            medicines: b.medicines,
            chronic_diseases: b.chronic_diseases,
            notes: b.notes
        }, imageVec);

        // أسماء أنواع المعالجة
        const ids = r.classes.filter((c) => /^[a-f\d]{24}$/i.test(c));
        const treatments = ids.length ? await Treatment.find({ _id: { $in: ids } }).select('case_type').lean() : [];
        const nameOf = Object.fromEntries(treatments.map((t) => [String(t._id), t.case_type]));

        const ranked = r.classes
            .map((c, i) => ({ id: c, name: nameOf[c] || 'غير معروف', p: r.all_probabilities[i] }))
            .sort((a, b2) => b2.p - a.p);

        const warnings = [];
        if (r.reliability === 'low') warnings.push('الموديل مدرّب على بيانات قليلة، النتيجة استرشادية فقط');
        if (req.file && !r.image_used) warnings.push('لم تُستخدم الصورة لأن الموديل مدرّب بدون صور');

        res.status(200).json({
            status: 'success',
            message: 'تم التنبؤ بنوع المعالجة بنجاح',
            data: {
                case_type_id: r.case_type,
                case_type_name: nameOf[r.case_type] || 'غير معروف',
                probability: (r.probability * 100).toFixed(2) + '%',
                image_used: r.image_used,
                all_probabilities: r.all_probabilities.map((p) => (p * 100).toFixed(2) + '%'),
                top: ranked.slice(0, 3).map((x) => ({
                    case_type_id: x.id,
                    case_type_name: x.name,
                    probability: (x.p * 100).toFixed(2) + '%'
                })),
                reliability: r.reliability,
                warnings,
                model_version: r.model_version
            }
        });
    } catch (error) {
        console.error('❌ Prediction error:', error.message);
        res.status(500).json({ status: 'error', message: 'حدث خطأ أثناء التنبؤ' });
    }
}

// الاسمان القديمان يبقيان للتوافق مع التطبيق (الصورة اختيارية في الاثنين)
router.post('/predict', verifyToken, uploadOptionalImage, predictHandler);
router.post('/predict-with-image', verifyToken, uploadOptionalImage, predictHandler);

router.get('/info', verifyToken, (req, res) => {
    const meta = BrainService.getActiveMeta();
    res.status(200).json({
        status: 'success',
        data: meta
            ? {
                isTrained: true,
                modelType: 'Brain.js Neural Network',
                version: meta.id,
                trainedAt: meta.trainedAt,
                classes: meta.classes.length,
                accuracy: meta.accuracy,
                balancedAccuracy: meta.balancedAccuracy,
                samples: meta.samples,
                imageMode: meta.imageMode,
                reliability: meta.reliability
            }
            : { isTrained: false, modelType: 'Brain.js Neural Network' }
    });
});

module.exports = router;
