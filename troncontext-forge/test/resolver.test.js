import assert from 'node:assert/strict';
import test from 'node:test';
import api from '@forge/api';
import { handler } from '../src/index.js';

test('creates a Forge resolver handler and validates recommendation issue keys', async () => {
  await assert.rejects(
    handler({
      call: {
        functionKey: 'applyRecommendation',
        payload: { issueKey: 'OPS-1' },
      },
      context: {},
    }),
    /The recommendation does not match the current Jira issue/,
  );
});

test('reports partial apply when the Jira update succeeds but comment creation fails', async () => {
  const originalAsUser = api.asUser;
  const calls = [];
  const responses = [
    {
      ok: true,
      status: 200,
      json: async () => ({
        key: 'OPS-42',
        fields: { priority: { name: 'Low' }, labels: ['customer-impact'] },
      }),
    },
    {
      ok: true,
      status: 200,
      json: async () => [{ id: '3', name: 'Medium' }],
    },
    { ok: true, status: 204, json: async () => null },
    { ok: false, status: 500, text: async () => 'Comment service unavailable.' },
  ];
  api.asUser = () => ({
    requestJira: async (_path, options) => {
      calls.push(options);
      return responses[calls.length - 1];
    },
  });

  try {
    const result = await handler({
      call: {
        functionKey: 'applyRecommendation',
        payload: {
          issueKey: 'OPS-42',
          recommendation: {
            issueKey: 'OPS-42',
            recommendedPriority: 'Medium',
            complexity: 'low',
            rationale: 'A focused issue.',
          },
        },
      },
      context: {},
    });

    assert.equal(result.partiallyApplied, true);
    assert.equal(result.priority, 'Medium');
    assert.match(result.warning, /priority and labels were updated/);
    assert.deepEqual(JSON.parse(calls[2].body).fields.labels, [
      'customer-impact',
      'troncontext-triaged',
      'troncontext-low',
    ]);
  } finally {
    api.asUser = originalAsUser;
  }
});
