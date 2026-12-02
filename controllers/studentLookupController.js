const asyncHandler = require('express-async-handler');
const StudentProfile = require('../models/Student_profile');

module.exports.lookupStudent = asyncHandler(async (req, res) => {
    if (req.user.role !== 'patient') {
        return res.status(403).json({ status: 'error', message: 'هذه الخدمة للمرضى فقط' });
    }

    const number = String(req.params.number || '').trim();
    const student = number
        ? await StudentProfile.findOne({ university_number: number })
            .select('first_name father_name last_name university_number')
        : null;

    if (!student) {
        return res.status(404).json({
            status: 'error',
            message: 'لا يوجد طالب بهذا الرقم الجامعي'
        });
    }

    res.status(200).json({
        status: 'success',
        data: {
            university_number: student.university_number,
            full_name: [student.first_name, student.father_name, student.last_name]
                .filter(Boolean)
                .join(' ')
        }
    });
});