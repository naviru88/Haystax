package com.haystax.engagement;

import com.haystax.engagement.adapter.ListingContractClient;
import com.haystax.engagement.auth.RequestScopedCurrentUser;
import com.haystax.engagement.dto.ConversationSummaryDto;
import com.haystax.engagement.dto.MessageDto;
import com.haystax.engagement.entity.MessageEntity;
import com.haystax.engagement.event.EngagementEventBus;
import com.haystax.engagement.event.MessageCreatedEvent;
import com.haystax.engagement.repository.ConversationParticipantRepository;
import com.haystax.engagement.repository.MessageRepository;
import com.haystax.engagement.service.MessagingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MessagingServiceTest {

    private MessageRepository messageRepository;
    private EngagementEventBus eventBus;
    private RequestScopedCurrentUser currentUser;
    private ConversationParticipantRepository participantRepository;
    private ListingContractClient listingClient;
    private JdbcTemplate jdbcTemplate;
    private MessagingService service;

    private final UUID userA = UUID.randomUUID();
    private final UUID userB = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        messageRepository = mock(MessageRepository.class);
        eventBus = mock(EngagementEventBus.class);
        currentUser = new RequestScopedCurrentUser();
        participantRepository = mock(ConversationParticipantRepository.class);
        listingClient = mock(ListingContractClient.class);

        DriverManagerDataSource ds = new DriverManagerDataSource(
                "jdbc:h2:mem:messaging-service-test-" + UUID.randomUUID() + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
                "sa", "");
        jdbcTemplate = new JdbcTemplate(ds);
        jdbcTemplate.execute("CREATE SCHEMA IF NOT EXISTS public");
        jdbcTemplate.execute("CREATE TABLE public.profiles (id UUID PRIMARY KEY, display_name VARCHAR(120), is_owner BOOLEAN, is_admin BOOLEAN, is_suspended BOOLEAN)");
        jdbcTemplate.execute("CREATE TABLE public.boarding_listings (id UUID PRIMARY KEY, owner_id UUID, title VARCHAR(160))");
        jdbcTemplate.execute("CREATE TABLE public.conversations (id UUID PRIMARY KEY, listing_id UUID, tenancy_request_id UUID, status VARCHAR(32), created_by UUID, created_at TIMESTAMP WITH TIME ZONE, updated_at TIMESTAMP WITH TIME ZONE, last_message_at TIMESTAMP WITH TIME ZONE)");
        jdbcTemplate.execute("CREATE TABLE public.conversation_participants (conversation_id UUID, user_id UUID, participant_role VARCHAR(32), joined_at TIMESTAMP WITH TIME ZONE, PRIMARY KEY (conversation_id, user_id))");
        jdbcTemplate.execute("CREATE TABLE public.messages (id UUID PRIMARY KEY, conversation_id UUID, sender_id UUID, body TEXT, sent_at TIMESTAMP WITH TIME ZONE, deleted_at TIMESTAMP WITH TIME ZONE)");

        jdbcTemplate.update("INSERT INTO public.profiles VALUES (?, 'Tenant One', false, false, false)", userA);
        jdbcTemplate.update("INSERT INTO public.profiles VALUES (?, 'Owner Two', true, false, false)", userB);

        service = new MessagingService(
                messageRepository,
                eventBus,
                currentUser,
                participantRepository,
                providerOf(jdbcTemplate),
                providerOf(listingClient)
        );
    }

    @Test
    void startOrGetConversationCreatesAndReusesThread() {
        currentUser.set(userA, "TENANT");

        ConversationSummaryDto created = service.startOrGetConversation(null, userB);
        assertNotNull(created.id());
        assertEquals("Owner Two", created.otherParticipantName());
        assertEquals("Owner", created.otherParticipantRole());

        ConversationSummaryDto reused = service.startOrGetConversation(null, userB);
        assertEquals(created.id(), reused.id());

        List<ConversationSummaryDto> mine = service.getConversationsForCurrentUser();
        assertEquals(1, mine.size());
        assertEquals(created.id(), mine.get(0).id());
    }

    @Test
    void startConversationRejectsMessagingSelf() {
        currentUser.set(userA, "TENANT");
        assertThrows(IllegalArgumentException.class, () -> service.startOrGetConversation(null, userA));
    }

    @Test
    void sendMessagePersistsAndPublishesNotificationEvent() {
        currentUser.set(userA, "TENANT");
        UUID convId = UUID.randomUUID();
        when(participantRepository.findUserIdsByConversationId(convId)).thenReturn(List.of(userA, userB));
        when(messageRepository.save(any(MessageEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        MessageDto payload = new MessageDto();
        payload.setConversationId(convId.toString());
        payload.setContent("Hello there!");

        MessageDto sent = service.sendMessage(payload);

        assertEquals("Hello there!", sent.getContent());
        assertEquals(userA.toString(), sent.getSenderId());
        assertEquals(userB.toString(), sent.getRecipientId());
        verify(eventBus).publish(any(MessageCreatedEvent.class));
    }

    @Test
    void sendMessageRejectsBlankContent() {
        currentUser.set(userA, "TENANT");
        MessageDto payload = new MessageDto();
        payload.setConversationId(UUID.randomUUID().toString());
        payload.setContent("   ");

        assertThrows(IllegalArgumentException.class, () -> service.sendMessage(payload));
    }

    private static <T> ObjectProvider<T> providerOf(T instance) {
        return new ObjectProvider<>() {
            @Override public T getObject() { return instance; }
            @Override public T getObject(Object... args) { return instance; }
            @Override public T getIfAvailable() { return instance; }
            @Override public T getIfUnique() { return instance; }
        };
    }
}
