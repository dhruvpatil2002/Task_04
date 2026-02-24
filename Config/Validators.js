const { body, param, query, validationResult } = require('express-validator');
const { COMMUNITY_LIST, MESSAGE_TYPE_LIST } = require('../config/constants');

// ─── REUSABLE VALIDATORS ──────────────────────────────────────────────────────

const validateCommunityId = (location = 'param') => {
  const field = location === 'param' ? param('communityId') : body('communityId');
  return field
    .notEmpty()
    .isIn(COMMUNITY_LIST)
    .withMessage(`communityId must be one of: ${COMMUNITY_LIST.join(', ')}`);
};

const validateMessageType = () =>
  body('messageType')
    .notEmpty()
    .isIn(MESSAGE_TYPE_LIST)
    .withMessage(`messageType must be one of: ${MESSAGE_TYPE_LIST.join(', ')}`);

const validatePagination = () => [
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('lastKey').optional().isString(),
  query('ascending').optional().isBoolean().toBoolean(),
];

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────

/**
 * Run validationResult and short-circuit with 400 if there are errors
 */
function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array().map((e) => ({ field: e.path, message: e.msg })),
    });
  }
  next();
}

// ─── RULE SETS ────────────────────────────────────────────────────────────────

const messageRules = {
  create: [
    validateCommunityId('param'),
    body('agentId').notEmpty().withMessage('agentId is required'),
    body('agentName').notEmpty().withMessage('agentName is required'),
    validateMessageType(),
    body('message').notEmpty().isLength({ max: 5000 }).withMessage('message is required (max 5000 chars)'),
    body('tradeDetails').optional().isObject(),
    body('tradeDetails.stock').optional().isString(),
    body('tradeDetails.entryPrice').optional().isNumeric(),
    body('tradeDetails.targetPrice').optional().isNumeric(),
    body('tradeDetails.stopLoss').optional().isNumeric(),
    body('tradeDetails.quantity').optional().isInt({ min: 1 }),
    body('tradeDetails.action').optional().isIn(['BUY', 'SELL', 'HOLD']),
    validate,
  ],
  update: [
    param('communityId').isIn(COMMUNITY_LIST),
    param('messageId').notEmpty(),
    body('message').optional().isLength({ max: 5000 }),
    body('messageType').optional().isIn(MESSAGE_TYPE_LIST),
    body('tradeDetails').optional().isObject(),
    validate,
  ],
  listByCommunity: [
    validateCommunityId('param'),
    query('messageType').optional().isIn(MESSAGE_TYPE_LIST),
    query('agentId').optional().isString(),
    ...validatePagination(),
    validate,
  ],
  listByAgent: [
    param('agentId').notEmpty(),
    query('communityId').optional().isIn(COMMUNITY_LIST),
    query('messageType').optional().isIn(MESSAGE_TYPE_LIST),
    ...validatePagination(),
    validate,
  ],
};

const seenRules = {
  markSeen: [
    param('communityId').isIn(COMMUNITY_LIST),
    param('messageId').notEmpty(),
    body('userId').notEmpty().withMessage('userId is required'),
    validate,
  ],
  getUserSeen: [
    param('userId').notEmpty(),
    param('communityId').isIn(COMMUNITY_LIST),
    ...validatePagination(),
    validate,
  ],
  getMessageStats: [
    param('communityId').isIn(COMMUNITY_LIST),
    param('messageId').notEmpty(),
    validate,
  ],
};

module.exports = { messageRules, seenRules, validate };
