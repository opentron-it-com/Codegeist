import assert from 'node:assert/strict';
import test from 'node:test';
import api from '@forge/api';
import { evaluateIssueAction } from '../src/index.js';

async function evaluateWithGraphResponse(graphBody) {
  const originalAsUser = api.asUser;
  const originalFetch = globalThis.fetch;
  const originalBaseUrl = process.env.OPENTRON_BASE_URL;
  const originalApiKey = process.env.OPENTRON_TRIAGE_API_KEY;
  let jiraRequestCount = 0;
  let graphQuery;
  let graphVariables;
  let backendRequest;

  api.asUser = () => ({
    requestJira: async () => {
      jiraRequestCount += 1;
      const body = jiraRequestCount === 1
        ? {
          id: '42',
          key: 'OPS-42',
          fields: {
            summary: 'Improve reliability',
            description: null,
            issuetype: { name: 'Task' },
            priority: { name: 'Low' },
            assignee: null,
            issuelinks: [],
          },
        }
        : [];
      return { ok: true, status: 200, json: async () => body };
    },
    requestTeamworkGraph: async (query, variables) => {
      graphQuery = query;
      graphVariables = variables;
      return { ok: true, status: 200, json: async () => graphBody };
    },
  });
  globalThis.fetch = async (_url, options) => {
    backendRequest = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        issueKey: 'OPS-42',
        complexityScore: 0.4,
        complexity: 'Medium',
        recommendedPriority: 'Medium',
        recommendedOwnerHint: 'Product triage',
        routingDecision: ['knowledge'],
        matchedContextRefs: [],
        traceId: 'trace-42',
        rationale: 'Evaluation complete.',
        approvalRequired: false,
      }),
    };
  };
  process.env.OPENTRON_BASE_URL = 'https://opentron.example.com';
  process.env.OPENTRON_TRIAGE_API_KEY = 'test-secret';

  try {
    const result = await evaluateIssueAction(
      { issueKey: 'OPS-42' },
      { cloudId: 'cloud-1', siteUrl: 'https://example.atlassian.net' },
    );
    return { result, graphQuery, graphVariables, backendRequest };
  } finally {
    api.asUser = originalAsUser;
    globalThis.fetch = originalFetch;
    if (originalBaseUrl === undefined) delete process.env.OPENTRON_BASE_URL;
    else process.env.OPENTRON_BASE_URL = originalBaseUrl;
    if (originalApiKey === undefined) delete process.env.OPENTRON_TRIAGE_API_KEY;
    else process.env.OPENTRON_TRIAGE_API_KEY = originalApiKey;
  }
}

test('loads linked Teamwork Graph goals into triage and reports GraphQL errors', async () => {
  const success = await evaluateWithGraphResponse({
    data: {
      jiraWorkItemGoals: {
        edges: [{
          node: {
            id: 'ari:cloud:goal:goal-1',
            name: 'Improve reliability',
            url: 'https://example.atlassian.net/goals/goal-1',
          },
        }],
      },
    },
  });

  assert.equal(success.graphVariables.id, 'ari:cloud:jira:cloud-1:issue/42');
  assert.match(success.graphQuery, /\bquery opentron_triageIssueGoals\b/);
  assert.doesNotMatch(success.graphQuery, /\bdescription\b/);
  assert.deepEqual(success.backendRequest.teamworkGraphContext.goals, ['Improve reliability']);
  assert.deepEqual(success.result.contextWarnings, []);
  assert.equal(success.result.matchedContextRefs[0].source, 'teamwork_graph');

  const failure = await evaluateWithGraphResponse({
    errors: [{ message: 'Teamwork Graph scope is not available.' }],
  });
  assert.match(failure.result.contextWarnings[0], /Teamwork Graph could not return issue goals/);
  assert.deepEqual(failure.backendRequest.teamworkGraphContext.goals, []);
});
