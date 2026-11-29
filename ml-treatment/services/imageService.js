// ml-treatment/services/imageService.js
// ميزات الصورة: 8×8 بدرجات الرمادي (64 قيمة بين 0 و1).
// (قبل: كان toBuffer() يرجع بايتات JPEG المضغوطة وليس بكسلات، فكانت الميزات بلا معنى.)
const SIZE = 8;

async function toVector(input) {
    const sharp = require('sharp'); // تحميل متأخر
    const { data, info } = await sharp(input)
        .resize(SIZE, SIZE, { fit: 'cover' })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    const ch = info.channels;
    const out = [];
    for (let i = 0; i < SIZE * SIZE; i++) {
        let s = 0;
        for (let c = 0; c < ch; c++) s += data[i * ch + c];
        out.push(s / ch / 255);
    }
    return out;
}

module.exports = {
    SIZE,
    DIM: SIZE * SIZE,
    fromBuffer: (buf) => toVector(buf),
    fromFile: (p) => toVector(p)
};
