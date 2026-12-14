package com.haystax.engagement.controller;

import com.haystax.engagement.dto.ContactDto;
import com.haystax.engagement.dto.ConversationSummaryDto;
import com.haystax.engagement.service.MessagingService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/engagement/conversations")
public class ConversationController {

    private final MessagingService messagingService;

    public ConversationController(MessagingService messagingService) {
        this.messagingService = messagingService;
    }

    @GetMapping
    public ResponseEntity<List<ConversationSummaryDto>> listMine() {
        return ResponseEntity.ok(messagingService.getConversationsForCurrentUser());
    }

    @GetMapping("/contacts")
    public ResponseEntity<List<ContactDto>> listContacts() {
        return ResponseEntity.ok(messagingService.listContactsForCurrentUser());
    }

    @PostMapping
    public ResponseEntity<ConversationSummaryDto> startOrGet(@RequestBody StartConversationRequest request) {
        return ResponseEntity.ok(messagingService.startOrGetConversation(
                request.listingId(), request.recipientId()));
    }

    public record StartConversationRequest(UUID listingId, UUID recipientId) {
    }
}
