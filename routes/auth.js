const express=require('express');
const { createRegisterUser, loginUser, changePassword, logout } = require('../controllers/authController');
const { uploadVerifyRequestPhoto } = require('../Middlewares/upload');
const { addVerifyRequest } = require('../controllers/studentController');
const { getVerifyStatus } = require('../controllers/verifyStatusController');

const verifyToken = require('../Middlewares/verifyToken');
const { loginLimiter, registerLimiter } = require('../Middlewares/rateLimiters');
const router=express.Router();

router.post('/register',registerLimiter,createRegisterUser);
router.post('/change-password',verifyToken,changePassword);
router.post('/login',...loginLimiter,loginUser);
router.post('/logout',verifyToken,logout);
router.post('/verify',verifyToken,uploadVerifyRequestPhoto.single('document'),addVerifyRequest);
router.get('/verify-status',verifyToken,getVerifyStatus);

module.exports=router;
