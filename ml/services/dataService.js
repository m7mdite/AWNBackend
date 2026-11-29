// ml/services/dataService.js
// جلب سجلات التدريب من MongoDB (حالات منتهية = مقبولة، حالات مرفوضة = مرفوضة).
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const { createObjectCsvWriter } = require('csv-writer');

class DataService {
    constructor() {
        this.rawDataPath = path.join(__dirname, '../data/raw/combined_data.csv');
        this.metadataPath = path.join(__dirname, '../data/metadata/version.json');
    }

    async _connect() {
        if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(process.env.MONGO_URI, {
                serverSelectionTimeoutMS: 30000,
                socketTimeoutMS: 45000
            });
        }
        return mongoose.connection.db;
    }

    /** عدد السجلات المتاحة للتدريب (منتهية + مرفوضة). */
    async getTotalRecordsCount() {
        try {
            const db = await this._connect();
            const [f, r] = await Promise.all([
                db.collection('finished_requests').countDocuments(),
                db.collection('rejected_requests').countDocuments()
            ]);
            return f + r;
        } catch (err) {
            console.error('Error getting total records:', err.message);
            return 0;
        }
    }

    /** ملخص البيانات المتاحة: عدد المقبولة والمرفوضة. */
    async summary() {
        const db = await this._connect();
        const [accepted, rejected] = await Promise.all([
            db.collection('finished_requests').countDocuments(),
            db.collection('rejected_requests').countDocuments()
        ]);
        return {
            total: accepted + rejected,
            classes: [{ label: 'مقبولة', count: accepted }, { label: 'مرفوضة', count: rejected }]
        };
    }

    // يستخرج الميزات من Requestion (ويدعم الشكل القديم more_details)
    _toFeatures(item) {
        const req = item.Requestion || item;
        const more = req.more_details || {};
        const pick = (k) => (req[k] !== undefined ? req[k] : more[k]);
        return {
            age: pick('age'),
            gender: pick('gender'),
            pain_severity: pick('pain_severity'),
            pain_time: pick('pain_time'),
            tooth_location: pick('tooth_location'),
            is_pregnant: pick('is_pregnant'),
            previous_treatment: pick('previous_treatment'),
            medicines: pick('medicines'),
            chronic_diseases: pick('chronic_diseases'),
            notes: pick('notes'),
            case_type: item.case_type ? String(item.case_type) : (req.case_type ? String(req.case_type) : '')
        };
    }

    /** [{ features, label }] label: 1 = مقبولة (منتهية)، 0 = مرفوضة. */
    async loadRecords() {
        const db = await this._connect();
        const finished = await db.collection('finished_requests').find({}).toArray();
        const rejected = await db.collection('rejected_requests').find({}).toArray();
        return [
            ...finished.map((i) => ({ features: this._toFeatures(i), label: 1 })),
            ...rejected.map((i) => ({ features: this._toFeatures(i), label: 0 }))
        ];
    }

    /** تصدير نسخة CSV مقروءة (للتوثيق والمراجعة فقط، التدريب لا يعتمد عليها). */
    async exportFromMongoDB() {
        try {
            const records = await this.loadRecords();
            if (!records.length) return { success: false, message: 'No data found', error: 'لا توجد بيانات' };

            const headers = ['age', 'gender', 'pain_severity', 'pain_time', 'tooth_location', 'is_pregnant',
                'previous_treatment', 'medicines', 'chronic_diseases', 'notes', 'case_type', 'status'];
            fs.mkdirSync(path.dirname(this.rawDataPath), { recursive: true });
            await createObjectCsvWriter({ path: this.rawDataPath, header: headers.map((h) => ({ id: h, title: h })) })
                .writeRecords(records.map((r) => ({ ...r.features, status: r.label })));

            const accepted = records.filter((r) => r.label === 1).length;
            fs.mkdirSync(path.dirname(this.metadataPath), { recursive: true });
            fs.writeFileSync(this.metadataPath, JSON.stringify({
                last_export: new Date().toISOString(),
                total_records: records.length,
                accepted_count: accepted,
                rejected_count: records.length - accepted,
                version: Date.now()
            }, null, 2));

            return { success: true, totalRecords: records.length };
        } catch (err) {
            console.error('❌ Export error:', err.message);
            return { success: false, error: err.message };
        }
    }

    // للتوافق مع سكربت npm run ml-preprocess: الترميز صار داخل التدريب نفسه
    async preprocessData() {
        const r = await this.exportFromMongoDB();
        return r.success ? { success: true, totalRecords: r.totalRecords } : r;
    }
}

module.exports = new DataService();
