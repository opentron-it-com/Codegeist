import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTriageRequest,
  extractConfluenceText,
  extractDescriptionText,
  getBackendUrl,
  getConfluencePageId,
  normalizeRecommendationPriority,
  parseTeamworkGraphGoals,
  retainHigherPriority,
  validateIssueKey,
} from '../src/triage.js';

test('extracts nested Jira rich-text description', () => {
  assert.equal(extractDescriptionText({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Production' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'migration' }] },
    ],
  }), 'Production migration');
});

test('normalizes issue links and Confluence remote links into bounded context', () => {
  const request = buildTriageRequest({
    key: 'OPS-12',
    fields: {
      summary: 'Investigate blocked API issue',
      description: { content: [{ content: [{ text: 'Details' }] }] },
      issuetype: { name: 'Bug' },
      priority: { name: 'High' },
      assignee: { displayName: 'Team owner' },
      issuelinks: [{
        type: { name: 'Blocks' },
        inwardIssue: { key: 'OPS-13' },
        outwardIssue: { key: 'OPS-14' },
      }],
    },
  }, [
    {
      id: 8,
      object: { title: 'Decision', url: 'https://example.atlassian.net/wiki/spaces/OPS/pages/8' },
    },
    {
      id: 9,
      object: { title: 'Not Confluence', url: 'https://example.atlassian.net/browse/OPS-9' },
    },
    { id: 10, object: { title: 'Unsafe link', url: 'javascript:alert(1)/wiki/fake' } },
  ]);

  assert.equal(request.issueKey, 'OPS-12');
  assert.equal(request.description, 'Details');
  assert.deepEqual(request.teamworkGraphContext.owners, ['Team owner']);
  assert.deepEqual(request.teamworkGraphContext.relatedWork, ['OPS-13', 'OPS-14']);
  assert.deepEqual(request.teamworkGraphContext.dependencies, ['OPS-13', 'OPS-14']);
  assert.equal(request.confluenceDecisions.length, 1);
  assert.equal(request.confluenceDecisions[0].title, 'Decision');
});

test('validates issue keys and only accepts an HTTPS backend origin', () => {
  assert.throws(() => validateIssueKey('OPS-1/../admin'));
  assert.throws(() => getBackendUrl('http://opentron.example.com'));
  assert.throws(() => getBackendUrl('http://127.0.0.1:8000'));
  assert.throws(() => getBackendUrl('https://localhost'));
  assert.throws(() => getBackendUrl('https://opentron.example.com/path'));
  assert.equal(
    getBackendUrl('https://opentron.example.com'),
    'https://opentron.example.com/v1/triage/evaluate',
  );
});

test('extracts bounded Confluence text and rejects unrelated page URLs', () => {
  assert.equal(
    extractConfluenceText('<p>Decision &amp; rationale</p><script>do not include</script>'),
    'Decision & rationale',
  );
  assert.equal(
    getConfluencePageId(
      'https://example.atlassian.net/wiki/spaces/OPS/pages/1234/Decision',
      'https://example.atlassian.net',
    ),
    '1234',
  );
  assert.equal(
    getConfluencePageId(
      'https://attacker.example/wiki/pages/1234/Decision',
      'https://example.atlassian.net',
    ),
    null,
  );
  assert.equal(
    getConfluencePageId(
      'https://example.atlassian.net/wiki/pages/viewpage.action?pageId=1234',
      'https://example.atlassian.net',
    ),
    '1234',
  );
  assert.equal(extractConfluenceText(`<p>${'x'.repeat(6000)}</p>`).length, 5000);
});

test('parses only a bounded set of Teamwork Graph goals', () => {
  const goals = parseTeamworkGraphGoals({
    data: {
      jiraWorkItemGoals: {
        edges: [
          {
            node: {
              id: 'ari:cloud:goal:1',
              name: 'Improve reliability',
              url: 'https://example.atlassian.net/goals/1',
            },
          },
          { node: { name: 'Invalid goal' } },
          ...Array.from({ length: 5 }, (_, index) => ({
            node: { name: `Additional goal ${index}` },
          })),
        ],
      },
    },
  });
  assert.deepEqual(goals.goals, [
    'Improve reliability',
    'Invalid goal',
    'Additional goal 0',
    'Additional goal 1',
    'Additional goal 2',
  ]);
  assert.deepEqual(goals.references, [{
    source: 'teamwork_graph',
    id: 'ari:cloud:goal:1',
    title: 'Improve reliability',
    url: 'https://example.atlassian.net/goals/1',
  }]);
  assert.equal(goals.goals.length, 5);
  assert.ok(goals.goals.every((goal) => goal.length <= 500));
});

test('normalizes only supported Jira priorities', () => {
  assert.equal(normalizeRecommendationPriority('critical'), 'Highest');
  assert.throws(() => normalizeRecommendationPriority('unbounded'));
  assert.equal(retainHigherPriority('Highest', 'Low'), 'Highest');
  assert.equal(retainHigherPriority('Custom urgent', 'Low'), 'Custom urgent');
  assert.equal(retainHigherPriority('Low', 'High'), 'High');
});
