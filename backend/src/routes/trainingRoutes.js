const router = require('express').Router();
const trainingController = require('../controllers/trainingController');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');

router.use(auth);

// Только уборка ранее созданного тестового центра.
router.post('/finish', roleCheck('admin'), trainingController.finish);

module.exports = router;
