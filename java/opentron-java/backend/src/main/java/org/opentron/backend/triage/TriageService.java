package org.opentron.backend.triage;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.opentron.backend.dto.TriageEvaluationRequest;
import org.opentron.backend.dto.TriageEvaluationRequest.TeamworkGraphContext;
import org.opentron.backend.dto.TriageEvaluationResponse;
import org.opentron.backend.dto.TriageEvaluationResponse.MatchedContextRef;
import org.opentron.backend.orchestration.DomainDetector;
import org.opentron.backend.storage.entities.TraceLog;
import org.opentron.backend.storage.service.TraceService;
import org.springframework.stereotype.Service;

@Service
public class TriageService {

    private static final Map<String, Integer> PRIORITY_RANKS = Map.of(
            "lowest", 1, "low", 2, "medium", 3, "high", 4, "highest", 5,
            "blocker", 5, "critical", 5);
    private static final List<String> RISK_SIGNALS = List.of(
            "security", "production", "outage", "data loss", "migration",
            "compliance", "privacy", "customer impact");

    private final TraceService traceService;
    private final ObjectMapper objectMapper;

    public TriageService(TraceService traceService, ObjectMapper objectMapper) {
        this.traceService = traceService;
        this.objectMapper = objectMapper;
    }

    public TriageEvaluationResponse evaluate(TriageEvaluationRequest request) {
        long startedAt = System.nanoTime();
        TeamworkGraphContext graph = request.teamworkGraphContext();
        String text = searchableText(request, graph).toLowerCase(Locale.ROOT);
        List<String> domains = DomainDetector.detectDomains(
                request.summary() + " " + nullToEmpty(request.description()),
                contextText(request, graph));
        List<String> reasons = new ArrayList<>();

        double score = 0.12;
        String description = nullToEmpty(request.description());
        if (description.isBlank()) {
            score += 0.08;
            reasons.add("The issue has no description, increasing uncertainty.");
        } else if (description.length() >= 5000) {
            score += 0.20;
            reasons.add("The issue description is extensive.");
        } else if (description.length() >= 1500) {
            score += 0.10;
            reasons.add("The issue description contains substantial detail.");
        }

        if (domains.size() > 1) {
            score += 0.18;
            reasons.add("The request spans multiple work domains.");
        }

        int dependencyCount = sizeOf(graph == null ? null : graph.dependencies());
        if (dependencyCount > 0) {
            score += Math.min(0.18, dependencyCount * 0.06);
            reasons.add("The work has " + dependencyCount + " recorded dependencies.");
        }
        if (sizeOf(graph == null ? null : graph.owners()) >= 3) {
            score += 0.08;
            reasons.add("The context identifies multiple owners.");
        }
        if (sizeOf(graph == null ? null : graph.relatedWork()) >= 3) {
            score += 0.08;
            reasons.add("The context links several related work items.");
        }

        List<String> matchedRisks = RISK_SIGNALS.stream()
                .filter(text::contains)
                .toList();
        if (!matchedRisks.isEmpty()) {
            score += 0.15;
            reasons.add("Risk-sensitive language was found: " + String.join(", ", matchedRisks) + ".");
        }

        score = Math.round(Math.min(score, 0.99) * 100.0) / 100.0;
        String complexity = score >= 0.65 ? "High" : score >= 0.35 ? "Medium" : "Low";
        String suggestedPriority = score >= 0.85 || !matchedRisks.isEmpty()
                ? "Highest"
                : score >= 0.65 ? "High" : score >= 0.35 ? "Medium" : "Low";
        String recommendedPriority = retainHigherPriority(request.priority(), suggestedPriority);
        String ownerHint = domains.size() > 1
                ? "Cross-functional triage"
                : ownerForDomain(domains.get(0));
        if (reasons.isEmpty()) {
            reasons.add("The available issue and linked context indicate a straightforward task.");
        }

        List<MatchedContextRef> references = request.confluenceDecisions() == null
                ? List.of()
                : request.confluenceDecisions().stream()
                        .map(ref -> new MatchedContextRef("confluence", ref.id(), ref.title(), ref.url()))
                        .toList();

        TriageEvaluationResponse draft = new TriageEvaluationResponse(
                request.issueKey(), score, complexity, recommendedPriority, ownerHint,
                List.copyOf(domains), references, null, String.join(" ", reasons),
                !matchedRisks.isEmpty() || score >= 0.80);

        TraceLog trace = traceService.logTrace(
                "troncontext-triage",
                request.issueKey(),
                serialize(draft),
                (int) Math.min((System.nanoTime() - startedAt) / 1_000_000L, Integer.MAX_VALUE));
        return new TriageEvaluationResponse(
                draft.issueKey(), draft.complexityScore(), draft.complexity(),
                draft.recommendedPriority(), draft.recommendedOwnerHint(), draft.routingDecision(),
                draft.matchedContextRefs(), "trace-" + trace.getId(), draft.rationale(),
                draft.approvalRequired());
    }

    private String serialize(TriageEvaluationResponse response) {
        try {
            return objectMapper.writeValueAsString(response);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Could not serialize triage trace", e);
        }
    }

    private static String searchableText(TriageEvaluationRequest request, TeamworkGraphContext graph) {
        return request.summary() + " " + nullToEmpty(request.description()) + " "
                + nullToEmpty(request.issueType()) + " " + nullToEmpty(request.priority()) + " "
                + contextText(request, graph);
    }

    private static String contextText(TriageEvaluationRequest request, TeamworkGraphContext graph) {
        StringBuilder text = new StringBuilder();
        if (request.confluenceDecisions() != null) {
            request.confluenceDecisions().forEach(ref -> text
                    .append(' ').append(nullToEmpty(ref.title()))
                    .append(' ').append(nullToEmpty(ref.excerpt())));
        }
        if (graph != null) {
            append(text, graph.goals());
            append(text, graph.owners());
            append(text, graph.relatedWork());
            append(text, graph.dependencies());
        }
        return text.toString();
    }

    private static void append(StringBuilder target, List<String> values) {
        if (values != null) {
            values.forEach(value -> target.append(' ').append(nullToEmpty(value)));
        }
    }

    private static int sizeOf(List<?> values) {
        return values == null ? 0 : values.size();
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }

    private static String retainHigherPriority(String current, String suggested) {
        if (current == null || current.isBlank()) {
            return suggested;
        }
        Integer currentRank = PRIORITY_RANKS.get(current.toLowerCase(Locale.ROOT));
        Integer suggestedRank = PRIORITY_RANKS.get(suggested.toLowerCase(Locale.ROOT));
        if (currentRank == null || currentRank >= suggestedRank) {
            return current;
        }
        return suggested;
    }

    private static String ownerForDomain(String domain) {
        return switch (domain) {
            case "backend" -> "Backend team";
            case "frontend" -> "Frontend team";
            case "qa" -> "QA team";
            case "devops" -> "DevOps team";
            default -> "Product triage";
        };
    }
}
