// ============================================================
// 🔁 CATEGORY CHANGE REQUESTS (طلبات تغيير فئة الطالب)
// ============================================================
// الطالب يرسل طلباً (لا يغيّر فئته مباشرة) والأدمن يوافق أو يرفض مع إشعار.
// الفئة تحدد مقرر/مشرفي الطالب، لذلك الموافقة مع وجود حالات جارية تفك ارتباط مشرفيها
// ليختار الطالب بدلاً منهم عبر زر "تعيين مشرف" الموجود.

const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const { User } = require('../models/User');
const StudentProfile = require('../models/Student_profile');
const { Category } = require('../models/Category');
const InProcess_request = require('../models/InProcess_request');
const CategoryChangeRequest = require('../models/CategoryChangeRequest');
const { notifyUser } = require('../utils/notifyUser');

const clean = (s) => (typeof s === 'string' ? s.trim().slice(0, 300) : '');
const fullName = (p) => (p ? [p.first_name, p.father_name, p.last_name].filter(Boolean).join(' ') : '');
const isTrue = (v) => v === true || v === 'true';

const onlyStudent = (req, res) => {
    if (req.user.role !== 'student') {
        res.status(403).json({ status: 'error', message: 'غير مسموح، هذه الخدمة للطلاب فقط' });
        return false;
    }
    return true;
};

const onlyAdmin = (req, res) => {
    if (!req.user?.isAdmin) {
        res.status(403).json({ status: 'error', message: 'غير مسموح بالوصول، هذه الصلاحية للأدمن فقط' });
        return false;
    }
    return true;
};

// ------------------------------------------------------------
// الطالب
// ------------------------------------------------------------

/** GET /api/users/categories — الفئات المتاحة للاختيار */
module.exports.listCategories = asyncHandler(async (req, res) => {
    const cats = await Category.find().sort({ category: 1 }).lean();
    res.status(200).json({
        status: 'success',
        data: cats.map((c) => ({ _id: c._id, category: c.category }))
    });
});

/** GET /api/users/category-request — فئتي الحالية + آخر طلب تغيير */
module.exports.getMyCategoryRequest = asyncHandler(async (req, res) => {
    if (!onlyStudent(req, res)) return;

    const profile = await StudentProfile.findOne({ user: req.user.id }).populate('category', 'category').lean();
    const last = await CategoryChangeRequest.findOne({ student: req.user.id })
        .sort({ createdAt: -1 }).populate('to', 'category').lean();

    res.status(200).json({
        status: 'success',
        data: {
            current_category: profile?.category ? { _id: profile.category._id, category: profile.category.category } : null,
            request: last ? {
                _id: last._id,
                status: last.status,
                to: last.to ? { _id: last.to._id, category: last.to.category } : null,
                reason: last.reason || null,
                admin_note: last.adminNote || null,
                created_at: last.createdAt,
                reviewed_at: last.reviewedAt || null
            } : null
        }
    });
});

/** POST /api/users/category-request  body: { category_id, reason? } */
module.exports.createCategoryRequest = asyncHandler(async (req, res) => {
    if (!onlyStudent(req, res)) return;

    const { category_id } = req.body;
    if (!mongoose.isValidObjectId(category_id)) {
        return res.status(400).json({ status: 'error', message: 'اختر الفئة المطلوبة' });
    }

    const profile = await StudentProfile.findOne({ user: req.user.id });
    if (!profile) {
        return res.status(404).json({ status: 'error', message: 'ملف الطالب غير موجود' });
    }
    if (!profile.is_verified) {
        return res.status(403).json({ status: 'error', message: 'وثّق حسابك أولاً، وبعدها تحدد الإدارة فئتك' });
    }

    const to = await Category.findById(category_id);
    if (!to) {
        return res.status(404).json({ status: 'error', message: 'الفئة غير موجودة' });
    }
    if (profile.category && String(profile.category) === String(to._id)) {
        return res.status(400).json({ status: 'error', message: 'هذه هي فئتك الحالية' });
    }

    if (await CategoryChangeRequest.exists({ student: req.user.id, status: 'pending' })) {
        return res.status(409).json({ status: 'error', message: 'لديك طلب تغيير فئة قيد المراجعة بالفعل' });
    }

    const active = await InProcess_request.countDocuments({ student: req.user.id });
    if (active > 0) {
        return res.status(400).json({
            status: 'error',
            message: `لا يمكنك طلب تغيير الفئة وعندك ${active} حالة قيد المعالجة. أنهِها أولاً أو تواصل مع الإدارة.`
        });
    }

    try {
        await CategoryChangeRequest.create({
            student: req.user.id,
            from: profile.category || null,
            to: to._id,
            reason: clean(req.body.reason) || undefined
        });
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json({ status: 'error', message: 'لديك طلب تغيير فئة قيد المراجعة بالفعل' });
        }
        throw err;
    }

    const admins = await User.find({ isAdmin: true }).select('_id').lean();
    admins.forEach((a) => notifyUser(a._id, 'طلب تغيير فئة', `${fullName(profile)} يطلب الانتقال إلى فئة (${to.category})`));

    res.status(201).json({ status: 'success', message: 'تم إرسال طلبك، بانتظار موافقة الإدارة' });
});

/** POST /api/users/category-request/cancel — إلغاء طلبي المعلّق */
module.exports.cancelCategoryRequest = asyncHandler(async (req, res) => {
    if (!onlyStudent(req, res)) return;

    const r = await CategoryChangeRequest.findOneAndDelete({ student: req.user.id, status: 'pending' });
    if (!r) {
        return res.status(404).json({ status: 'error', message: 'لا يوجد طلب معلّق لإلغائه' });
    }
    res.status(200).json({ status: 'success', message: 'تم إلغاء الطلب' });
});

// ------------------------------------------------------------
// الأدمن
// ------------------------------------------------------------

/** GET /api/admin/category-requests?status=pending|approved|rejected */
module.exports.listCategoryRequests = asyncHandler(async (req, res) => {
    if (!onlyAdmin(req, res)) return;

    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const reqs = await CategoryChangeRequest.find({ status })
        .sort({ createdAt: -1 }).limit(100)
        .populate('from', 'category').populate('to', 'category').lean();

    const ids = reqs.map((r) => r.student);
    const [profiles, counts] = await Promise.all([
        StudentProfile.find({ user: { $in: ids } }).select('user first_name father_name last_name university_number').lean(),
        InProcess_request.aggregate([
            { $match: { student: { $in: ids } } },
            { $group: { _id: '$student', n: { $sum: 1 } } }
        ])
    ]);
    const profileOf = Object.fromEntries(profiles.map((p) => [String(p.user), p]));
    const casesOf = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));

    res.status(200).json({
        status: 'success',
        count: reqs.length,
        data: reqs.map((r) => ({
            _id: r._id,
            status: r.status,
            student_id: r.student,
            student_name: fullName(profileOf[String(r.student)]),
            university_number: profileOf[String(r.student)]?.university_number || null,
            from: r.from ? r.from.category : null,
            to: r.to ? r.to.category : null,
            reason: r.reason || null,
            admin_note: r.adminNote || null,
            active_cases: casesOf[String(r.student)] || 0,
            created_at: r.createdAt,
            reviewed_at: r.reviewedAt || null
        }))
    });
});

/** PUT /api/admin/category-requests/:id/approve  body: { force?: bool, note?: String } */
module.exports.approveCategoryRequest = asyncHandler(async (req, res) => {
    if (!onlyAdmin(req, res)) return;
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ status: 'error', message: 'معرّف الطلب غير صحيح' });
    }

    const r = await CategoryChangeRequest.findById(req.params.id);
    if (!r) return res.status(404).json({ status: 'error', message: 'الطلب غير موجود' });
    if (r.status !== 'pending') {
        return res.status(409).json({ status: 'error', message: 'تمت مراجعة هذا الطلب مسبقاً' });
    }

    const profile = await StudentProfile.findOne({ user: r.student });
    const to = await Category.findById(r.to);
    if (!profile || !to) {
        return res.status(404).json({ status: 'error', message: 'الطالب أو الفئة المطلوبة غير موجودة' });
    }

    // الطالب قد يكون قبل حالات بعد إرسال الطلب: نتحقق وقت الموافقة وليس وقت الإرسال
    const activeCount = await InProcess_request.countDocuments({ student: r.student });
    if (activeCount > 0 && !isTrue(req.body.force)) {
        return res.status(409).json({
            status: 'error',
            code: 'ACTIVE_CASES',
            active_cases: activeCount,
            message: `الطالب عنده ${activeCount} حالة قيد المعالجة. الموافقة ستفك ارتباط مشرفيها ليختار الطالب بدلاً منهم.`
        });
    }

    profile.category = to._id;
    await profile.save();

    if (activeCount > 0) {
        await InProcess_request.updateMany({ student: r.student }, { $set: { overseer: null } });
    }

    r.status = 'approved';
    r.reviewedBy = req.user.id;
    r.reviewedAt = new Date();
    r.adminNote = clean(req.body.note) || undefined;
    await r.save();

    notifyUser(
        r.student,
        'تمت الموافقة على تغيير فئتك',
        `فئتك الجديدة: ${to.category}${activeCount ? '. اختر مشرفاً جديداً لحالاتك الجارية من تفاصيل كل حالة.' : ''}`
    );

    res.status(200).json({
        status: 'success',
        message: 'تمت الموافقة وتغيير فئة الطالب',
        data: { unassigned_cases: activeCount }
    });
});

/** PUT /api/admin/category-requests/:id/reject  body: { note } */
module.exports.rejectCategoryRequest = asyncHandler(async (req, res) => {
    if (!onlyAdmin(req, res)) return;
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ status: 'error', message: 'معرّف الطلب غير صحيح' });
    }

    const note = clean(req.body.note);
    if (note.length < 3) {
        return res.status(400).json({ status: 'error', message: 'اكتب سبب الرفض (3 أحرف على الأقل)' });
    }

    const r = await CategoryChangeRequest.findById(req.params.id);
    if (!r) return res.status(404).json({ status: 'error', message: 'الطلب غير موجود' });
    if (r.status !== 'pending') {
        return res.status(409).json({ status: 'error', message: 'تمت مراجعة هذا الطلب مسبقاً' });
    }

    r.status = 'rejected';
    r.reviewedBy = req.user.id;
    r.reviewedAt = new Date();
    r.adminNote = note;
    await r.save();

    notifyUser(r.student, 'تم رفض طلب تغيير الفئة', `السبب: ${note}`);

    res.status(200).json({ status: 'success', message: 'تم رفض الطلب' });
});
