const MAX_DESCRIPTION_LENGTH = 20_000;
const MAX_CONTEXT_ITEMS = 30;
const MAX_CONTEXT_VALUE_LENGTH = 500;
const VALID_ISSUE_KEY = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const PRIORITY_RANK = new Map([
  ['lowest', 1],
  ['low', 2],
  ['medium', 3],
  ['high', 4],
  ['highest', 5],
  ['blocker', 5],
  ['critical', 5],
]);

export function validateIssueKey(issueKey) {
  if (typeof issueKey !== 'string' || !VALID_ISSUE_KEY.test(issueKey)) {
    throw new Error('Provide a valid Jira issue key, such as PROJ-123.');
  }
  return issueKey;
}

export function extractDescriptionText(node) {
  if (!node || typeof node !== 'object') return '';
  if (typeof node.text === 'string') return node.text;
  if (!Array.isArray(node.content)) return '';
  return node.content.map(extractDescriptionText).filter(Boolean).join(' ');
}

export function getConfluencePageId(pageUrl, siteUrl) {
  if (!isSafeHttpsUrl(pageUrl) || !isSafeHttpsUrl(siteUrl)) return null;
  const page = new URL(pageUrl);
  const site = new URL(siteUrl);
  if (page.origin !== site.origin || !/\/wiki\//i.test(page.pathname)) return null;

  const pageId = page.searchParams.get('pageId')
    || page.pathname.match(/\/pages\/(\d+)(?:\/|$)/)?.[1];
  return pageId && /^\d+$/.test(pageId) ? pageId : null;
}

export function extractConfluenceText(html) {
  return String(html || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 5000);
}

export function parseTeamworkGraphGoals(response) {
  const edges = response?.data?.jiraWorkItemGoals?.edges;
  if (!Array.isArray(edges)) return { goals: [], references: [] };
  const goals = edges
    .map((edge) => edge?.node)
    .filter((goal) => goal && typeof goal.name === 'string' && goal.name.trim())
    .slice(0, 5)
    .map((goal) => {
      const description = String(goal.description || '').trim();
      return {
        text: `${goal.name.trim()}${description ? `: ${description}` : ''}`
          .slice(0, MAX_CONTEXT_VALUE_LENGTH),
        reference: isSafeHttpsUrl(goal.url) ? {
          source: 'teamwork_graph',
          id: String(goal.id || '').slice(0, MAX_CONTEXT_VALUE_LENGTH),
          title: goal.name.trim().slice(0, MAX_CONTEXT_VALUE_LENGTH),
          url: String(goal.url).slice(0, 2000),
        } : null,
      };
    });
  return {
    goals: goals.map((goal) => goal.text),
    references: goals.map((goal) => goal.reference).filter(Boolean),
  };
}

function boundedStrings(values) {
  return values.slice(0, MAX_CONTEXT_ITEMS)
    .map((value) => String(value).slice(0, MAX_CONTEXT_VALUE_LENGTH));
}

export function buildTriageRequest(issue, remoteLinks = []) {
  const fields = issue.fields || {};
  const issueLinks = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];
  const relatedWork = [];
  const dependencies = [];
  for (const link of issueLinks) {
    const typeName = String(link.type?.name || '').toLowerCase();
    const relatedKeys = [link.inwardIssue?.key, link.outwardIssue?.key].filter(Boolean);
    relatedWork.push(...relatedKeys);
    if (typeName.includes('block') || typeName.includes('depend')) {
      dependencies.push(...relatedKeys);
    }
  }

  const assignee = fields.assignee?.displayName;
  const confluenceDecisions = remoteLinks
    .filter((link) => {
      const url = link.object?.url || link.url;
      return isSafeHttpsUrl(url) && /\/wiki\//i.test(url);
    })
    .slice(0, MAX_CONTEXT_ITEMS)
    .map((link) => ({
      id: String(link.id || ''),
      title: String(link.object?.title || 'Confluence reference').slice(0, 1000),
      url: String(link.object?.url || link.url).slice(0, 2000),
    }));

  return {
    issueKey: validateIssueKey(issue.key),
    summary: String(fields.summary || '').slice(0, 2000),
    description: extractDescriptionText(fields.description).slice(0, MAX_DESCRIPTION_LENGTH),
    issueType: String(fields.issuetype?.name || '').slice(0, 100),
    priority: String(fields.priority?.name || '').slice(0, 100),
    confluenceDecisions,
    teamworkGraphContext: {
      goals: [],
      owners: assignee ? [String(assignee).slice(0, MAX_CONTEXT_VALUE_LENGTH)] : [],
      relatedWork: boundedStrings([...new Set(relatedWork)]),
      dependencies: boundedStrings([...new Set(dependencies)]),
    },
  };
}

export function getBackendUrl(baseUrl) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    throw new Error('OpenTron is not configured. Set OPENTRON_BASE_URL for this Forge environment.');
  }
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error('OPENTRON_BASE_URL must be a valid HTTPS origin.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/'
      || url.search || url.hash || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('OPENTRON_BASE_URL must be an HTTPS origin without credentials, path, query, or fragment, and cannot use loopback.');
  }
  return `${url.origin}/v1/triage/evaluate`;
}

export function normalizeRecommendationPriority(priority) {
  const normalized = String(priority || '').trim().toLowerCase();
  const priorities = new Map([
    ['lowest', 'Lowest'],
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High'],
    ['highest', 'Highest'],
    ['blocker', 'Highest'],
    ['critical', 'Highest'],
  ]);
  const result = priorities.get(normalized);
  if (!result) throw new Error('The triage recommendation contains an unsupported priority.');
  return result;
}

export function retainHigherPriority(current, recommended) {
  const currentName = String(current || '').trim();
  const recommendedName = normalizeRecommendationPriority(recommended);
  const currentRank = PRIORITY_RANK.get(currentName.toLowerCase());
  const recommendedRank = PRIORITY_RANK.get(recommendedName.toLowerCase());
  if (currentName && (!currentRank || currentRank >= recommendedRank)) {
    return currentName;
  }
  return recommendedName;
}

function isSafeHttpsUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}
