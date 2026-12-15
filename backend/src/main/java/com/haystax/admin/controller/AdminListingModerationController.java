package com.haystax.admin.controller;

import com.haystax.admin.dto.AdminPendingListingDto;
import com.haystax.admin.service.AdminListingModerationService;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin/listings")
public class AdminListingModerationController {

    private final AdminListingModerationService moderationService;

    public AdminListingModerationController(AdminListingModerationService moderationService) {
        this.moderationService = moderationService;
    }

    @GetMapping("/pending")
    public List<AdminPendingListingDto> pendingListings() {
        return moderationService.pendingListings();
    }

    @PostMapping("/{id}/approve")
    public ResponseEntity<Void> approve(@PathVariable UUID id) {
        moderationService.approve(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/photos/{photoId}/content")
    public ResponseEntity<Resource> photoContent(@PathVariable UUID id,
                                                 @PathVariable UUID photoId) {
        AdminListingModerationService.PhotoContent photo =
                moderationService.photoContent(id, photoId);
        return ResponseEntity.status(HttpStatus.OK)
                .header(HttpHeaders.CONTENT_TYPE, photo.contentType())
                .body(photo.resource());
    }
}
