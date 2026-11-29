// ml/lib/featureEncoder.js
// ترميز موحّد للميزات: يُستخدم بالتدريب وبالتنبؤ (كان الترميز مختلفاً بينهما، وهذا أفسد النتائج).

const PAIN_TIME = { morning: 0, evening: 1, night: 2, all: 3 };
const NONE_WORDS = new Set(['', 'none', 'no', 'null', 'n/a', 'na', '-', '0', 'false', 'لا', 'لا يوجد', 'لايوجد', 'ما في', 'بدون']);

// الأعمدة الأساسية بالترتيب
const BASE_FEATURES = [
    'age', 'gender', 'pain_severity', 'pain_time', 'tooth_location',
    'is_pregnant', 'previous_treatment', 'medicines', 'chronic_diseases', 'notes'
];
// الأعمدة المستمرة التي تُطبَّع (z-score). الثنائية و one-hot تبقى كما هي.
const CONTINUOUS = ['age', 'pain_severity', 'pain_time', 'tooth_location', 'medicines', 'chronic_diseases', 'notes'];

const toBool = (v) => v === true || v === 'true' || v === 1 || v === '1';

const num = (v, fallback) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
};

// عدد العناصر في نص مثل "بنادول، أموكسيسيلين" (0 إذا فارغ أو "لا يوجد")
const countItems = (v) => {
    if (v === null || v === undefined) return 0;
    const s = (Array.isArray(v) ? v.join(',') : String(v)).trim().toLowerCase();
    if (NONE_WORDS.has(s)) return 0;
    const parts = s.split(/[,،;\n]+/).map((x) => x.trim()).filter((x) => x && !NONE_WORDS.has(x));
    return Math.min(parts.length, 3);
};

// رقم السن: أرقام 1-32 للدائمة، وحروف A-T للأطفال تُحوَّل إلى 33+
const toothNumber = (v) => {
    const n = parseFloat(v);
    if (Number.isFinite(n)) return n;
    const s = String(v ?? '').trim().toUpperCase();
    if (/^[A-T]$/.test(s)) return 33 + (s.charCodeAt(0) - 65);
    return 20; // قيمة وسطية إذا غير معروف
};

const isFemale = (g) => /^(female|f|أنثى|انثى)$/i.test(String(g ?? '').trim());

/** يحوّل سجلاً خاماً إلى كائن ميزات رقمية (بدون case_type). */
function encodeBase(r = {}) {
    const painTime = typeof r.pain_time === 'string' && r.pain_time in PAIN_TIME
        ? PAIN_TIME[r.pain_time]
        : num(r.pain_time, PAIN_TIME.all);

    return {
        age: num(r.age, 25),
        gender: isFemale(r.gender) ? 1 : 0,
        pain_severity: Math.min(10, Math.max(0, num(r.pain_severity, 5))),
        pain_time: painTime,
        tooth_location: toothNumber(r.tooth_location),
        is_pregnant: toBool(r.is_pregnant) ? 1 : 0,
        previous_treatment: toBool(r.previous_treatment) ? 1 : 0,
        medicines: countItems(r.medicines),
        chronic_diseases: countItems(r.chronic_diseases),
        notes: r.notes ? Math.min(String(r.notes).length / 10, 5) : 0
    };
}

/**
 * يرجع { names, vector } .
 * إذا مُرِّرت caseTypes (قائمة معرّفات) تُضاف أعمدة one-hot لنوع الحالة.
 * نوع غير معروف = كل الأعمدة صفر.
 */
function encodeRecord(r, { caseTypes = null } = {}) {
    const base = encodeBase(r);
    const names = [...BASE_FEATURES];
    const vector = BASE_FEATURES.map((f) => base[f]);

    if (caseTypes) {
        const ct = r.case_type === undefined || r.case_type === null ? '' : String(r.case_type);
        caseTypes.forEach((id) => {
            names.push(`case_type:${id}`);
            vector.push(ct === String(id) ? 1 : 0);
        });
    }
    return { names, vector };
}

/** فهارس الأعمدة المستمرة ضمن قائمة أسماء. */
const continuousIndexes = (names) =>
    names.map((n, i) => (CONTINUOUS.includes(n) ? i : -1)).filter((i) => i >= 0);

module.exports = { BASE_FEATURES, CONTINUOUS, encodeBase, encodeRecord, continuousIndexes, countItems, toBool };
