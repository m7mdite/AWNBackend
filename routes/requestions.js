const express=require('express');
const verifyToken = require('../Middlewares/verifyToken');
const { createTreatmentRequest, getUserTreatmentRequests,  updateRequest, deleteRequest,  } = require('../controllers/patientController');
const { uploadRequestPhoto, uploadCasePhotoSingle } = require('../Middlewares/upload');
const { uploadCasePhoto } = require('../controllers/casePhotoController');
const { setAppointment, respondToAppointmentChange } = require('../controllers/appointmentController');
const { getCourseOverseers, acceptRequest, showAllRequests, reassignOverseer,} = require('../controllers/studentController');
const {  getProcessingRequests, getFinishedRequests, getRejectedRequests } = require('../controllers/RequestController');
const { lookupStudent } = require('../controllers/studentLookupController');
const router=express.Router();
//add request
router.post('/',verifyToken,uploadRequestPhoto.single('photo'),createTreatmentRequest);

// show all requestions from student
router.get('/pending',verifyToken,showAllRequests)

// the user can see his own requests
router.get('/my',verifyToken,getUserTreatmentRequests);
// student processing request 
router.get('/processing',verifyToken,getProcessingRequests);
// student finished request
router.get('/finished',verifyToken,getFinishedRequests);
// student rejected request
router.get('/rejected',verifyToken,getRejectedRequests);

router.get('/student-lookup/:number',verifyToken,lookupStudent)



// the student  can accept requests
router.post('/accept/:id/:overseer',verifyToken,acceptRequest)
router.put('/reassign-overseer/:id/:overseer',verifyToken,reassignOverseer)

// student uploads before/after photo for a case he accepted (which = before | after)
router.put('/processing/:id/photo/:which',verifyToken,uploadCasePhotoSingle,uploadCasePhoto)

// student sets appointment (or proposes a change); patient accepts/rejects the proposal
router.put('/processing/:id/appointment',verifyToken,setAppointment)
router.put('/processing/:id/appointment/respond',verifyToken,respondToAppointmentChange)

//update the requests
router.put('/:id',verifyToken,uploadRequestPhoto.single('photo'),updateRequest)

//delete request
router.delete('/:id',verifyToken,deleteRequest)

//
router.get('/course-overseers/:id',verifyToken,getCourseOverseers)
module.exports=router
