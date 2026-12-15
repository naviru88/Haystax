package com.haystax.engagement.event;

import com.haystax.config.RabbitMQConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.function.Consumer;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@Component
@ConditionalOnProperty(name = "engagement.event-bus", havingValue = "rabbit")
public class RabbitMqEngagementEventBus implements EngagementEventBus {
    private static final Logger log = LoggerFactory.getLogger(RabbitMqEngagementEventBus.class);

    private final RabbitTemplate rabbitTemplate;
    private final Map<String, List<Consumer<EngagementEvent>>> handlers = new ConcurrentHashMap<>();

    public RabbitMqEngagementEventBus(RabbitTemplate rabbitTemplate) {
        this.rabbitTemplate = rabbitTemplate;
    }

    @Override
    public void publish(EngagementEvent event) {
        try {
            rabbitTemplate.convertAndSend(
                    RabbitMQConfig.EXCHANGE_NAME,
                    event.eventType(),
                    event
            );
        } catch (Exception ex) {
            log.warn("Failed to publish RabbitMQ event {}: {}", event.eventType(), ex.getMessage());
        }
        for (Consumer<EngagementEvent> handler : handlers.getOrDefault(event.eventType(), List.of())) {
            handler.accept(event);
        }
    }

    @Override
    public void subscribe(String eventType, Consumer<EngagementEvent> handler) {
        handlers.computeIfAbsent(eventType, ignored -> new CopyOnWriteArrayList<>()).add(handler);
    }
}
