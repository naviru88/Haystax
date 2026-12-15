package com.haystax.admin.dto;

import com.haystax.owner.dto.GenderPolicy;
import com.haystax.owner.dto.LocationDto;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public record AdminPendingListingDto(
        UUID id,
        UUID ownerId,
        String ownerDisplayName,
        String title,
        String description,
        String addressLine1,
        String addressLine2,
        String city,
        String district,
        String locationLabel,
        LocationDto location,
        BigDecimal priceAmount,
        String currencyCode,
        GenderPolicy genderPolicy,
        int totalSlots,
        int availableSlots,
        OffsetDateTime createdAt,
        List<Photo> photos
) {
    public record Photo(
            UUID id,
            String altText,
            int sortOrder,
            boolean isPrimary,
            boolean isApproved
    ) {
    }
}
