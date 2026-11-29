// ml/lib/stats.js
// أدوات إحصائية صغيرة: خلط بذرة ثابتة، تقسيم طبقي، تطبيع، ومقاييس التقييم.

function mulberry32(seed) {
    let a = seed | 0;
    return function () {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffle(arr, seed = 42) {
    const rnd = mulberry32(seed);
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

/** تقسيم طبقي إلى k طيات (كل فئة موزعة بالتساوي على الطيات). يرجع مصفوفة فهارس لكل طية. */
function stratifiedFolds(labels, k, seed = 42) {
    const byClass = new Map();
    labels.forEach((l, i) => {
        const key = String(l);
        if (!byClass.has(key)) byClass.set(key, []);
        byClass.get(key).push(i);
    });
    const folds = Array.from({ length: k }, () => []);
    let offset = 0;
    for (const idxs of byClass.values()) {
        shuffle(idxs, seed + offset).forEach((idx, j) => folds[(j + offset) % k].push(idx));
        offset += 1;
    }
    return folds;
}

/** z-score على أعمدة محددة فقط. */
function fitScaler(rows, cols) {
    const means = {};
    const stds = {};
    cols.forEach((c) => {
        const vals = rows.map((r) => r[c]);
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
        means[c] = mean;
        stds[c] = Math.sqrt(variance) || 1;
    });
    return { cols, means, stds };
}

function applyScaler(vec, scaler) {
    const out = [...vec];
    scaler.cols.forEach((c) => {
        out[c] = (vec[c] - scaler.means[c]) / scaler.stds[c];
    });
    return out;
}

/** مقاييس تصنيف متعدد الفئات. classes = قائمة التسميات بالترتيب. */
function classificationMetrics(yTrue, yPred, classes) {
    const idx = new Map(classes.map((c, i) => [String(c), i]));
    const n = classes.length;
    const confusion = Array.from({ length: n }, () => Array(n).fill(0)); // [حقيقي][متوقع]
    let correct = 0;
    yTrue.forEach((t, i) => {
        const a = idx.get(String(t));
        const b = idx.get(String(yPred[i]));
        if (a !== undefined && b !== undefined) confusion[a][b] += 1;
        if (String(t) === String(yPred[i])) correct += 1;
    });

    const perClass = classes.map((label, c) => {
        const tp = confusion[c][c];
        const support = confusion[c].reduce((x, y) => x + y, 0);
        const predicted = confusion.reduce((x, row) => x + row[c], 0);
        const precision = predicted ? tp / predicted : 0;
        const recall = support ? tp / support : 0;
        const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
        return { label, support, precision, recall, f1 };
    });

    const withSupport = perClass.filter((p) => p.support > 0);
    return {
        accuracy: yTrue.length ? correct / yTrue.length : 0,
        balancedAccuracy: withSupport.length ? withSupport.reduce((a, p) => a + p.recall, 0) / withSupport.length : 0,
        perClass,
        confusion
    };
}

module.exports = { mulberry32, shuffle, stratifiedFolds, fitScaler, applyScaler, classificationMetrics };
