// RA Panel - 4 Fixed Communities
const COMMUNITIES = {
  NIFTY:       'nifty',
  EQUITY:      'equity',
  COMMODITIES: 'commodities',
  SWING:       'swing',
};

const COMMUNITY_LIST = Object.values(COMMUNITIES);

// Message Types
const MESSAGE_TYPES = {
  PROMOTIONAL: 'promotional',
  TRADE:       'trade',
  FOLLOWUP:    'followup',
  ALERT:       'alert',
  UPDATE:      'update',
  GENERAL:     'general',
};

const MESSAGE_TYPE_LIST = Object.values(MESSAGE_TYPES);

// DynamoDB Table Names
const TABLES = {
  COMMUNITIES:  process.env.COMMUNITIES_TABLE  || 'ra_panel_communities',
  AGENTS:       process.env.AGENTS_TABLE       || 'ra_panel_agents',
  USERS:        process.env.USERS_TABLE        || 'ra_panel_users',
  MESSAGES:     process.env.MESSAGES_TABLE     || 'ra_panel_messages',
  MESSAGE_SEEN: process.env.MESSAGE_SEEN_TABLE || 'ra_panel_message_seen',
};

// GSI Names
const GSI = {
  COMMUNITY_TIMESTAMP: 'community-timestamp-index',
  AGENT_COMMUNITY:     'agent-community-index',
  USER_COMMUNITY:      'user-community-index',
  USER_EMAIL:          'user-email-index',
  AGENT_EMAIL:         'agent-email-index',
};

module.exports = {
  COMMUNITIES,
  COMMUNITY_LIST,
  MESSAGE_TYPES,
  MESSAGE_TYPE_LIST,
  TABLES,
  GSI,
};
