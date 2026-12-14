package com.haystax.engagement;

import com.haystax.engagement.adapter.FixtureListingContractClient;
import com.haystax.engagement.adapter.ListingContractClient;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class FixtureListingContractClientTest {

    @Test
    void resolvesOwnerFromBoardingListingsTable() {
        DriverManagerDataSource ds = new DriverManagerDataSource(
                "jdbc:h2:mem:listing-contract-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", "");
        JdbcTemplate jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE SCHEMA IF NOT EXISTS public");
        jdbc.execute("CREATE TABLE IF NOT EXISTS public.boarding_listings (id UUID PRIMARY KEY, owner_id UUID NOT NULL)");

        UUID listingId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        jdbc.update("INSERT INTO public.boarding_listings (id, owner_id) VALUES (?, ?)", listingId, ownerId);

        FixtureListingContractClient dbClient = new FixtureListingContractClient(singleProvider(jdbc));

        ListingContractClient.ListingOwner result = dbClient.getListingOwner(listingId);
        assertEquals(listingId, result.listingId());
        assertEquals(ownerId, result.ownerId());
    }

    @Test
    void fallsBackToFixtureMapAndThrowsWhenUnknown() {
        FixtureListingContractClient client = new FixtureListingContractClient();

        UUID fixtureListing = UUID.fromString("22222222-0000-0000-0000-000000000101");
        ListingContractClient.ListingOwner fixture = client.getListingOwner(fixtureListing);
        assertEquals(UUID.fromString("44444444-0000-0000-0000-000000000002"), fixture.ownerId());

        assertThrows(IllegalArgumentException.class, () -> client.getListingOwner(UUID.randomUUID()));
    }

    private static org.springframework.beans.factory.ObjectProvider<JdbcTemplate> singleProvider(JdbcTemplate jdbc) {
        return new org.springframework.beans.factory.ObjectProvider<>() {
            @Override public JdbcTemplate getObject() { return jdbc; }
            @Override public JdbcTemplate getObject(Object... args) { return jdbc; }
            @Override public JdbcTemplate getIfAvailable() { return jdbc; }
            @Override public JdbcTemplate getIfUnique() { return jdbc; }
        };
    }
}
