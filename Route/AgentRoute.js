const express = require('express');
const router = express.Router();
const { body, param, query, validationResult } = require('express-validator');
const crypto = require('node:crypto');  // ← ADD THIS
const db = require('../Models/SingleTableModel');
const { COMMUNITY_LIST } = require('../Config/Constants');

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errors.array(),
    });
  }
  next();
}

// Polyfill for older Node versions
if (!crypto.randomUUID) {
  crypto.randomUUID = () => {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0;
      const v = c == 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  };
}

// ─── AGENT OPERATIONS ────────────────────────────────────────────────────────

// POST /api/agents - Create agent
router.post('/', [
  body('name').notEmpty().withMessage('Name required'),
  body('email').isEmail().withMessage('Valid email required'),
  body('communities').optional().isArray(),
  body('communities.*').optional().isIn(COMMUNITY_LIST),
  validate,
], async (req, res) => {
  try {
    const agentId = `AGT#${crypto.randomUUID()}`;
    const agent = await db.create('agent', { 
      agentId, 
      ...req.body 
    });
    res.status(201).json({ success: true, agent });
  } catch (err) {
    if (err.message.includes('already exists')) {
      return res.status(409).json({ success: false, error: 'Agent already exists' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/agents - List all agents  
router.get('/', async (req, res) => {
  try {
    const agents = await db.getAll('agent');
    res.json({ success: true, agents, count: agents.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/agents/:agentId - Get single agent
router.get('/:agentId', async (req, res) => {
  try {
    const agent = await db.get('agent', req.params.agentId);
    if (!agent) {
      return res.status(404).json({ success: false, error: 'Agent not found' });
    }
    res.json({ success: true, agent });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/agents/:agentId/messages - Agent message history
router.get('/:agentId/messages', [
  param('agentId').notEmpty(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  validate,
], async (req, res) => {
  try {
    const { agentId } = req.params;
    const { limit, lastKey } = req.query;
    
    const result = await db.queryAgentMessages(
      agentId, 
      parseInt(limit) || 20, 
      lastKey ? JSON.parse(decodeURIComponent(lastKey)) : null
    );
    
    res.json({
      success: true,
      agentId,
      messages: result.messages,
      nextPageCursor: result.lastKey ? encodeURIComponent(JSON.stringify(result.lastKey)) : null,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
