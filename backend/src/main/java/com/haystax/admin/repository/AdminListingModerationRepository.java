package com.haystax.admin.repository;

import com.haystax.admin.dto.AdminPendingListingDto;
import com.haystax.owner.dto.GenderPolicy;
import com.haystax.owner.dto.LocationDto;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class AdminListingModerationRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public AdminListingModerationRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<AdminPendingListingDto> findPendingListings() {
        List<PendingListingRow> rows = jdbc.query("""
                SELECT bl.id, bl.owner_id, p.display_name AS owner_display_name,
                       bl.title, bl.description, bl.address_line_1, bl.address_line_2,
                       bl.city, bl.district, bl.location_label,
                       extensions.st_y(bl.location::geometry) AS lat,
                       extensions.st_x(bl.location::geometry) AS lng,
                       bl.price_amount, bl.currency_code,
                       bl.gender_policy::text AS gender_policy,
                       bl.total_slots, bl.available_slots, bl.created_at
                FROM public.boarding_listings bl
                JOIN public.profiles p ON p.id = bl.owner_id
                WHERE bl.status = CAST('pending_review' AS public.listing_status)
                ORDER BY bl.created_at ASC, bl.id ASC
                """, (rs, row) -> {
            Object lat = rs.getObject("lat");
            Object lng = rs.getObject("lng");
            LocationDto location = lat == null || lng == null ? null
                    : new LocationDto(((Number) lat).doubleValue(), ((Number) lng).doubleValue());
            return new PendingListingRow(
                    UUID.fromString(rs.getString("id")),
                    UUID.fromString(rs.getString("owner_id")),
                    rs.getString("owner_display_name"),
                    rs.getString("title"),
                    rs.getString("description"),
                    rs.getString("address_line_1"),
                    rs.getString("address_line_2"),
                    rs.getString("city"),
                    rs.getString("district"),
                    rs.getString("location_label"),
                    location,
                    rs.getBigDecimal("price_amount"),
                    rs.getString("currency_code"),
                    GenderPolicy.valueOf(rs.getString("gender_policy")),
                    rs.getInt("total_slots"),
                    rs.getInt("available_slots"),
                    rs.getObject("created_at", OffsetDateTime.class));
        });
        return rows.stream()
                .map(row -> new AdminPendingListingDto(
                        row.id(), row.ownerId(), row.ownerDisplayName(), row.title(),
                        row.description(), row.addressLine1(), row.addressLine2(),
                        row.city(), row.district(), row.locationLabel(), row.location(),
                        row.priceAmount(), row.currencyCode(), row.genderPolicy(),
                        row.totalSlots(), row.availableSlots(), row.createdAt(),
                        findPhotos(row.id())))
                .toList();
    }

    private List<AdminPendingListingDto.Photo> findPhotos(UUID listingId) {
        return jdbc.query("""
                SELECT id, alt_text, sort_order, is_primary, is_approved
                FROM public.listing_photos
                WHERE listing_id = :listing_id
                ORDER BY sort_order, id
                """,
                java.util.Map.of("listing_id", listingId),
                (rs, row) -> new AdminPendingListingDto.Photo(
                        UUID.fromString(rs.getString("id")),
                        rs.getString("alt_text"),
                        rs.getInt("sort_order"),
                        rs.getBoolean("is_primary"),
                        rs.getBoolean("is_approved")));
    }

    public int approvePendingListing(UUID id) {
        return jdbc.update("""
                UPDATE public.boarding_listings
                SET status = CAST('published' AS public.listing_status),
                    published_at = COALESCE(published_at, CURRENT_TIMESTAMP),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = :id
                  AND status = CAST('pending_review' AS public.listing_status)
                """, java.util.Map.of("id", id));
    }

    public void approveListingPhotos(UUID listingId) {
        jdbc.update("""
                UPDATE public.listing_photos
                SET is_approved = true
                WHERE listing_id = :listing_id
                """, java.util.Map.of("listing_id", listingId));
    }

    public Optional<String> findStatus(UUID id) {
        List<String> statuses = jdbc.query("""
                SELECT status::text
                FROM public.boarding_listings
                WHERE id = :id
                """,
                java.util.Map.of("id", id),
                (rs, row) -> rs.getString(1));
        return statuses.stream().findFirst();
    }

    public Optional<String> findPhotoStoragePath(UUID listingId, UUID photoId) {
        List<String> paths = jdbc.query("""
                SELECT storage_path
                FROM public.listing_photos
                WHERE listing_id = :listing_id AND id = :photo_id
                """,
                java.util.Map.of("listing_id", listingId, "photo_id", photoId),
                (rs, row) -> rs.getString("storage_path"));
        return paths.stream().findFirst();
    }

    private record PendingListingRow(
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
            OffsetDateTime createdAt
    ) {
    }
}
