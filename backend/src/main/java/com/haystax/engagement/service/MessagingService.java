package com.haystax.engagement.service;

import com.haystax.engagement.adapter.ListingContractClient;
import com.haystax.engagement.auth.RequestScopedCurrentUser;
import com.haystax.engagement.dto.ContactDto;
import com.haystax.engagement.dto.ConversationSummaryDto;
import com.haystax.engagement.dto.MessageDto;
import com.haystax.engagement.entity.MessageEntity;
import com.haystax.engagement.event.EngagementEventBus;
import com.haystax.engagement.event.MessageCreatedEvent;
import com.haystax.engagement.repository.ConversationParticipantRepository;
import com.haystax.engagement.repository.MessageRepository;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

@Service
public class MessagingService {

    private final MessageRepository messageRepository;
    private final EngagementEventBus eventBus;
    private final RequestScopedCurrentUser currentUser;
    private final ConversationParticipantRepository participantRepository;
    private final JdbcTemplate jdbcTemplate;
    private final ListingContractClient listingClient;

    public MessagingService(MessageRepository messageRepository,
                            EngagementEventBus eventBus,
                            RequestScopedCurrentUser currentUser,
                            ConversationParticipantRepository participantRepository) {
        this.messageRepository = messageRepository;
        this.eventBus = eventBus;
        this.currentUser = currentUser;
        this.participantRepository = participantRepository;
        this.jdbcTemplate = null;
        this.listingClient = null;
    }

    @Autowired
    public MessagingService(MessageRepository messageRepository,
                            EngagementEventBus eventBus,
                            RequestScopedCurrentUser currentUser,
                            ConversationParticipantRepository participantRepository,
                            ObjectProvider<JdbcTemplate> jdbcTemplateProvider,
                            ObjectProvider<ListingContractClient> listingClientProvider) {
        this.messageRepository = messageRepository;
        this.eventBus = eventBus;
        this.currentUser = currentUser;
        this.participantRepository = participantRepository;
        this.jdbcTemplate = jdbcTemplateProvider.getIfAvailable();
        this.listingClient = listingClientProvider.getIfAvailable();
    }

    public List<ConversationSummaryDto> getConversationsForCurrentUser() {
        UUID userId = requireCurrentUser();
        if (jdbcTemplate == null) {
            return List.of();
        }
        String sql = """
                SELECT c.id,
                       c.listing_id,
                       bl.title AS listing_title,
                       other_cp.user_id AS other_user_id,
                       COALESCE(p.display_name, 'User') AS other_name,
                       CASE
                           WHEN p.is_owner = true OR UPPER(COALESCE(other_cp.participant_role, '')) = 'OWNER' THEN 'Owner'
                           ELSE 'Tenant'
                       END AS other_role,
                       (
                           SELECT m.body
                           FROM public.messages m
                           WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
                           ORDER BY m.sent_at DESC
                           LIMIT 1
                       ) AS last_message,
                       COALESCE(
                           (
                               SELECT m.sent_at
                               FROM public.messages m
                               WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
                               ORDER BY m.sent_at DESC
                               LIMIT 1
                           ),
                           c.last_message_at,
                           c.updated_at,
                           c.created_at
                       ) AS last_message_at,
                       c.status
                FROM public.conversations c
                JOIN public.conversation_participants me_cp
                  ON me_cp.conversation_id = c.id AND me_cp.user_id = ?
                JOIN public.conversation_participants other_cp
                  ON other_cp.conversation_id = c.id AND other_cp.user_id <> ?
                LEFT JOIN public.profiles p
                  ON p.id = other_cp.user_id
                LEFT JOIN public.boarding_listings bl
                  ON bl.id = c.listing_id
                ORDER BY last_message_at DESC
                """;
        return jdbcTemplate.query(sql, (rs, rowNum) -> new ConversationSummaryDto(
                UUID.fromString(rs.getString("id")),
                toUuid(rs.getString("listing_id")),
                rs.getString("listing_title"),
                UUID.fromString(rs.getString("other_user_id")),
                rs.getString("other_name"),
                rs.getString("other_role"),
                rs.getString("last_message"),
                toOffsetDateTime(rs.getObject("last_message_at")),
                rs.getString("status")
        ), userId, userId);
    }

    public List<ContactDto> listContactsForCurrentUser() {
        UUID userId = requireCurrentUser();
        if (jdbcTemplate == null) {
            return List.of();
        }
        String sql = """
                SELECT id,
                       COALESCE(NULLIF(TRIM(display_name), ''), 'User') AS display_name,
                       CASE
                           WHEN is_admin = true THEN 'Admin'
                           WHEN is_owner = true THEN 'Owner'
                           ELSE 'Tenant'
                       END AS role
                FROM public.profiles
                WHERE id <> ? AND COALESCE(is_suspended, false) = false
                ORDER BY display_name ASC
                LIMIT 50
                """;
        return jdbcTemplate.query(sql, (rs, rowNum) -> new ContactDto(
                UUID.fromString(rs.getString("id")),
                rs.getString("display_name"),
                rs.getString("role")
        ), userId);
    }

    @Transactional
    public ConversationSummaryDto startOrGetConversation(UUID listingId, UUID recipientId) {
        UUID userId = requireCurrentUser();
        if (jdbcTemplate == null) {
            throw new IllegalStateException("Conversation lookup requires database access");
        }
        if (listingId == null && recipientId == null) {
            throw new IllegalArgumentException("Either listingId or recipientId is required");
        }

        UUID otherUserId = recipientId;
        String otherRole = "TENANT";
        String myRole = "OWNER";

        if (listingId != null) {
            if (listingClient == null) {
                throw new IllegalStateException("Listing lookup is not available");
            }
            otherUserId = listingClient.getListingOwner(listingId).ownerId();
            if (otherUserId.equals(userId)) {
                throw new IllegalArgumentException("You cannot start a conversation with yourself on your own listing.");
            }
            otherRole = "OWNER";
            myRole = "TENANT";
        } else {
            if (otherUserId.equals(userId)) {
                throw new IllegalArgumentException("You cannot start a conversation with yourself.");
            }
            List<String> roles = jdbcTemplate.query(
                    "SELECT CASE WHEN is_owner = true THEN 'OWNER' ELSE 'TENANT' END AS role FROM public.profiles WHERE id = ?",
                    (rs, rowNum) -> rs.getString("role"),
                    otherUserId
            );
            if (roles.isEmpty()) {
                throw new IllegalArgumentException("Recipient user was not found");
            }
            otherRole = roles.get(0);
            List<String> myRoles = jdbcTemplate.query(
                    "SELECT CASE WHEN is_owner = true THEN 'OWNER' ELSE 'TENANT' END AS role FROM public.profiles WHERE id = ?",
                    (rs, rowNum) -> rs.getString("role"),
                    userId
            );
            myRole = myRoles.isEmpty() ? "TENANT" : myRoles.get(0);
        }

        List<UUID> existingIds;
        if (listingId != null) {
            existingIds = jdbcTemplate.query("""
                    SELECT c.id
                    FROM public.conversations c
                    JOIN public.conversation_participants cp1 ON cp1.conversation_id = c.id AND cp1.user_id = ?
                    JOIN public.conversation_participants cp2 ON cp2.conversation_id = c.id AND cp2.user_id = ?
                    WHERE c.listing_id = ?
                    ORDER BY c.created_at DESC
                    LIMIT 1
                    """, (rs, rowNum) -> UUID.fromString(rs.getString("id")), userId, otherUserId, listingId);
        } else {
            existingIds = jdbcTemplate.query("""
                    SELECT c.id
                    FROM public.conversations c
                    JOIN public.conversation_participants cp1 ON cp1.conversation_id = c.id AND cp1.user_id = ?
                    JOIN public.conversation_participants cp2 ON cp2.conversation_id = c.id AND cp2.user_id = ?
                    ORDER BY CASE WHEN c.listing_id IS NULL THEN 0 ELSE 1 END, c.created_at DESC
                    LIMIT 1
                    """, (rs, rowNum) -> UUID.fromString(rs.getString("id")), userId, otherUserId);
        }

        UUID conversationId;
        if (!existingIds.isEmpty()) {
            conversationId = existingIds.get(0);
        } else {
            conversationId = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            jdbcTemplate.update("""
                    INSERT INTO public.conversations (id, listing_id, status, created_by, created_at, updated_at)
                    VALUES (?, ?, 'open', ?, ?, ?)
                    """, conversationId, listingId, userId, now, now);
            jdbcTemplate.update("""
                    INSERT INTO public.conversation_participants (conversation_id, user_id, participant_role, joined_at)
                    VALUES (?, ?, ?, ?)
                    """, conversationId, userId, myRole, now);
            jdbcTemplate.update("""
                    INSERT INTO public.conversation_participants (conversation_id, user_id, participant_role, joined_at)
                    VALUES (?, ?, ?, ?)
                    """, conversationId, otherUserId, otherRole, now);
        }

        UUID targetId = conversationId;
        return getConversationsForCurrentUser().stream()
                .filter(c -> c.id().equals(targetId))
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Conversation could not be loaded"));
    }

    public List<MessageDto> getMessagesForConversation(UUID conversationId) {
        UUID viewerId = requireCurrentUser();
        List<UUID> participants = requireParticipants(conversationId);
        if (!participants.contains(viewerId)) {
            throw new SecurityException("You cannot access this conversation");
        }
        return messageRepository.findByConversationIdOrderBySentAtAsc(conversationId).stream()
                .map(message -> mapToDto(message, otherParticipant(participants, message.getSenderId())))
                .toList();
    }

    /** Persist first, then publish a notification event for each other participant. */
    @Transactional
    public MessageDto sendMessage(MessageDto dto) {
        UUID senderId = requireCurrentUser();
        if (dto.getConversationId() == null) {
            throw new IllegalArgumentException("conversationId is required");
        }
        if (dto.getContent() == null || dto.getContent().trim().isEmpty()) {
            throw new IllegalArgumentException("Message content is required");
        }
        UUID conversationId = UUID.fromString(dto.getConversationId());
        List<UUID> participants = requireParticipants(conversationId);
        if (!participants.contains(senderId)) {
            throw new SecurityException("You cannot send messages to this conversation");
        }
        List<UUID> recipients = participants.stream().filter(id -> !id.equals(senderId)).toList();
        if (recipients.isEmpty()) {
            throw new IllegalArgumentException("Conversation has no other participant");
        }

        MessageEntity entity = new MessageEntity();
        entity.setId(UUID.randomUUID());
        entity.setConversationId(conversationId);
        entity.setSenderId(senderId);
        entity.setBody(dto.getContent().trim());
        entity.setSentAt(OffsetDateTime.now());

        MessageEntity saved = messageRepository.save(entity);
        if (jdbcTemplate != null) {
            try {
                jdbcTemplate.update(
                        "UPDATE public.conversations SET last_message_at = ?, updated_at = ? WHERE id = ?",
                        saved.getSentAt(), saved.getSentAt(), conversationId);
            } catch (DataAccessException ignored) {
                // Ignore if conversations table is omitted in isolated JPA tests
            }
        }
        MessageDto result = mapToDto(saved, recipients.get(0));
        for (UUID recipientId : recipients) {
            eventBus.publish(new MessageCreatedEvent(
                    UUID.randomUUID(), 1, saved.getSentAt(), conversationId, senderId, recipientId, result));
        }
        return result;
    }

    private MessageDto mapToDto(MessageEntity entity, UUID recipientId) {
        MessageDto dto = new MessageDto();
        dto.setId(entity.getId().toString());
        dto.setType("MESSAGE");
        dto.setConversationId(entity.getConversationId().toString());
        dto.setSenderId(entity.getSenderId().toString());
        dto.setRecipientId(recipientId == null ? null : recipientId.toString());
        dto.setContent(entity.getBody());
        dto.setRead(false);
        dto.setCreatedAt(entity.getSentAt().toLocalDateTime());
        return dto;
    }

    private UUID requireCurrentUser() {
        UUID id = currentUser.getId();
        if (id == null) throw new SecurityException("Authentication is required");
        return id;
    }

    private List<UUID> requireParticipants(UUID conversationId) {
        List<UUID> participants = participantRepository.findUserIdsByConversationId(conversationId);
        if (participants.size() < 2) throw new IllegalArgumentException("Conversation was not found");
        return participants;
    }

    private UUID otherParticipant(List<UUID> participants, UUID senderId) {
        return participants.stream().filter(id -> !id.equals(senderId)).findFirst().orElse(null);
    }

    private static UUID toUuid(String raw) {
        return raw == null || raw.isBlank() ? null : UUID.fromString(raw);
    }

    private static OffsetDateTime toOffsetDateTime(Object obj) {
        if (obj == null) return null;
        if (obj instanceof OffsetDateTime odt) return odt;
        if (obj instanceof Timestamp ts) return ts.toInstant().atOffset(ZoneOffset.UTC);
        return OffsetDateTime.parse(obj.toString());
    }
}
