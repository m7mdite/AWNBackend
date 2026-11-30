// طلبات تغيير فئة الطالب (يوافق عليها الأدمن)
const mongoose = require('mongoose');

const categoryChangeRequestSchema = new mongoose.Schema({
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    reason: { type: String, maxlength: 300 },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    adminNote: { type: String, maxlength: 300 }
}, { timestamps: true });

// طلب واحد قيد المراجعة فقط لكل طالب (حتى لو ضغط الزر مرتين بنفس اللحظة)
categoryChangeRequestSchema.index(
    { student: 1 },
    { unique: true, partialFilterExpression: { status: 'pending' } }
);
categoryChangeRequestSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('CategoryChangeRequest', categoryChangeRequestSchema);
