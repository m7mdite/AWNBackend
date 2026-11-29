// ml-treatment/services/dataService.js
// جلب سجلات تدريب موديل نوع المعالجة من الحالات المنتهية (finished_requests).
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const { createObjectCsvWriter } = require('csv-writer');
const ImageService = require('./imageService');

const ROOT = path.join(__dirname, '../../');

class TreatmentDataService {
    constructor() {
        this.textDataPath = path.join(__dirname, '../data/processed/text_features.csv');
        this.metadataPath = path.join(__dirname, '../data/metadata/version.json');
    }

    async _connect() {
        if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 30000, socketTimeoutMS: 45000 });
        }
        return mongoose.connection.db;
    }

    async getTotalRecordsCount() {
        try {
            const db = await this._connect();
            return await db.collection('finished_requests').countDocuments();
        } catch (_) {
            return 0;
        }
    }

    /** ملخص البيانات المتاحة: عدد الحالات المنتهية لكل نوع معالجة (label = معرّف النوع). */
    async summary() {
        const db = await this._connect();
        const rows = await db.collection('finished_requests')
            .aggregate([{ $group: { _id: '$case_type', count: { $sum: 1 } } }]).toArray();
        const classes = rows.filter((r) => r._id).map((r) => ({ label: String(r._id), count: r.count }));
        return { total: classes.reduce((a, c) => a + c.count, 0), classes };
    }

    _toFeatures(item) {
        const req = item.Requestion || item;
        return {
            age: req.age,
            gender: req.gender,
            pain_severity: req.pain_severity,
            pain_time: req.pain_time,
            tooth_location: req.tooth_location,
            is_pregnant: req.is_pregnant,
            previous_treatment: req.previous_treatment,
            medicines: req.medicines,
            chronic_diseases: req.chronic_diseases,
            notes: req.notes
        };
    }

    // صورة السن قبل المعالجة: الأحدث photos.before ثم صورة المريض الأصلية
    _imagePath(item) {
        const candidates = [item.photos?.before?.url, item.Requestion?.photo?.url].filter(Boolean);
        for (const url of candidates) {
            const p = path.join(ROOT, String(url).replace(/^\/+/, ''));
            if (fs.existsSync(p)) return p;
        }
        return null;
    }

    /** [{ features, label: معرّف نوع المعالجة, image: number[]|null }] */
    async loadRecords({ withImages = false } = {}) {
        const db = await this._connect();
        const finished = await db.collection('finished_requests').find({}).toArray();
        const out = [];
        for (const item of finished) {
            let image = null;
            if (withImages) {
                const p = this._imagePath(item);
                if (p) {
                    try { image = await ImageService.fromFile(p); } catch (_) { image = null; }
                }
            }
            out.push({ features: this._toFeatures(item), label: item.case_type ? String(item.case_type) : '', image });
        }
        return out;
    }

    /** نسخة CSV مقروءة للتوثيق (التدريب لا يعتمد عليها). */
    async exportFromMongoDB() {
        try {
            const records = await this.loadRecords({ withImages: false });
            if (!records.length) return { success: false, message: 'No data found', error: 'لا توجد حالات منتهية' };

            const headers = ['age', 'gender', 'pain_severity', 'pain_time', 'tooth_location', 'is_pregnant',
                'previous_treatment', 'medicines', 'chronic_diseases', 'notes', 'case_type'];
            fs.mkdirSync(path.dirname(this.textDataPath), { recursive: true });
            await createObjectCsvWriter({ path: this.textDataPath, header: headers.map((h) => ({ id: h, title: h })) })
                .writeRecords(records.map((r) => ({ ...r.features, case_type: r.label })));

            const byClass = {};
            records.forEach((r) => { byClass[r.label] = (byClass[r.label] || 0) + 1; });
            fs.mkdirSync(path.dirname(this.metadataPath), { recursive: true });
            fs.writeFileSync(this.metadataPath, JSON.stringify({
                last_export: new Date().toISOString(),
                total_records: records.length,
                classes: byClass,
                version: Date.now()
            }, null, 2));

            return { success: true, totalRecords: records.length };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }
}

module.exports = new TreatmentDataService();
