package com.haystax.engagement.adapter;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@Component
public class FixtureListingContractClient implements ListingContractClient {
    private static final UUID OWNER_ID = UUID.fromString("44444444-0000-0000-0000-000000000002");
    private static final Map<UUID, UUID> LISTING_OWNERS = Map.of(
            UUID.fromString("22222222-0000-0000-0000-000000000101"), OWNER_ID,
            UUID.fromString("22222222-0000-0000-0000-000000000102"), OWNER_ID,
            UUID.fromString("22222222-0000-0000-0000-000000000103"), OWNER_ID
    );

    private final JdbcTemplate jdbcTemplate;

    public FixtureListingContractClient() {
        this.jdbcTemplate = null;
    }

    @Autowired
    public FixtureListingContractClient(ObjectProvider<JdbcTemplate> jdbcTemplateProvider) {
        this.jdbcTemplate = jdbcTemplateProvider.getIfAvailable();
    }

    @Override
    public ListingOwner getListingOwner(UUID listingId) {
        if (jdbcTemplate != null) {
            try {
                List<UUID> owners = jdbcTemplate.query(
                        "SELECT owner_id FROM public.boarding_listings WHERE id = ?",
                        (rs, rowNum) -> UUID.fromString(rs.getString("owner_id")),
                        listingId
                );
                if (!owners.isEmpty()) {
                    return new ListingOwner(listingId, owners.get(0));
                }
            } catch (DataAccessException ignored) {
                // Fall back to fixture map when boarding_listings is absent (e.g., H2 tests)
            }
        }
        UUID ownerId = LISTING_OWNERS.get(listingId);
        if (ownerId == null) {
            throw new IllegalArgumentException("Listing was not found: " + listingId);
        }
        return new ListingOwner(listingId, ownerId);
    }
}
