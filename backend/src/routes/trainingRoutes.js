const router = require('express').Router();
const trainingController = require('../controllers/trainingController');
const auth = require('../middleware/auth');

router.use(auth);

// Только уборка ранее созданного тестового центра.
router.post('/finish', trainingController.finish);

module.exports = router;
