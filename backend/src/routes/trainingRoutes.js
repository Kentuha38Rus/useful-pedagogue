const router = require('express').Router();
const trainingController = require('../controllers/trainingController');
const auth = require('../middleware/auth');

router.use(auth);

router.get('/status', trainingController.status);
router.post('/start', trainingController.start);
router.post('/finish', trainingController.finish);

module.exports = router;
