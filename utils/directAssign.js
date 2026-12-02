const StudentProfile = require('../models/Student_profile');
const InProcess_request = require('../models/InProcess_request');
const { Pending_request } = require('../models/Pending_request');
const { Practial_lesson } = require('../models/Practical_lesson');
const { getBlockedUserIds } = require('./accountStatus');

const checkStudentEligibility = async (universityNumber, treatment) => {
    const number = String(universityNumber || '').trim();
    const student = number ? await StudentProfile.findOne({ university_number: number }) : null;

    if (!student) {
        return { ok: false, reason: 'لا يوجد طالب بهذا الرقم الجامعي' };
    }
    if (!student.is_verified) {
        return { ok: false, reason: 'حساب هذا الطالب غير موثّق' };
    }
    if ((await getBlockedUserIds([student.user])).size > 0) {
        return { ok: false, reason: 'هذا الطالب غير متاح حالياً' };
    }

    const lesson = student.category
        ? await Practial_lesson.findOne({ course: treatment.course, category: student.category })
        : null;
    if (!lesson) {
        return { ok: false, reason: 'هذه الحالة لا تندرج ضمن فئة الطالب' };
    }

    const existing = await InProcess_request.findOne({
        student: student.user,
        case_type: treatment._id
    });
    if (existing) {
        return {
            ok: false,
            reason: `لدى الطالب حالة من نوع (${treatment.case_type}) قيد المعالجة بالفعل`
        };
    }

    return { ok: true, student };
};

const createDirectCase = async ({ patientId, student, treatment, body, photo }) => {
    const draft = new Pending_request({
        ...body,
        user: patientId,
        case_type: treatment._id,
        photo
    });
    await draft.validate();

    const data = draft.toObject();
    delete data._id;
    delete data.user;
    delete data.case_type;
    delete data.createdAt;
    delete data.updatedAt;
    delete data.__v;

    const payload = {
        patient: patientId,
        student: student.user,
        Requestion: data,
        case_type: treatment._id,
        overseer: null,
        date_of_accepting: new Date()
    };

    if (data.photo && data.photo.url) {
        payload.photos = {
            before: {
                url: data.photo.url,
                uploaded_by: patientId,
                role: 'patient',
                uploaded_at: new Date()
            }
        };
    }

    return InProcess_request.create(payload);
};

module.exports = { checkStudentEligibility, createDirectCase };