// ml/lib/reliability.js
// تقييم صريح لمدى إمكانية الاعتماد على الموديل (حتى لا نعرض دقة مضللة على بيانات قليلة).

/**
 * meta: { samples, classCounts: [{label,count}], balancedAccuracy, duplicatesRemoved }
 * options: { minSamples, minPerClass, minBalancedAccuracy }
 */
function assessReliability(meta, { minSamples = 30, minPerClass = 8, minBalancedAccuracy = 0.7 } = {}) {
    const reasons = [];
    let level = 'high';

    const counts = (meta.classCounts || []).map((c) => c.count);
    const minority = counts.length ? Math.min(...counts) : 0;

    if (meta.samples < minSamples) {
        reasons.push(`عدد العينات قليل (${meta.samples}) والمطلوب ${minSamples} على الأقل`);
        level = 'low';
    }
    if (counts.length && minority < minPerClass) {
        reasons.push(`أصغر فئة فيها ${minority} عينة فقط (المطلوب ${minPerClass} على الأقل)`);
        level = 'low';
    }
    if (typeof meta.balancedAccuracy === 'number' && meta.balancedAccuracy < minBalancedAccuracy) {
        reasons.push(`الدقة المتوازنة بالتحقق المتقاطع منخفضة (${(meta.balancedAccuracy * 100).toFixed(0)}%)`);
        level = level === 'low' ? 'low' : 'medium';
    }
    if (typeof meta.baselineAccuracy === 'number' && typeof meta.accuracy === 'number' && meta.accuracy <= meta.baselineAccuracy + 0.03) {
        reasons.push('الدقة لا تتفوق على التخمين بالفئة الأكثر شيوعاً، فالموديل لم يتعلم نمطاً واضحاً');
        level = level === 'low' ? 'low' : 'medium';
    }
    if (meta.duplicatesRemoved > 0) {
        reasons.push(`تم حذف ${meta.duplicatesRemoved} سجل مكرر`);
        if (level === 'high') level = 'medium';
    }
    return { level, reasons };
}

module.exports = { assessReliability };
