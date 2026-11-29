// سجل عمليات تدريب الموديلات (من شغّل التدريب، متى، النتيجة)
const mongoose = require('mongoose');

const mlTrainingRunSchema = new mongoose.Schema({
    model: { type: String, enum: ['acceptance', 'case_type'], required: true },
    status: { type: String, enum: ['running', 'success', 'failed'], default: 'running' },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // null = تدريب تلقائي
    auto: { type: Boolean, default: false },
    options: { type: Object },
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date },
    result: { type: Object },   // { version, samples, accuracy, balancedAccuracy, reliability }
    error: { type: String },
    log: [String]
}, { timestamps: true });

mlTrainingRunSchema.index({ model: 1, startedAt: -1 });

module.exports = mongoose.model('MlTrainingRun', mlTrainingRunSchema);
