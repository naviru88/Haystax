import { Component, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { CommonModule, DatePipe, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { EngagementApiService } from '../services/engagement-api.service';
import { ConversationSummary, DirectMessage, MessagingContact } from '../../../core/models/message.model';
import { NotificationItem } from '../../../core/models/notification.model';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { StateViewComponent } from '../../../shared/components/state-view/state-view.component';
import { SkeletonCardComponent } from '../../../shared/components/skeleton-card/skeleton-card.component';

@Component({
  selector: 'app-messaging',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DatePipe,
    PageHeaderComponent,
    StateViewComponent,
    SkeletonCardComponent
  ],
  templateUrl: './messaging.component.html'
})
export class MessagingComponent implements OnInit {
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly platformId = inject(PLATFORM_ID);

  readonly activeTab = signal<'messages' | 'notifications'>('messages');

  readonly threads = signal<ConversationSummary[]>([]);
  readonly selectedThread = signal<ConversationSummary | null>(null);
  readonly messages = signal<DirectMessage[]>([]);
  readonly notifications = signal<NotificationItem[]>([]);
  readonly contacts = signal<MessagingContact[]>([]);

  readonly loadingThreads = signal(true);
  readonly loadingMessages = signal(false);
  readonly loadingNotifications = signal(true);
  readonly sendingMessage = signal(false);
  readonly showNewChat = signal(false);
  readonly errorMessage = signal('');

  readonly unreadNotificationsCount = computed(
    () => this.notifications().filter(n => !n.isRead).length
  );

  newMessageContent = '';
  selectedContactId = '';
  currentUserId = '';

  constructor(private apiService: EngagementApiService) {}

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const params = this.route?.snapshot.queryParamMap;
    if (params?.get('tab') === 'notifications') {
      this.activeTab.set('notifications');
    }

    const listingId = params?.get('listingId');

    this.loadNotifications();

    this.apiService.getCurrentUserId().subscribe({
      next: (id) => {
        this.currentUserId = id;
        if (listingId) {
          this.startConversation({ listingId });
        } else {
          this.loadConversations();
        }
      },
      error: () => {
        this.loadingThreads.set(false);
        this.loadingMessages.set(false);
      }
    });
  }

  loadConversations(selectId?: string): void {
    this.loadingThreads.set(true);
    this.apiService.getConversations().subscribe({
      next: (list) => {
        this.threads.set(list);
        this.loadingThreads.set(false);
        const target = selectId
          ? list.find(t => t.id === selectId) ?? list[0] ?? null
          : this.selectedThread()
            ? list.find(t => t.id === this.selectedThread()!.id) ?? list[0] ?? null
            : list[0] ?? null;

        if (target) {
          this.selectThread(target);
        } else {
          this.selectedThread.set(null);
          this.messages.set([]);
        }
      },
      error: () => {
        this.loadingThreads.set(false);
        this.errorMessage.set('Could not load conversations.');
      }
    });
  }

  toggleNewChat(): void {
    const next = !this.showNewChat();
    this.showNewChat.set(next);
    if (next && this.contacts().length === 0) {
      this.apiService.getContacts().subscribe({
        next: (list) => this.contacts.set(list),
        error: () => this.contacts.set([])
      });
    }
  }

  startConversationWithSelectedContact(): void {
    if (!this.selectedContactId) return;
    this.startConversation({ recipientId: this.selectedContactId });
    this.selectedContactId = '';
    this.showNewChat.set(false);
  }

  startConversation(payload: { listingId?: string; recipientId?: string }): void {
    this.errorMessage.set('');
    this.loadingThreads.set(true);
    this.apiService.startConversation(payload).subscribe({
      next: (conv) => {
        this.activeTab.set('messages');
        this.loadConversations(conv.id);
      },
      error: (err) => {
        this.loadingThreads.set(false);
        this.errorMessage.set(err?.message || 'Could not start conversation.');
        this.loadConversations();
      }
    });
  }

  selectThread(thread: ConversationSummary): void {
    this.selectedThread.set(thread);
    this.loadMessages(thread.id);
  }

  loadMessages(conversationId = this.selectedThread()?.id): void {
    if (!conversationId) {
      this.messages.set([]);
      this.loadingMessages.set(false);
      return;
    }
    this.loadingMessages.set(true);
    this.apiService.getMessages(conversationId).subscribe({
      next: (data) => {
        this.messages.set(data?.content || []);
        this.loadingMessages.set(false);
      },
      error: () => {
        this.loadingMessages.set(false);
      }
    });
  }

  loadNotifications(): void {
    this.loadingNotifications.set(true);
    this.apiService.getNotifications().subscribe({
      next: (data) => {
        this.notifications.set(data?.content || []);
        this.loadingNotifications.set(false);
      },
      error: () => {
        this.loadingNotifications.set(false);
      }
    });
  }

  sendMessage(): void {
    const thread = this.selectedThread();
    const content = this.newMessageContent.trim();
    if (!thread || !content || this.sendingMessage()) return;

    this.sendingMessage.set(true);
    this.errorMessage.set('');
    this.apiService.sendMessage({ conversationId: thread.id, content }).subscribe({
      next: (msg) => {
        this.messages.update(list => [...list, msg]);
        this.threads.update(list =>
          list.map(t => t.id === thread.id
            ? { ...t, lastMessage: content, lastMessageAt: msg.createdAt }
            : t)
        );
        this.newMessageContent = '';
        this.sendingMessage.set(false);
      },
      error: (err) => {
        this.sendingMessage.set(false);
        this.errorMessage.set(err?.message ? `Could not send message: ${err.message}` : 'Could not send message.');
      }
    });
  }

  markNotificationRead(notif: NotificationItem): void {
    this.apiService.markNotificationRead(notif.id).subscribe({
      next: (updated) => {
        this.notifications.update(list =>
          list.map(n => n.id === notif.id ? { ...n, ...updated, isRead: true } : n)
        );
      }
    });
  }

  markAllNotificationsRead(): void {
    this.apiService.markAllNotificationsRead().subscribe({
      next: () => {
        const now = new Date().toISOString();
        this.notifications.update(list =>
          list.map(n => n.isRead ? n : { ...n, isRead: true, readAt: now })
        );
      }
    });
  }

  openNotificationConversation(notif: NotificationItem): void {
    if (!notif.isRead) {
      this.markNotificationRead(notif);
    }
    if (notif.conversationId) {
      this.activeTab.set('messages');
      const existing = this.threads().find(t => t.id === notif.conversationId);
      if (existing) {
        this.selectThread(existing);
      } else {
        this.loadConversations(notif.conversationId);
      }
    }
  }
}
