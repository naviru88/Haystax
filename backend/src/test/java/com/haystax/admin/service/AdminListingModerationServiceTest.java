package com.haystax.admin.service;

import com.haystax.admin.dto.AdminPendingListingDto;
import com.haystax.admin.repository.AdminListingModerationRepository;
import com.haystax.owner.storage.PhotoStorage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminListingModerationServiceTest {

    private AdminListingModerationRepository repository;
    private PhotoStorage photoStorage;
    private AdminListingModerationService service;

    @BeforeEach
    void setUp() {
        repository = mock(AdminListingModerationRepository.class);
        photoStorage = mock(PhotoStorage.class);
        service = new AdminListingModerationService(repository, photoStorage);
    }

    @Test
    void pendingListingsReturnsRepositoryResults() {
        AdminPendingListingDto listing = new AdminPendingListingDto(
                UUID.randomUUID(), UUID.randomUUID(), "Owner",
                "Boarding House", "Description", "12 Main Road", null,
                "Colombo", null, null, null, null, "LKR", null,
                2, 1, null, List.of());
        when(repository.findPendingListings()).thenReturn(List.of(listing));

        assertEquals(List.of(listing), service.pendingListings());
    }

    @Test
    void approveUpdatesOnlyPendingListing() {
        UUID id = UUID.randomUUID();
        when(repository.approvePendingListing(id)).thenReturn(1);

        service.approve(id);

        verify(repository).approvePendingListing(id);
        verify(repository).approveListingPhotos(id);
    }

    @Test
    void approveReturnsNotFoundForUnknownListing() {
        UUID id = UUID.randomUUID();
        when(repository.approvePendingListing(id)).thenReturn(0);
        when(repository.findStatus(id)).thenReturn(Optional.empty());

        ResponseStatusException error = assertThrows(
                ResponseStatusException.class, () -> service.approve(id));

        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
    }

    @Test
    void approveRejectsListingsThatAreNoLongerPending() {
        UUID id = UUID.randomUUID();
        when(repository.approvePendingListing(id)).thenReturn(0);
        when(repository.findStatus(id)).thenReturn(Optional.of("published"));

        ResponseStatusException error = assertThrows(
                ResponseStatusException.class, () -> service.approve(id));

        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
    }

    @Test
    void photoContentLoadsOnlyPhotoForRequestedListing() {
        UUID listingId = UUID.randomUUID();
        UUID photoId = UUID.randomUUID();
        var resource = new ByteArrayResource(new byte[]{1, 2, 3});
        when(repository.findPhotoStoragePath(listingId, photoId))
                .thenReturn(Optional.of("listing/photo.png"));
        when(photoStorage.load("listing/photo.png")).thenReturn(resource);

        var content = service.photoContent(listingId, photoId);

        assertSame(resource, content.resource());
        assertEquals("image/png", content.contentType());
        verify(repository).findPhotoStoragePath(listingId, photoId);
    }
}
