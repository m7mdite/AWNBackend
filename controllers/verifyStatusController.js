// ============================================================
// ✅ VERIFY STATUS (حالة توثيق حساب الطالب)
// ============================================================
const asyncHandler = require('express-async-handler');
const StudentProfile = require('../models/Student_profile');
const { Verify_request } = require('../models/VerifyRequest');

/**
 * @description حالة التوثيق: موثّق؟ وهل في طلب توثيق قيد المراجعة؟
 * @route GET /api/auth/verify-status
 * @access Private (Student only)
 */
module.exports.getVerifyStatus = asyncHandler(async (req, res) => {
    if (req.user.role !== 'student') {
        return res.status(403).json({ status: 'error', message: 'هذه الخدمة للطلاب فقط' });
    }

    const profile = await StudentProfile.findOne({ user: req.user.id }).select('is_verified');
    if (!profile) {
        return res.status(404).json({ status: 'error', message: 'ملف الطالب غير موجود' });
    }

    const pending = profile.is_verified
        ? null
        : await Verify_request.findOne({ student_profile: profile._id }).select('createdAt').lean();

    res.status(200).json({
        status: 'success',
        data: {
            is_verified: !!profile.is_verified,
            pending: !!pending,
            requested_at: pending ? pending.createdAt : null
        }
    });
});
