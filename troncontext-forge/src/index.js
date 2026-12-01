import api, { route } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import {
  buildTriageRequest,
  extractConfluenceText,
  getConfluencePageId,
  getBackendUrl,
  normalizeRecommendationPriority,
  parseTeamworkGraphGoals,
  retainHigherPriority,
  validateIssueKey,
} from './triage.js';

const JIRA_FIELDS = 'summary,description,issuetype,priority,assignee,issuelinks';
const COMPLEXITIES = new Set(['low', 'medium', 'high']);
const TEAMWORK_GOALS_QUERY = `
  query opentron_triageIssueGoals($id: ID!) {
    jiraWorkItemGoals(id: $id, first: 5) {
      edges {
        node {
          ... on AtlassianGoal {
            id
            name
            url
          }
        }
      }
    }
  }
`;

function teamworkGraphWarning(message) {
  const detail = String(message || 'The graph query was rejected.')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 240);
  return `Teamwork Graph could not return issue goals: ${detail} Check graph scopes and goal visibility.`;
}

function issueKeyFromRequest(payload, context) {
  return validateIssueKey(
    payload?.issueKey
      || context?.extension?.issue?.key
      || context?.extension?.issueKey
      || context?.extension?.jira?.issue?.key
      || payload?.context?.jira?.issueKey
      || payload?.context?.extension?.issue?.key,
  );
}

async function jiraJson(response, action) {
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    throw new Error(`Jira ${action} failed (${response.status}): ${details || 'no response details'}`);
  }
  return response.status === 204 ? null : response.json();
}

async function fetchIssue(issueKey) {
  const key = validateIssueKey(issueKey);
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${key}?fields=${JIRA_FIELDS}`,
    { headers: { Accept: 'application/json' } },
  );
  return jiraJson(response, 'issue lookup');
}

async function fetchRemoteLinks(issueKey) {
  const key = validateIssueKey(issueKey);
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${key}/remotelink`,
    { headers: { Accept: 'application/json' } },
  );
  const links = await jiraJson(response, 'linked reference lookup');
  return Array.isArray(links) ? links : [];
}

async function fetchConfluenceContext(references, siteUrl) {
  const candidates = references
    .map((reference) => ({
      reference,
      pageId: getConfluencePageId(reference.url, siteUrl),
    }))
    .filter(({ pageId }) => pageId);
  const results = await Promise.all(candidates
    .slice(0, 3)
    .map(async ({ reference, pageId }) => {
      try {
        const response = await api.asUser().requestConfluence(
          route`/wiki/rest/api/content/${pageId}?expand=body.storage`,
          { headers: { Accept: 'application/json' } },
        );
        if (!response.ok) {
          return {
            reference,
            warning: 'A linked Confluence page could not be loaded. Check access and app scopes.',
          };
        }
        const page = await response.json();
        return {
          reference: {
            ...reference,
            title: String(page.title || reference.title).slice(0, 1000),
            excerpt: extractConfluenceText(page.body?.storage?.value),
          },
        };
      } catch {
        return {
          reference,
          warning: 'A linked Confluence page could not be loaded. Check access and app scopes.',
        };
      }
    }));

  const warnings = results
    .map((result) => result.warning)
    .filter(Boolean);
  if (references.length > candidates.length) {
    warnings.push('Some linked Confluence references could not be resolved to page IDs and have no excerpt.');
  }
  if (candidates.length > 3) {
    warnings.push('Only the first three linked Confluence pages were included.');
  }
  if (references.length && !siteUrl) {
    warnings.push('Linked Confluence pages could not be resolved for this Jira site.');
  }
  const fetchedById = new Map(
    results.filter((result) => result.reference && !result.warning)
      .map((result) => [result.reference.id, result.reference]),
  );
  return {
    references: references.map((reference) => fetchedById.get(reference.id) || reference),
    warnings,
  };
}

async function fetchTeamworkGraphGoals(issue, cloudId) {
  if (!cloudId) {
    return {
      goals: [],
      references: [],
      warning: 'Teamwork Graph goals are unavailable because the Forge invocation did not include a site cloud ID.',
    };
  }
  if (!issue.id) {
    return {
      goals: [],
      references: [],
      warning: 'Teamwork Graph goals are unavailable because Jira did not return an issue ID.',
    };
  }
  try {
    const issueAri = `ari:cloud:jira:${cloudId}:issue/${issue.id}`;
    const response = await api.asUser().requestTeamworkGraph(
      TEAMWORK_GOALS_QUERY,
      { id: issueAri },
    );
    if (!response.ok) {
      return {
        goals: [],
        references: [],
        warning: `Teamwork Graph request failed with HTTP ${response.status}. Check graph scopes and goal visibility.`,
      };
    }
    const result = await response.json();
    if (Array.isArray(result.errors) && result.errors.length) {
      const firstError = result.errors[0];
      return {
        goals: [],
        references: [],
        warning: teamworkGraphWarning(firstError?.message || firstError?.extensions?.code),
      };
    }
    const parsed = parseTeamworkGraphGoals(result);
    return {
      ...parsed,
      warning: parsed.goals.length
        ? undefined
        : 'No visible Teamwork Graph goals were returned; none may be linked or access may be restricted.',
    };
  } catch {
    return {
      goals: [],
      references: [],
      warning: 'Teamwork Graph request failed before a response was received. Check graph scopes and app availability.',
    };
  }
}

async function evaluateIssue(issueKey, context) {
  const issue = await fetchIssue(issueKey);
  const contextWarnings = [];
  let remoteLinks = [];
  try {
    remoteLinks = await fetchRemoteLinks(issueKey);
  } catch {
    contextWarnings.push('Linked Jira references could not be loaded.');
  }
  const request = buildTriageRequest(issue, remoteLinks);
  const [confluenceContext, graphContext] = await Promise.all([
    fetchConfluenceContext(request.confluenceDecisions, context?.siteUrl),
    fetchTeamworkGraphGoals(issue, context?.cloudId),
  ]);
  request.confluenceDecisions = confluenceContext.references;
  request.teamworkGraphContext.goals = graphContext.goals;
  contextWarnings.push(...confluenceContext.warnings);
  if (graphContext.warning) contextWarnings.push(graphContext.warning);

  const apiKey = process.env.OPENTRON_TRIAGE_API_KEY;
  if (!apiKey) {
    throw new Error('OpenTron is not configured. Set OPENTRON_TRIAGE_API_KEY for this Forge environment.');
  }

  const response = await fetch(getBackendUrl(process.env.OPENTRON_BASE_URL), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    throw new Error(`OpenTron triage failed (${response.status}): ${details || 'no response details'}`);
  }
  const recommendation = await response.json();
  return {
    ...recommendation,
    matchedContextRefs: [
      ...(Array.isArray(recommendation.matchedContextRefs) ? recommendation.matchedContextRefs : []),
      ...graphContext.references,
    ],
    contextWarnings: [...new Set(contextWarnings)],
  };
}

export const handler = makeResolver({
  evaluate: async ({ payload, context }) => (
    evaluateIssue(issueKeyFromRequest(payload, context), context)
  ),
  applyRecommendation: async ({ payload, context }) => {
    const issueKey = issueKeyFromRequest(payload, context);
    const recommendation = payload?.recommendation;
    if (!recommendation || recommendation.issueKey !== issueKey) {
      throw new Error('The recommendation does not match the current Jira issue.');
    }

    const priorityName = normalizeRecommendationPriority(recommendation.recommendedPriority);
    const complexity = String(recommendation.complexity || '').toLowerCase();
    if (!COMPLEXITIES.has(complexity)) {
      throw new Error('The triage recommendation contains an unsupported complexity.');
    }

    const issue = await fetchIssue(issueKey);
    const prioritiesResponse = await api.asUser().requestJira(
      route`/rest/api/3/priority`,
      { headers: { Accept: 'application/json' } },
    );
    const priorities = await jiraJson(prioritiesResponse, 'priority lookup');
    const finalPriority = retainHigherPriority(issue.fields.priority?.name, priorityName);
    const targetPriority = priorities.find(
      (priority) => priority.name.toLowerCase() === finalPriority.toLowerCase(),
    );
    if (!targetPriority) {
      throw new Error(`Jira does not have a priority named "${finalPriority}". No issue fields were changed.`);
    }

    const labels = Array.isArray(issue.fields.labels) ? issue.fields.labels : [];
    const key = validateIssueKey(issueKey);
    const updateResponse = await api.asUser().requestJira(
      route`/rest/api/3/issue/${key}`,
      {
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            priority: { id: targetPriority.id },
            labels: [...new Set([...labels, 'troncontext-triaged', `troncontext-${complexity}`])],
          },
        }),
      },
    );
    await jiraJson(updateResponse, 'issue update');

    const comment = {
      body: {
        type: 'doc',
        version: 1,
        content: [{
          type: 'paragraph',
          content: [{
            type: 'text',
            text: `TronContext triage applied: ${complexity} complexity; priority ${finalPriority}. ${String(recommendation.rationale || '').slice(0, 1500)}${recommendation.traceId ? ` Trace: ${recommendation.traceId}.` : ''}`,
          }],
        }],
      },
    };
    try {
      const commentResponse = await api.asUser().requestJira(
        route`/rest/api/3/issue/${key}/comment`,
        {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(comment),
        },
      );
      await jiraJson(commentResponse, 'triage comment creation');
    } catch (cause) {
      const details = cause instanceof Error ? cause.message : 'Jira returned an unknown error.';
      return {
        issueKey,
        priority: finalPriority,
        complexity,
        partiallyApplied: true,
        warning: `Jira priority and labels were updated, but the triage comment could not be posted. ${details}`,
      };
    }

    return { issueKey, priority: finalPriority, complexity, partiallyApplied: false };
  },
});

export async function evaluateIssueAction(payload, context) {
  const issueKey = issueKeyFromRequest(payload, context);
  return evaluateIssue(issueKey, context);
}
