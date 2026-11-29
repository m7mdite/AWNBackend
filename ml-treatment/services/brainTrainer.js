// ml-treatment/services/brainTrainer.js
// تدريب وتقييم شبكة عصبونية (brain.js) لتوقع نوع المعالجة. دوال نقية بدون قاعدة بيانات (سهلة الاختبار).
const brain = require('brainjs');
const { encodeRecord, continuousIndexes } = require('../../ml/lib/featureEncoder');
const { stratifiedFolds, fitScaler, applyScaler, classificationMetrics } = require('../../ml/lib/stats');
const { assessReliability } = require('../../ml/lib/reliability');

const MIN_PER_CLASS = 3;     // أقل عدد عينات لنوع معالجة حتى يدخل التدريب
const MIN_IMAGES = 20;       // أقل عدد صور للسماح بوضع الصور

const defaultConfig = { iterations: 3000, errorThresh: 0.005, learningRate: 0.3, hiddenLayers: null };

function netOptions(config, inputSize) {
    const hidden = config.hiddenLayers && config.hiddenLayers.length
        ? config.hiddenLayers
        : [Math.max(8, Math.round(inputSize * 1.3)), Math.max(4, Math.round(inputSize * 0.7))];
    return { hiddenLayers: hidden, activation: 'sigmoid', learningRate: config.learningRate };
}

function trainNet(rows, classes, config) {
    const inputSize = rows[0].x.length;
    const net = new brain.NeuralNetwork(netOptions(config, inputSize));
    const data = rows.map((r) => ({
        input: r.x,
        output: classes.map((c) => (String(c) === String(r.y) ? 1 : 0))
    }));
    const stats = net.train(data, {
        iterations: config.iterations,
        errorThresh: config.errorThresh,
        timeout: 5 * 60 * 1000
    });
    return { net, stats };
}

/** يتأكد أن الأوزان كلها أرقام صالحة (قبل: حُفظت أوزان NaN كـ null وصار التنبؤ NaN). */
function assertFinite(net) {
    const j = net.toJSON();
    const bad = (v) => v === null || v === undefined || !Number.isFinite(v);
    for (const layer of j.layers.slice(1)) {
        for (const k of Object.keys(layer)) {
            if (bad(layer[k].bias)) throw new Error('فشل التدريب: ظهرت قيم غير صالحة (NaN) بالأوزان');
            for (const w of Object.values(layer[k].weights)) {
                if (bad(w)) throw new Error('فشل التدريب: ظهرت قيم غير صالحة (NaN) بالأوزان');
            }
        }
    }
    return j;
}

function probaOf(net, vec) {
    const out = net.run(vec);
    const arr = Array.isArray(out) ? out : Array.from(out);
    if (arr.some((v) => !Number.isFinite(v))) throw new Error('مخرجات الشبكة غير صالحة (NaN)');
    const sum = arr.reduce((a, b) => a + b, 0) || 1;
    return arr.map((v) => v / sum); // تطبيع إلى توزيع احتمالي مجموعه 1
}

/**
 * records: [{ features, label: معرّف نوع المعالجة, image: number[]|null }]
 * يرجع { model, meta } أو يرمي Error برسالة عربية واضحة.
 */
function trainCaseType(records, { config = {}, useImages = false, seed = 42, log = () => {} } = {}) {
    const cfg = { ...defaultConfig, ...config };

    const labeled = records.filter((r) => r.label && String(r.label).trim() !== '');
    const counts = new Map();
    labeled.forEach((r) => counts.set(String(r.label), (counts.get(String(r.label)) || 0) + 1));

    const eligible = [...counts.entries()].filter(([, c]) => c >= MIN_PER_CLASS).map(([l]) => l).sort();
    const excluded = [...counts.entries()].filter(([, c]) => c < MIN_PER_CLASS);
    log(`أنواع المعالجة: ${counts.size} (مؤهلة للتدريب: ${eligible.length})`);
    if (excluded.length) log(`أنواع مستبعدة لقلة العينات (<${MIN_PER_CLASS}): ${excluded.map(([l, c]) => `${l}:${c}`).join(', ')}`);

    if (eligible.length < 2) {
        throw new Error(
            `لا يمكن تدريب موديل تصنيف: يلزم نوعا معالجة مختلفان على الأقل، لكل منهما ${MIN_PER_CLASS} حالات منتهية على الأقل. ` +
            `الموجود حالياً: ${eligible.length} نوع مؤهل من أصل ${counts.size}.`
        );
    }

    // ميزات الصور (اختيارية)
    let imageDim = 0;
    let imageMean = null;
    if (useImages) {
        const withImg = labeled.filter((r) => Array.isArray(r.image) && r.image.length);
        if (withImg.length < MIN_IMAGES) {
            throw new Error(`عدد الصور المتاحة (${withImg.length}) أقل من الحد الأدنى للتدريب بالصور (${MIN_IMAGES}). درّب بدون صور أو اجمع صوراً أكثر.`);
        }
        imageDim = withImg[0].image.length;
        imageMean = Array.from({ length: imageDim }, (_, j) => withImg.reduce((a, r) => a + r.image[j], 0) / withImg.length);
        log(`وضع الصور: ${withImg.length} صورة من ${labeled.length} حالة (البقية تُملأ بمتوسط الصور)`);
    }

    // ترميز + حذف المكرر
    let names = null;
    const seen = new Set();
    const rows = [];
    let duplicatesRemoved = 0;
    labeled.filter((r) => eligible.includes(String(r.label))).forEach((r) => {
        const enc = encodeRecord(r.features);
        names = enc.names;
        const img = useImages ? (Array.isArray(r.image) && r.image.length ? r.image : imageMean) : [];
        const x = [...enc.vector, ...img];
        const key = `${x.join('|')}#${r.label}`;
        if (seen.has(key)) { duplicatesRemoved += 1; return; }
        seen.add(key);
        rows.push({ x, y: String(r.label) });
    });
    const featureNames = useImages ? [...names, ...Array.from({ length: imageDim }, (_, i) => `img${i}`)] : names;

    const classes = eligible;
    const cont = continuousIndexes(featureNames); // أعمدة الصور (0..1) لا تُطبَّع
    const classCounts = classes.map((c) => ({ label: c, count: rows.filter((r) => r.y === c).length }));
    const minClass = Math.min(...classCounts.map((c) => c.count));
    log(`السجلات بعد حذف المكرر: ${rows.length} | الأصغر فئة: ${minClass} | مكرر محذوف: ${duplicatesRemoved}`);

    if (minClass < MIN_PER_CLASS) {
        throw new Error(`بعد حذف المكرر صار عدد عينات أحد الأنواع ${minClass} فقط (المطلوب ${MIN_PER_CLASS}).`);
    }

    // تحقق متقاطع طبقي
    const k = Math.max(2, Math.min(5, minClass));
    const folds = stratifiedFolds(rows.map((r) => r.y), k, seed);
    log(`تحقق متقاطع طبقي: ${k} طيات`);
    const yTrue = [];
    const yPred = [];
    for (let f = 0; f < k; f++) {
        const testIdx = new Set(folds[f]);
        const train = rows.filter((_, i) => !testIdx.has(i));
        if (!train.length || !folds[f].length) continue;
        const scaler = fitScaler(train.map((r) => r.x), cont);
        const { net } = trainNet(train.map((r) => ({ x: applyScaler(r.x, scaler), y: r.y })), classes, cfg);
        folds[f].forEach((i) => {
            const p = probaOf(net, applyScaler(rows[i].x, scaler));
            let b = 0;
            p.forEach((v, j) => { if (v > p[b]) b = j; });
            yTrue.push(rows[i].y);
            yPred.push(classes[b]);
        });
        log(`الطية ${f + 1}/${k} اكتملت`);
    }
    const m = classificationMetrics(yTrue, yPred, classes);
    log(`التقييم: دقة=${(m.accuracy * 100).toFixed(1)}% | دقة متوازنة=${(m.balancedAccuracy * 100).toFixed(1)}%`);

    // النموذج النهائي
    const scaler = fitScaler(rows.map((r) => r.x), cont);
    const { net, stats } = trainNet(rows.map((r) => ({ x: applyScaler(r.x, scaler), y: r.y })), classes, cfg);
    const netJson = assertFinite(net);

    const meta = {
        kind: 'case_type',
        samples: rows.length,
        duplicatesRemoved,
        classCounts,
        classes,
        excludedClasses: excluded.map(([label, count]) => ({ label, count })),
        accuracy: m.accuracy,
        balancedAccuracy: m.balancedAccuracy,
        baselineAccuracy: Math.max(...classCounts.map((c) => c.count)) / rows.length,
        perClass: m.perClass,
        confusion: m.confusion,
        cvFolds: k,
        imageMode: useImages,
        iterations: stats.iterations,
        finalError: stats.error,
        featureNames,
        trainedAt: new Date().toISOString()
    };
    meta.reliability = assessReliability(meta, { minSamples: 60, minPerClass: 15, minBalancedAccuracy: 0.7 });
    if (useImages) meta.reliability.reasons.push('وضع الصور يحتاج مئات الصور ليفيد؛ مع عدد قليل قد يضر الدقة');

    return {
        model: { classes, scaler, featureNames, imageMode: useImages, imageDim, imageMean, net: netJson },
        meta
    };
}

/** يعيد بناء الشبكة من JSON المحفوظ. */
function restoreNet(model) {
    const net = new brain.NeuralNetwork();
    net.fromJSON(model.net);
    return net;
}

/** تنبؤ: يرجع احتمالات كل الأنواع مرتبة بنفس ترتيب model.classes. */
function predictCaseType(model, net, features, imageVec = null) {
    const enc = encodeRecord(features);
    let x = enc.vector;
    if (model.imageMode) x = [...x, ...(imageVec && imageVec.length === model.imageDim ? imageVec : model.imageMean)];
    const p = probaOf(net, applyScaler(x, model.scaler));
    let b = 0;
    p.forEach((v, i) => { if (v > p[b]) b = i; });
    return { probabilities: p, bestIndex: b, best: model.classes[b], imageUsed: !!(model.imageMode && imageVec && imageVec.length === model.imageDim) };
}

module.exports = { trainCaseType, restoreNet, predictCaseType, MIN_PER_CLASS };
