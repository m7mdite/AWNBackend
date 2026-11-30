const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const { notifyUser } = require('../utils/notifyUser');
const { getBlockedUserIds } = require('../utils/accountStatus');
const StudentProfile = require('../models/Student_profile');
const { Verify_request } = require('../models/VerifyRequest');
const Course = require('../models/Course');
const { Practial_lesson } = require('../models/Practical_lesson');
const Treatment = require('../models/Treatment');
const socket = require('../socket/init');
const { Pending_request } = require('../models/Pending_request');
const { Overseer_profile } = require('../models/Overseer_profile');
const InProcess_request = require('../models/InProcess_request');
const { formatRequestResponse } = require('../utils/formatedRequests');
const { formateImageUrl } = require('../utils/formate');
// ============================================================
// 🎓 STUDENT CONTROLLER
// ============================================================

/**
 * @description Send request to verify account (only student)
 * @route POST /api/auth/verify
 * @access Private (Student only)
 */
module.exports.addVerifyRequest = asyncHandler(async (req, res) => {
    const studentProfile = await StudentProfile.findOne({ user: req.user.id });
    if (!studentProfile) {
        return res.status(404).json({
            status: 'error',
            message: 'ملف الطالب غير موجود'
        });
    }

    const discardUpload = () => {
        if (req.file) require('fs').unlink(req.file.path, () => {});
    };

    if (!req.file) {
        return res.status(400).json({ status: 'error', message: 'يرجى إرفاق صورة البطاقة الجامعية' });
    }
    if (studentProfile.is_verified) {
        discardUpload();
        return res.status(400).json({ status: 'error', message: 'حسابك موثّق بالفعل' });
    }

    const existingRequest = await Verify_request.findOne({ student_profile: studentProfile.id });
    if (existingRequest) {
        discardUpload();
        return res.status(409).json({
            status: 'error',
            message: 'لديك طلب توثيق قيد المراجعة بالفعل، بانتظار موافقة الأدمن'
        });
    }

    let request;
    try {
        request = await Verify_request.create({
            user: studentProfile.user,
            student_profile: studentProfile._id,
            document: `images/verify_requests/${req.file.filename}`
        });
    } catch (err) {
        discardUpload();
        // ضغطتين متزامنتين: الفهرس الفريد بقاعدة البيانات هو الحَكَم
        if (err.code === 11000) {
            return res.status(409).json({
                status: 'error',
                message: 'لديك طلب توثيق قيد المراجعة بالفعل، بانتظار موافقة الأدمن'
            });
        }
        throw err;
    }



    res.status(201).json({
        status: 'success',
        message: 'تم إنشاء طلب التوثيق بنجاح',
        data: request
    });
});

/**
 * @description Get overseers for a specific course based on student category
 * @route GET /api/request/course-overseers/:courseId
 * @access Private (Student only)
 */
module.exports.getCourseOverseers = asyncHandler(async (req, res) => {
    const studentProfile = await StudentProfile.findOne({ user: req.user.id });
    if (!studentProfile) {
        return res.status(404).json({
            status: 'error',
            message: 'ملف الطالب غير موجود'
        });
    }

    const lesson = await Practial_lesson.findOne({
        category: studentProfile.category,
        course: req.params.id
    });

    if (!lesson) {
        return res.status(404).json({
            status: 'error',
            message: 'لم يتم تعيين موعد لفئتك بعد في هذه المادة'
        });
    }

    const course = await Course.findById(lesson.course);
    console.log(lesson.overseers);
    // نخفي المشرفين الموقوفين/المحظورين من قائمة الاختيار
    const blocked = await getBlockedUserIds(lesson.overseers);
    const availableIds = lesson.overseers.filter((o) => !blocked.has(String(o)));

    const overseers = await Overseer_profile.find({
        user: { $in: availableIds }
    }).select('first_name father_name last_name user profile_photo');

    overseers.map(overseer => {
        if (overseer.profile_photo && overseer.profile_photo.url) {
            overseer.profile_photo.url = formateImageUrl(overseer.profile_photo.url);
        }
    });

    res.status(200).json({
        status: 'success',
        message: `المشرفين المسؤولين عن فئتك في مادة ${course?.course_name || ''}`,
        data: overseers
    });
});

/**
 * @description Show all pending requests
 * @route GET /api/request
 * @access Private (Student or Admin)
 */
module.exports.showAllRequests = asyncHandler(async (req, res) => {
    const userRole = req.user.role
    let requests
    let message;
    const isAdmin = req.user.isAdmin
    if (userRole == 'student' || isAdmin) {
        requests = await Pending_request.find()
            .populate({
                path: 'case_type',
                select: '_id case_type course',
                populate: { path: 'course', select: '_id course_name' }
            })
            .populate({
                path: 'user',
                model: 'Patient_profile',
                foreignField: 'user',
                localField: 'user',
                // user = معرّف المريض (يلزم الأدمن لفتح ملفه الشخصي)
                select: '-_id user first_name father_name last_name'
            });
        message = 'هذه هي جميع الطلبات الخاصة بالمرضى'
    }
    else if (userRole == 'patient') {
        requests = await Pending_request.find({ user: req.user.id })
            .populate('case_type', '_id case_type');
        message = 'أنت مريض ...يمكنك رؤية طلباتك فقط '
    }
    console.log(requests)
    const formattedRequests = requests.map((item) => {
        const formatted = formatRequestResponse(req, item);
        // اسم المريض يظهر للأدمن فقط (الطالب لا يرى هوية المريض قبل قبول الحالة)
        if (isAdmin && item.user && item.user.first_name !== undefined) {
            formatted.patient = {
                user: item.user.user ? String(item.user.user) : null,
                first_name: item.user.first_name,
                father_name: item.user.father_name,
                last_name: item.user.last_name
            };
        }
        return formatted;
    })

    res.status(200).json({
        status: 'success',
        message: message,
        count: formattedRequests.length,
        data: formattedRequests
    });
});

/**
 * @description Accept request and assign overseer
 * @route POST /api/request/accept/:id/:overseerId
 * @access Private (Student only)
 */
module.exports.acceptRequest = asyncHandler(async (req, res) => {
    const { id, overseer: overseerId } = req.params;
    const studentId = req.user.id;

    if (req.user.role !== 'student') {
        return res.status(403).json({
            status: 'error',
            message: 'غير مسموح، هذه الخدمة للطلاب فقط'
        });
    }

    const student = await StudentProfile.findOne({ user: studentId });
    if (!student) {
        return res.status(404).json({
            status: 'error',
            message: 'ملف الطالب غير موجود'
        });
    }

    const request = await Pending_request.findById(id);
    if (!request) {
        return res.status(404).json({
            status: 'error',
            message: 'الطلب غير موجود أو تم قبوله مسبقاً'
        });
    }

    const existingProcess = await InProcess_request.findOne({
        student: studentId,
        case_type: request.case_type
    });

    if (existingProcess) {
        const treatment = await Treatment.findById(request.case_type);
        return res.status(400).json({
            status: 'error',
            message: `لديك حالة من نوع (${treatment?.case_type}) قيد التنفيذ حالياً`
        });
    }

    const treatment = await Treatment.findById(request.case_type);
    if (!treatment) {
        return res.status(404).json({
            status: 'error',
            message: 'نوع المعالجة غير موجود'
        });
    }

    const lesson = await Practial_lesson.findOne({
        course: treatment.course,
        category: student.category
    });

    if (!lesson || !lesson.overseers.includes(overseerId)) {
        return res.status(400).json({
            status: 'error',
            message: 'المشرف الذي اخترته غير مسؤول عن فئتك'
        });
    }

    // لا يمكن اختيار مشرف موقوف أو محظور
    if ((await getBlockedUserIds([overseerId])).size > 0) {
        return res.status(400).json({
            status: 'error',
            message: 'هذا المشرف غير متاح حالياً، اختر مشرفاً آخر'
        });
    }

    await Pending_request.findByIdAndDelete(id);

    const requestData = request.toObject();
    delete requestData._id;
    delete requestData.user;
    delete requestData.case_type;
    delete requestData.createdAt;
    delete requestData.updatedAt;
    delete requestData.__v;

    const inProcessData = {
        patient: request.user,
        student: studentId,
        Requestion: requestData,
        case_type: request.case_type,
        overseer: overseerId,
        date_of_accepting: new Date()
    };

    // صورة المريض الاختيارية تصير "صورة قبل المعالجة"
    if (requestData.photo?.url) {
        inProcessData.photos = {
            before: {
                url: requestData.photo.url,
                uploaded_by: request.user,
                role: 'patient',
                uploaded_at: request.createdAt || new Date()
            }
        };
    }

    const inProcess = await InProcess_request.create(inProcessData);

    const io = socket.getIO();
    if (io) {
        io.to(request.user.toString()).emit('requestAccepted', {
            message: `تم قبول حالتك من قبل الطالب ${student.first_name || ''} ${student.last_name || ''} يرجى الحضور إلى العيادة ${lesson.hall} في ${lesson.time}`,
            time: lesson.time,
            location: lesson.hall
        });

        io.to(overseerId).emit('requestAccepted', {
            message: `لقد اختارك الطالب ${student.first_name} ${student.last_name} لتكون مسؤولاً عن حالته ${treatment.case_type}`,
            data: inProcess
        });
    }

    res.status(200).json({
        status: 'success',
        message: 'تم قبول الطلب بنجاح وتم إشعار المريض والمشرف'
    });
});

/**
 * @description Reassign overseer to request after case type change
 * @route PUT /api/request/reassign-overseer/:id/:overseer
 * @access Private (Student only)
 */
module.exports.reassignOverseer = asyncHandler(async (req, res) => {
    const { id: requestId, overseer: overseerId } = req.params;
    const studentId = req.user.id;

    if (req.user.role !== 'student') {
        return res.status(403).json({
            status: 'error',
            message: 'غير مسموح، هذه الخدمة للطلاب فقط'
        });
    }

    if (!mongoose.isValidObjectId(requestId) || !mongoose.isValidObjectId(overseerId)) {
        return res.status(400).json({
            status: 'error',
            message: 'معرّف الطلب أو المشرف غير صحيح'
        });
    }

    const request = await InProcess_request.findOne({ _id: requestId, student: studentId });
    if (!request) {
        return res.status(404).json({
            status: 'error',
            message: 'الطلب غير موجود أو لا يخصك'
        });
    }

    if (request.overseer) {
        return res.status(400).json({
            status: 'error',
            message: 'هذا الطلب لديه مشرف بالفعل، لا يمكنك تعيين مشرف جديد'
        });
    }

    // المشرف لازم يكون مسؤولاً عن فئة الطالب في مقرر نوع الحالة الحالي (بعد التغيير)
    const student = await StudentProfile.findOne({ user: studentId });
    const treatment = await Treatment.findById(request.case_type);
    if (!student || !treatment) {
        return res.status(404).json({
            status: 'error',
            message: 'تعذر تحديد مقرر هذه الحالة'
        });
    }

    const lesson = await Practial_lesson.findOne({
        course: treatment.course,
        category: student.category
    });
    if (!lesson || !lesson.overseers.some((o) => String(o) === String(overseerId))) {
        return res.status(400).json({
            status: 'error',
            message: 'المشرف الذي اخترته غير مسؤول عن فئتك في مقرر هذه الحالة'
        });
    }

    if ((await getBlockedUserIds([overseerId])).size > 0) {
        return res.status(400).json({
            status: 'error',
            message: 'هذا المشرف غير متاح حالياً، اختر مشرفاً آخر'
        });
    }

    request.overseer = overseerId;
    await request.save();

    notifyUser(
        overseerId,
        'حالة جديدة بانتظارك',
        `اختارك الطالب ${student.first_name || ''} ${student.last_name || ''} مشرفاً على حالة (${treatment.case_type})`
    );

    const overseerProfile = await Overseer_profile.findOne({ user: overseerId })
        .select('first_name father_name last_name')
        .lean();

    res.status(200).json({
        status: 'success',
        message: 'تم تعيين المشرف بنجاح، الحالة الآن قيد المراجعة',
        data: {
            overseer: overseerProfile
                ? {
                    first_name: overseerProfile.first_name,
                    father_name: overseerProfile.father_name,
                    last_name: overseerProfile.last_name
                }
                : null
        }
    });
});
