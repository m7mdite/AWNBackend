const express = require('express');
const router = express.Router();
const {uploadProfilePhoto}=require('../Middlewares/upload')
const verifyToken = require('../Middlewares/verifyToken');
const { updateProfilePhoto, updateUserProfile, showUserProfile, getProfile } = require('../controllers/usercontroller');
const { listCategories, getMyCategoryRequest, createCategoryRequest, cancelCategoryRequest } = require('../controllers/categoryRequestController');
const { getPortfolio } = require('../controllers/portfolioController');
router.use((req, res, next) => {
    console.log('📡 User Route:', req.method, req.originalUrl);
    console.log('📝 Params:', req.params);
    next();
});
// update profile photo
router.put('/photo', verifyToken,uploadProfilePhoto.single('profile_photo'),updateProfilePhoto);

// update user profile
router.put('/', verifyToken,updateUserProfile);

//show User Profile
router.get('/',verifyToken,showUserProfile)

// portfolio (completed cases with before/after photos). :id can be 'me'
router.get('/:id/portfolio',verifyToken,getPortfolio)

// طلب تغيير فئة الطالب (الطالب يرسل طلباً والأدمن يوافق)
router.get('/categories',verifyToken,listCategories)
router.get('/category-request',verifyToken,getMyCategoryRequest)
router.post('/category-request',verifyToken,createCategoryRequest)
router.post('/category-request/cancel',verifyToken,cancelCategoryRequest)


// get profile
router.get('/:id',verifyToken,getProfile)


 

module.exports = router;

