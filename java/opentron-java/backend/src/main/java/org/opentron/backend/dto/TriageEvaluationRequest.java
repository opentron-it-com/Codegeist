package org.opentron.backend.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record TriageEvaluationRequest(
        @NotBlank @Size(max = 100) String issueKey,
        @NotBlank @Size(max = 2000) String summary,
        @Size(max = 20000) String description,
        @Size(max = 100) String issueType,
        @Size(max = 100) String priority,
        @Size(max = 30) List<@NotNull @Valid TriageContextReference> confluenceDecisions,
        @Valid TeamworkGraphContext teamworkGraphContext) {

    public record TriageContextReference(
            @Size(max = 255) String id,
            @Size(max = 1000) String title,
            @Size(max = 2000) String url,
            @Size(max = 5000) String excerpt) {}

    public record TeamworkGraphContext(
            @Size(max = 30) List<@Size(max = 500) String> goals,
            @Size(max = 30) List<@Size(max = 500) String> owners,
            @Size(max = 30) List<@Size(max = 500) String> relatedWork,
            @Size(max = 30) List<@Size(max = 500) String> dependencies) {}
}
