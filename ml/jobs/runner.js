// ml/jobs/runner.js
// يعمل كعملية منفصلة (child process) حتى لا يتجمّد سيرفر الـ API أثناء التدريب.
// الاستخدام (من jobManager): node runner.js <acceptance|case_type> '<json options>'
const path = require('path');
try { require('dotenv').config({ path: path.join(__dirname, '../../.env') }); } catch (_) { /* غير مهم */ }
const mongoose = require('mongoose');

const [key, optsJson] = process.argv.slice(2);
const opts = JSON.parse(optsJson || '{}');
const log = (m) => console.log(m);

const send = (result) => {
    if (process.send) process.send({ type: 'result', result });
};

(async () => {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 30000, socketTimeoutMS: 45000 });

    let result;
    if (key === 'acceptance') {
        result = await require('../services/mlService').train({ startedBy: opts.userId || null, log });
    } else if (key === 'case_type') {
        result = await require('../../ml-treatment/services/brainService').train(!!opts.useImages, { startedBy: opts.userId || null, log });
    } else {
        result = { success: false, error: 'موديل غير معروف' };
    }

    send(result);
    await mongoose.disconnect().catch(() => {});
    process.exit(result.success ? 0 : 1);
})().catch((err) => {
    send({ success: false, error: err.message });
    process.exit(1);
});
