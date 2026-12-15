package com.haystax.owner;

import com.haystax.owner.dto.GenderPolicy;
import com.haystax.owner.dto.LocationDto;
import com.haystax.owner.repository.ListingWriteRepository;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ListingWriteRepositoryTest {

    @Test
    void insertListingUsesUuidReturnedByInsertStatement() {
        NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);
        ListingWriteRepository repo = new ListingWriteRepository(jdbc);
        UUID expectedId = UUID.randomUUID();
        when(jdbc.queryForObject(contains("RETURNING id"),
                any(MapSqlParameterSource.class), eq(UUID.class)))
                .thenReturn(expectedId);

        UUID id = repo.insertListing(
                UUID.randomUUID(), "Boarding House", "Description",
                "12 Lake Road", null, "Kandy", null, null,
                new LocationDto(7.29, 80.63), new BigDecimal("15000.00"),
                "LKR", GenderPolicy.any, 5, 3);

        assertEquals(expectedId, id);
    }

    @Test
    void replaceAmenitiesInsertsAndClearsRowsWithoutArrayInferenceError() {
        DriverManagerDataSource ds = new DriverManagerDataSource(
                "jdbc:h2:mem:listing-write-repo-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", "");
        NamedParameterJdbcTemplate jdbc = new NamedParameterJdbcTemplate(ds);
        jdbc.getJdbcTemplate().execute("CREATE SCHEMA IF NOT EXISTS public");
        jdbc.getJdbcTemplate().execute(
                "CREATE TABLE public.listing_amenities (listing_id UUID NOT NULL, amenity_id UUID NOT NULL, PRIMARY KEY (listing_id, amenity_id))"
        );

        ListingWriteRepository repo = new ListingWriteRepository(jdbc);
        UUID listingId = UUID.randomUUID();
        UUID a1 = UUID.randomUUID();
        UUID a2 = UUID.randomUUID();

        repo.replaceAmenities(listingId, List.of(a1, a2));
        assertEquals(2, repo.findAmenityIds(listingId).size());

        repo.replaceAmenities(listingId, List.of());
        assertEquals(0, repo.findAmenityIds(listingId).size());
    }
}
