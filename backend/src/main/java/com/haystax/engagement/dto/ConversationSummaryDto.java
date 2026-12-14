package com.haystax.engagement.dto;

import java.time.OffsetDateTime;
import java.util.UUID;

public record ConversationSummaryDto(
        UUID id,
        UUID listingId,
        String listingTitle,
        UUID otherParticipantId,
        String otherParticipantName,
        String otherParticipantRole,
        String lastMessage,
        OffsetDateTime lastMessageAt,
        String status
) {
}
