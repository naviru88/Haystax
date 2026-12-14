import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { MessagingComponent } from './messaging.component';
import { EngagementApiService } from '../services/engagement-api.service';
import { of } from 'rxjs';
import { ConversationSummary, DirectMessage } from '../../../core/models/message.model';
import { NotificationItem } from '../../../core/models/notification.model';

describe('MessagingComponent', () => {
  let component: MessagingComponent;
  let fixture: ComponentFixture<MessagingComponent>;
  let apiServiceMock: any;

  const mockThreads: ConversationSummary[] = [
    {
      id: 'c1111111-0000-0000-0000-000000000001',
      listingId: 'b1111111-0000-0000-0000-000000000101',
      listingTitle: 'GreenVilla Boarding',
      otherParticipantId: 'u1111111-0000-0000-0000-000000000002',
      otherParticipantName: 'Kavinda Silva',
      otherParticipantRole: 'Owner',
      lastMessage: 'Hello owner',
      lastMessageAt: '2026-10-01T10:00:00Z',
      status: 'open'
    }
  ];

  const mockMessages: DirectMessage[] = [
    {
      id: 'm-1',
      type: 'MESSAGE',
      conversationId: 'c1111111-0000-0000-0000-000000000001',
      senderId: 'u1111111-0000-0000-0000-000000000001',
      recipientId: 'u1111111-0000-0000-0000-000000000002',
      content: 'Hello owner',
      isRead: true,
      createdAt: '2026-10-01T10:00:00Z'
    }
  ];

  const mockNotifications: NotificationItem[] = [
    {
      id: 'n-1',
      recipientId: 'u1111111-0000-0000-0000-000000000001',
      type: 'BOOKING_CONFIRMED',
      title: 'Booking Approved',
      body: 'Your booking has been approved',
      isRead: false,
      createdAt: '2026-10-01T11:00:00Z'
    }
  ];

  beforeEach(async () => {
    apiServiceMock = {
      getCurrentUserId: vi.fn().mockReturnValue(of('u1111111-0000-0000-0000-000000000001')),
      getConversations: vi.fn().mockReturnValue(of(mockThreads)),
      getContacts: vi.fn().mockReturnValue(of([{ id: 'u-3', displayName: 'Nimal', role: 'Owner' }])),
      startConversation: vi.fn().mockReturnValue(of(mockThreads[0])),
      getMessages: vi.fn().mockReturnValue(of({ content: mockMessages, page: { page: 0, size: 20, totalElements: 1, totalPages: 1 } })),
      sendMessage: vi.fn(),
      getNotifications: vi.fn().mockReturnValue(of({ content: mockNotifications, page: { page: 0, size: 20, totalElements: 1, totalPages: 1 } })),
      markNotificationRead: vi.fn().mockReturnValue(of({ ...mockNotifications[0], isRead: true })),
      markAllNotificationsRead: vi.fn().mockReturnValue(of({ markedCount: 1 }))
    };

    await TestBed.configureTestingModule({
      imports: [MessagingComponent],
      providers: [
        { provide: EngagementApiService, useValue: apiServiceMock },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(MessagingComponent);
    component = fixture.componentInstance;
  });

  it('should load conversations, messages, and notifications on initialization', () => {
    fixture.detectChanges();
    expect(component.threads().length).toBe(1);
    expect(component.selectedThread()?.id).toBe(mockThreads[0].id);
    expect(component.messages().length).toBe(1);
    expect(component.notifications().length).toBe(1);
    expect(component.loadingMessages()).toBeFalsy();
  });

  it('should send a message and append to stream', () => {
    fixture.detectChanges();
    component.newMessageContent = 'New message content';

    const sentMessage: DirectMessage = {
      id: 'm-2',
      type: 'MESSAGE',
      conversationId: component.selectedThread()!.id,
      senderId: component.currentUserId,
      recipientId: component.selectedThread()!.otherParticipantId,
      content: 'New message content',
      isRead: false,
      createdAt: '2026-10-01T12:00:00Z'
    };
    apiServiceMock.sendMessage.mockReturnValue(of(sentMessage));

    component.sendMessage();

    expect(component.messages().length).toBe(2);
    expect(component.newMessageContent).toBe('');
  });

  it('should mark a notification as read and support mark all read', () => {
    fixture.detectChanges();
    const notif = component.notifications()[0];
    component.markNotificationRead(notif);

    expect(component.notifications()[0].isRead).toBeTruthy();
    expect(apiServiceMock.markNotificationRead).toHaveBeenCalledWith('n-1');

    component.markAllNotificationsRead();
    expect(apiServiceMock.markAllNotificationsRead).toHaveBeenCalled();
  });

  it('should open notifications tab when tab=notifications query param is present', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [MessagingComponent],
      providers: [
        { provide: EngagementApiService, useValue: apiServiceMock },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ tab: 'notifications' }) } } }
      ]
    }).compileComponents();

    const f = TestBed.createComponent(MessagingComponent);
    f.detectChanges();

    expect(f.componentInstance.activeTab()).toBe('notifications');
    expect((f.nativeElement as HTMLElement).textContent).toContain('Booking Approved');
  });

  it('should start conversation when listingId query param is present', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [MessagingComponent],
      providers: [
        { provide: EngagementApiService, useValue: apiServiceMock },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ listingId: 'b1111111-0000-0000-0000-000000000101' }) } } }
      ]
    }).compileComponents();

    const f = TestBed.createComponent(MessagingComponent);
    f.detectChanges();

    expect(apiServiceMock.startConversation).toHaveBeenCalledWith({ listingId: 'b1111111-0000-0000-0000-000000000101' });
  });
});
