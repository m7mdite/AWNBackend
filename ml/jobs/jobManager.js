// ml/jobs/jobManager.js
// يدير تشغيل التدريب بالخلفية (عملية منفصلة لكل تدريب)، وتدريب واحد فقط لكل موديل بنفس الوقت.
const { fork } = require('child_process');
const path = require('path');
const MlTrainingRun = require('../../models/MlTrainingRun');

const RUNNER = path.join(__dirname, 'runner.js');
const TIMEOUT_MS = 15 * 60 * 1000;
const MAX_LOG_LINES = 200;
const KEYS = ['acceptance', 'case_type'];

const running = {}; // key -> { runId, startedAt, log: [], child }

const services = () => ({
    acceptance: require('../services/mlService'),
    case_type: require('../../ml-treatment/services/brainService')
});

const isRunning = (key) => !!running[key];

const getState = (key) => {
    const s = running[key];
    return s ? { running: true, runId: s.runId, startedAt: s.startedAt, log: s.log.slice(-30) } : { running: false, log: [] };
};

/** يبدأ التدريب. يرمي Error (code ALREADY_RUNNING) إذا يوجد تدريب شغّال لنفس الموديل. */
async function start(key, { userId = null, useImages = false, auto = false } = {}) {
    if (!KEYS.includes(key)) throw Object.assign(new Error('موديل غير معروف'), { code: 'BAD_MODEL' });
    if (running[key]) throw Object.assign(new Error('يوجد تدريب قيد التنفيذ لهذا الموديل'), { code: 'ALREADY_RUNNING' });

    const run = await MlTrainingRun.create({ model: key, startedBy: userId, auto, options: { useImages } });
    const state = { runId: String(run._id), startedAt: new Date(), log: [], child: null };
    running[key] = state;

    const push = (chunk) => {
        String(chunk).split('\n').map((l) => l.trim()).filter(Boolean).forEach((l) => {
            state.log.push(l);
            if (state.log.length > MAX_LOG_LINES) state.log.shift();
        });
    };

    let result = null;
    const child = fork(RUNNER, [key, JSON.stringify({ userId: userId ? String(userId) : null, useImages })], {
        stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    });
    state.child = child;
    child.stdout.on('data', push);
    child.stderr.on('data', push);
    child.on('message', (m) => { if (m && m.type === 'result') result = m.result; });

    const timer = setTimeout(() => {
        push('انتهت مهلة التدريب (15 دقيقة)، تم إيقافه');
        child.kill('SIGKILL');
    }, TIMEOUT_MS);

    child.on('exit', async (code) => {
        clearTimeout(timer);
        delete running[key];
        const ok = !!(result && result.success) && code === 0;
        try {
            if (ok) services()[key].reload(); // السيرفر يحمّل النسخة الجديدة فوراً
            await MlTrainingRun.findByIdAndUpdate(run._id, {
                status: ok ? 'success' : 'failed',
                finishedAt: new Date(),
                result: ok ? {
                    version: result.version,
                    samples: result.totalSamples,
                    accuracy: result.accuracy,
                    balancedAccuracy: result.balancedAccuracy,
                    reliability: result.reliability
                } : undefined,
                error: ok ? undefined : ((result && result.error) || `انتهت العملية برمز ${code}`),
                log: state.log
            });
        } catch (err) {
            console.error('MlTrainingRun update failed:', err.message);
        }
    });

    child.on('error', (err) => push(`خطأ بتشغيل العملية: ${err.message}`));

    return { id: state.runId, startedAt: state.startedAt };
}

module.exports = { start, isRunning, getState, KEYS, services };
