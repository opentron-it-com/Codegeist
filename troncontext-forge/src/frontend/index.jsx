import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  Link,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';

function IssuePanel() {
  const [issueKey, setIssueKey] = useState('');
  const [recommendation, setRecommendation] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [applyOutcome, setApplyOutcome] = useState(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    const evaluate = async () => {
      setLoading(true);
      setError('');
      setRecommendation(null);
      setApplyOutcome(null);
      try {
        const context = await view.getContext();
        const key = context?.extension?.issue?.key
          || context?.extension?.issueKey
          || context?.platformContext?.issueKey;
        if (!key) throw new Error('Could not identify the Jira issue for this panel.');
        if (active) setIssueKey(key);
        const result = await invoke('evaluate', { issueKey: key });
        if (active) setRecommendation(result);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Triage evaluation failed.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void evaluate();
    return () => { active = false; };
  }, [retryCount]);

  const applyRecommendation = async () => {
    if (!recommendation || !issueKey) return;
    setApplying(true);
    setError('');
    try {
      const result = await invoke('applyRecommendation', {
        issueKey,
        recommendation,
      });
      setApplyOutcome({
        partial: Boolean(result.partiallyApplied),
        message: result.warning
          || `Applied ${result.priority} priority and ${result.complexity} complexity label to ${result.issueKey}.`,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not apply the recommendation.');
    } finally {
      setApplying(false);
    }
  };

  if (loading) {
    return <Stack space="space.100"><Spinner /><Text>Evaluating issue context…</Text></Stack>;
  }
  if (!recommendation) {
    return (
      <Stack space="space.200">
        {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
        <Button
          appearance="default"
          isDisabled={!issueKey}
          onClick={() => setRetryCount((count) => count + 1)}
        >
          Retry evaluation
        </Button>
      </Stack>
    );
  }

  const complexityScore = Number.isFinite(recommendation.complexityScore)
    ? recommendation.complexityScore.toFixed(2)
    : 'unavailable';
  const routingDecision = Array.isArray(recommendation.routingDecision)
    ? recommendation.routingDecision
    : [];
  const contextWarnings = Array.isArray(recommendation.contextWarnings)
    ? recommendation.contextWarnings
    : [];
  const matchedContextRefs = Array.isArray(recommendation.matchedContextRefs)
    ? recommendation.matchedContextRefs.filter(Boolean)
    : [];

  return (
    <Stack space="space.200">
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {applyOutcome && (
        <SectionMessage appearance={applyOutcome.partial ? 'warning' : 'success'}>
          <Text>{applyOutcome.message}</Text>
        </SectionMessage>
      )}
      {contextWarnings.map((warning) => (
        <SectionMessage key={warning} appearance="warning"><Text>{warning}</Text></SectionMessage>
      ))}
      <Heading size="medium">{recommendation.complexity} complexity · {complexityScore}</Heading>
      <Text>{recommendation.rationale}</Text>
      <Text>Recommended priority: {recommendation.recommendedPriority}</Text>
      <Text>Owner hint: {recommendation.recommendedOwnerHint}</Text>
      <Text>Routing: {routingDecision.length ? routingDecision.join(', ') : 'Not available'}</Text>
      {recommendation.approvalRequired && (
        <SectionMessage appearance="warning">
          <Text>This recommendation is risk-sensitive. Selecting Apply is your confirmation to update Jira.</Text>
        </SectionMessage>
      )}
      {matchedContextRefs.map((reference, index) => (
        <Text key={`${reference.source || 'context'}-${reference.id || reference.url || index}`}>
          {reference.source || 'Context'}:{' '}
          {isSafeHttpsUrl(reference.url)
            ? <Link href={reference.url}>{reference.title || reference.id || 'Open reference'}</Link>
            : reference.title || reference.id || 'Reference unavailable'}
        </Text>
      ))}
      <Text>Trace: {recommendation.traceId || 'unavailable'}</Text>
      <Text>Evaluation is read-only. Jira changes occur only after you apply this recommendation.</Text>
      <Button
        appearance="primary"
        isDisabled={applying || Boolean(applyOutcome)}
        onClick={applyRecommendation}
      >
        {applying ? 'Applying…' : 'Apply triage recommendation'}
      </Button>
      <Button
        appearance="default"
        isDisabled={applying}
        onClick={() => setRetryCount((count) => count + 1)}
      >
        Re-evaluate issue
      </Button>
    </Stack>
  );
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

ForgeReconciler.render(<IssuePanel />);
