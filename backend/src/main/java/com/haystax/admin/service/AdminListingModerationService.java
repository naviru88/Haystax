package com.haystax.admin.service;

import com.haystax.admin.dto.AdminPendingListingDto;
import com.haystax.admin.repository.AdminListingModerationRepository;
import com.haystax.owner.storage.PhotoStorage;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@Service
public class AdminListingModerationService {

    private final AdminListingModerationRepository repository;
    private final PhotoStorage photoStorage;

    public AdminListingModerationService(AdminListingModerationRepository repository,
                                         PhotoStorage photoStorage) {
        this.repository = repository;
        this.photoStorage = photoStorage;
    }

    public List<AdminPendingListingDto> pendingListings() {
        return repository.findPendingListings();
    }

    @Transactional
    public void approve(UUID id) {
        if (repository.approvePendingListing(id) == 1) {
            repository.approveListingPhotos(id);
            return;
        }
        String status = repository.findStatus(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Listing not found."));
        throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Only pending listings can be approved (current status: " + status + ").");
    }

    public PhotoContent photoContent(UUID listingId, UUID photoId) {
        String storagePath = repository.findPhotoStoragePath(listingId, photoId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Listing photo not found."));
        return new PhotoContent(photoStorage.load(storagePath), contentTypeFor(storagePath));
    }

    private static String contentTypeFor(String storagePath) {
        String lower = storagePath.toLowerCase();
        if (lower.endsWith(".png")) {
            return "image/png";
        }
        if (lower.endsWith(".webp")) {
            return "image/webp";
        }
        return "image/jpeg";
    }

    public record PhotoContent(Resource resource, String contentType) {
    }
}
