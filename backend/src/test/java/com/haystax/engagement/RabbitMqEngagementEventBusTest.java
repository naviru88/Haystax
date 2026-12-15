package com.haystax.engagement;

import com.haystax.config.RabbitMQConfig;
import com.haystax.engagement.dto.MessageDto;
import com.haystax.engagement.event.MessageCreatedEvent;
import com.haystax.engagement.event.RabbitMqEngagementEventBus;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.AmqpConnectException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.support.converter.MessageConverter;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;

class RabbitMqEngagementEventBusTest {

    @Test
    void jsonConverterSerializesMessageCreatedEventWithJavaTimeFields() {
        MessageConverter converter = new RabbitMQConfig().jsonMessageConverter();
        MessageDto dto = new MessageDto();
        dto.setId(UUID.randomUUID().toString());
        dto.setType("MESSAGE");
        dto.setConversationId(UUID.randomUUID().toString());
        dto.setSenderId(UUID.randomUUID().toString());
        dto.setRecipientId(UUID.randomUUID().toString());
        dto.setContent("Hello");
        dto.setCreatedAt(LocalDateTime.now());

        MessageCreatedEvent event = new MessageCreatedEvent(
                UUID.randomUUID(), 1, OffsetDateTime.now(),
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), dto
        );

        Message msg = converter.toMessage(event, new MessageProperties());
        assertNotNull(msg);
        assertTrue(msg.getBody().length > 0);
    }

    @Test
    void publishStillNotifiesLocalHandlersWhenAmqpBrokerFails() {
        RabbitTemplate template = mock(RabbitTemplate.class);
        doThrow(new AmqpConnectException(new RuntimeException("broker down")))
                .when(template).convertAndSend(anyString(), anyString(), any(Object.class));

        RabbitMqEngagementEventBus bus = new RabbitMqEngagementEventBus(template);
        AtomicBoolean handled = new AtomicBoolean(false);
        bus.subscribe("message.created", ev -> handled.set(true));

        MessageCreatedEvent event = new MessageCreatedEvent(
                UUID.randomUUID(), 1, OffsetDateTime.now(),
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "payload"
        );
        bus.publish(event);

        assertTrue(handled.get());
    }
}
