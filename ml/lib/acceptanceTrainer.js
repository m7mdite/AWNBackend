// ml/lib/acceptanceTrainer.js
// تدريب موديل "احتمال نجاح المعالجة" (KNN) على سجلات خام. دالة نقية بدون قاعدة بيانات (سهلة الاختبار).
const { encodeRecord, continuousIndexes } = require('./featureEncoder');
const { stratifiedFolds, fitScaler, applyScaler, classificationMetrics } = require('./stats');
const { knnPredict } = require('./knn');
const { assessReliability } = require('./reliability');

const K_CANDIDATES = [1, 3, 5, 7, 9, 11];
const MIN_TOTAL = 10;
const MIN_PER_CLASS = 3;

/**
 * records: [{ features: {age, gender, ..., case_type}, label: 0|1 }]
 * يرجع { model, meta } أو يرمي Error برسالة عربية واضحة.
 */
function trainAcceptance(records, { seed = 42, log = () => {} } = {}) {
    // 1) ترميز + حذف التكرار الحرفي (التكرار يضخّم الدقة لأن نفس الصف يظهر بالتدريب والاختبار)
    const caseTypes = [...new Set(records.map((r) => String(r.features.case_type ?? '')).filter(Boolean))].sort();
    let names = null;
    const seen = new Set();
    const rows = [];
    let duplicatesRemoved = 0;

    records.forEach((r) => {
        const enc = encodeRecord(r.features, { caseTypes });
        names = enc.names;
        const key = `${enc.vector.join('|')}#${r.label}`;
        if (seen.has(key)) {
            duplicatesRemoved += 1;
            return;
        }
        seen.add(key);
        rows.push({ x: enc.vector, y: Number(r.label) === 1 ? 1 : 0 });
    });

    const n1 = rows.filter((r) => r.y === 1).length;
    const n0 = rows.length - n1;
    log(`السجلات بعد حذف المكرر: ${rows.length} (مقبولة ${n1} / مرفوضة ${n0}) - مكرر محذوف: ${duplicatesRemoved}`);

    if (rows.length < MIN_TOTAL || n1 < MIN_PER_CLASS || n0 < MIN_PER_CLASS) {
        throw new Error(
            `بيانات غير كافية للتدريب: ${rows.length} سجل غير مكرر (مقبولة ${n1}، مرفوضة ${n0}). ` +
            `المطلوب ${MIN_TOTAL} سجل على الأقل وبكل فئة ${MIN_PER_CLASS} على الأقل.`
        );
    }

    const classes = [0, 1];
    const cont = continuousIndexes(names);
    const y = rows.map((r) => r.y);
    const k = Math.min(5, n1, n0);
    const folds = stratifiedFolds(y, k, seed);
    log(`تحقق متقاطع طبقي: ${k} طيات`);

    // 2) اختيار K بالتحقق المتقاطع (التطبيع يُحسب داخل كل طية لتجنب تسرب بيانات الاختبار)
    let best = null;
    for (const K of K_CANDIDATES) {
        const yTrue = [];
        const yPred = [];
        for (let f = 0; f < k; f++) {
            const testIdx = new Set(folds[f]);
            const train = rows.filter((_, i) => !testIdx.has(i));
            const scaler = fitScaler(train.map((r) => r.x), cont);
            const Xtr = train.map((r) => applyScaler(r.x, scaler));
            const ytr = train.map((r) => r.y);
            if (K > Xtr.length) continue;
            folds[f].forEach((i) => {
                const out = knnPredict(Xtr, ytr, classes, applyScaler(rows[i].x, scaler), K);
                yTrue.push(rows[i].y);
                yPred.push(out.label);
            });
        }
        if (!yTrue.length) continue;
        const m = classificationMetrics(yTrue, yPred, classes);
        log(`K=${K}: دقة=${(m.accuracy * 100).toFixed(1)}% | دقة متوازنة=${(m.balancedAccuracy * 100).toFixed(1)}%`);
        // الأفضل بالدقة المتوازنة؛ وعند التعادل نفضّل K الأكبر (أكثر استقراراً)
        if (!best || m.balancedAccuracy >= best.metrics.balancedAccuracy) best = { K, metrics: m };
    }
    if (!best) throw new Error('تعذر تقييم أي قيمة K');

    // 3) النموذج النهائي على كل البيانات
    const scaler = fitScaler(rows.map((r) => r.x), cont);
    const X = rows.map((r) => applyScaler(r.x, scaler));

    // عتبة "الحالة بعيدة عن كل ما تدرّب عليه": 3 أضعاف وسيط أقرب-جار داخل بيانات التدريب
    const nn = X.map((v, i) => {
        let min = Infinity;
        X.forEach((w, j) => {
            if (i === j) return;
            let s = 0;
            for (let t = 0; t < v.length; t++) s += (v[t] - w[t]) ** 2;
            min = Math.min(min, Math.sqrt(s));
        });
        return min;
    }).sort((a, b) => a - b);
    const medianNN = nn[Math.floor(nn.length / 2)] || 1;

    const classCounts = [{ label: '1', count: n1 }, { label: '0', count: n0 }];
    const meta = {
        kind: 'acceptance',
        bestK: best.K,
        samples: rows.length,
        duplicatesRemoved,
        classCounts,
        accuracy: best.metrics.accuracy,
        balancedAccuracy: best.metrics.balancedAccuracy,
        perClass: best.metrics.perClass.map((p) => ({ ...p, label: p.label === 1 ? 'مقبولة' : 'مرفوضة' })),
        confusion: best.metrics.confusion,
        cvFolds: k,
        baselineAccuracy: Math.max(n0, n1) / rows.length, // دقة "التخمين" بالفئة الأكثر شيوعاً
        featureNames: names,
        caseTypes,
        farDistance: medianNN * 3,
        trainedAt: new Date().toISOString()
    };
    meta.reliability = assessReliability(meta);

    return { model: { X, y, classes, scaler, bestK: best.K, featureNames: names, caseTypes, farDistance: meta.farDistance }, meta };
}

/** تنبؤ بحالة جديدة من موديل محفوظ. */
function predictAcceptance(model, features) {
    const enc = encodeRecord(features, { caseTypes: model.caseTypes });
    const vec = applyScaler(enc.vector, model.scaler);
    const out = knnPredict(model.X, model.y, model.classes, vec, model.bestK);
    const p1 = out.proba[model.classes.indexOf(1)];
    const label = p1 >= 0.5 ? 1 : 0;
    const confidence = label === 1 ? p1 : 1 - p1;
    const unknownType = !!features.case_type && !model.caseTypes.includes(String(features.case_type));
    return {
        label,
        confidence,
        farFromTraining: out.nearestDistance > model.farDistance,
        unknownType
    };
}

module.exports = { trainAcceptance, predictAcceptance };
