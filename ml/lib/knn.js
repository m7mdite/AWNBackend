// ml/lib/knn.js
// KNN بسيط ومفهوم (مسافة إقليدية + تصويت موزون بمقلوب المسافة).

/** يرجع احتمالات الفئات + أقرب مسافة. */
function knnProba(X, y, classes, vec, k) {
    const dists = X.map((row, i) => {
        let s = 0;
        for (let j = 0; j < row.length; j++) {
            const d = row[j] - vec[j];
            s += d * d;
        }
        return { i, d: Math.sqrt(s) };
    });
    dists.sort((a, b) => a.d - b.d);

    const kk = Math.min(k, dists.length);
    const nearest = dists.slice(0, kk);
    const votes = new Map(classes.map((c) => [String(c), 0]));
    let total = 0;
    nearest.forEach(({ i, d }) => {
        const w = 1 / (d + 1e-6);
        votes.set(String(y[i]), (votes.get(String(y[i])) || 0) + w);
        total += w;
    });

    const proba = classes.map((c) => (total ? votes.get(String(c)) / total : 1 / classes.length));
    return { proba, nearestDistance: nearest[0] ? nearest[0].d : Infinity };
}

function knnPredict(X, y, classes, vec, k) {
    const { proba, nearestDistance } = knnProba(X, y, classes, vec, k);
    let best = 0;
    proba.forEach((p, i) => { if (p > proba[best]) best = i; });
    return { label: classes[best], proba, nearestDistance };
}

module.exports = { knnProba, knnPredict };
