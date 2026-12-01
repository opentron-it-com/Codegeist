package org.opentron.backend.dto;

import java.util.List;

public record TriageEvaluationResponse(
        String issueKey,
        double complexityScore,
        String complexity,
        String recommendedPriority,
        String recommendedOwnerHint,
        List<String> routingDecision,
        List<MatchedContextRef> matchedContextRefs,
        String traceId,
        String rationale,
        boolean approvalRequired) {

    public record MatchedContextRef(String source, String id, String title, String url) {}
}
