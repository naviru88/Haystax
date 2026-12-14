package com.haystax.engagement.dto;

import java.util.UUID;

public record ContactDto(
        UUID id,
        String displayName,
        String role
) {
}
