import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../../environments/environment';
import { TenancyRequest, CreateTenancyPayload } from '../../../core/models/tenancy.model';
import { DirectMessage, SendMessagePayload, ConversationSummary, MessagingContact } from '../../../core/models/message.model';
import { NotificationItem } from '../../../core/models/notification.model';
import { ReviewItem, ReviewCreateRequest, ReviewUpdateRequest, AnalyticsSummary, PageResponse } from '../../../core/models/review.model';

@Injectable({
  providedIn: 'root'
})
export class EngagementApiService {
  private readonly baseUrl = `${environment.apiBaseUrl}/api/engagement`;

  constructor(private http: HttpClient) {}

  /** Resolve the current identity through the versioned owner identity API. */
  public getCurrentUserId(): Observable<string> {
    return this.http.get<{ id: string }>(`${environment.apiBaseUrl}/api/owner/auth/me`)
      .pipe(map(me => me.id));
  }

  private getAuthHeaders(idempotencyKey?: string): HttpHeaders {
    let headers = new HttpHeaders();
    if (idempotencyKey) {
      headers = headers.set('Idempotency-Key', idempotencyKey);
    }
    return headers;
  }

  // --- Tenancies & Bookings ---

  public getBookings(page: number = 0, size: number = 20): Observable<PageResponse<TenancyRequest>> {
    const params = new HttpParams()
      .set('page', page.toString())
      .set('size', size.toString());

    return this.http.get<PageResponse<TenancyRequest>>(`${this.baseUrl}/tenancies`, {
      headers: this.getAuthHeaders(),
      params
    });
  }

  public createBooking(payload: CreateTenancyPayload, idempotencyKey?: string): Observable<TenancyRequest> {
    const body: any = {
      listingId: payload.listingId,
      moveInDate: payload.moveInDate,
      endDate: payload.endDate,
      notes: payload.notes
    };

    return this.http.post<TenancyRequest>(`${this.baseUrl}/tenancies`, body, {
      headers: this.getAuthHeaders(idempotencyKey)
    });
  }

  public getTenancy(tenancyId: string): Observable<TenancyRequest> {
    return this.http.get<TenancyRequest>(`${this.baseUrl}/tenancies/${tenancyId}`, {
      headers: this.getAuthHeaders()
    });
  }

  public updateTenancyStatus(tenancyId: string, status: string, notes?: string): Observable<TenancyRequest> {
    return this.http.patch<TenancyRequest>(`${this.baseUrl}/tenancies/${tenancyId}`, { status, notes }, {
      headers: this.getAuthHeaders()
    });
  }

  // --- Direct Messages & Conversations ---

  public getConversations(): Observable<ConversationSummary[]> {
    return this.http.get<ConversationSummary[]>(`${this.baseUrl}/conversations`, {
      headers: this.getAuthHeaders()
    });
  }

  public getContacts(): Observable<MessagingContact[]> {
    return this.http.get<MessagingContact[]>(`${this.baseUrl}/conversations/contacts`, {
      headers: this.getAuthHeaders()
    });
  }

  public startConversation(payload: { listingId?: string; recipientId?: string }): Observable<ConversationSummary> {
    return this.http.post<ConversationSummary>(`${this.baseUrl}/conversations`, payload, {
      headers: this.getAuthHeaders()
    });
  }

  public getMessages(conversationId: string, page = 0, size = 20): Observable<PageResponse<DirectMessage>> {
    const params = new HttpParams()
      .set('conversationId', conversationId)
      .set('page', page.toString())
      .set('size', size.toString());
    return this.http.get<PageResponse<DirectMessage>>(`${this.baseUrl}/messages`, {
      headers: this.getAuthHeaders(),
      params
    });
  }

  public sendMessage(payload: SendMessagePayload): Observable<DirectMessage> {
    const body = {
      conversationId: payload.conversationId,
      content: payload.content
    };
    return this.http.post<DirectMessage>(`${this.baseUrl}/messages`, body, {
      headers: this.getAuthHeaders()
    });
  }

  // --- Notifications ---

  public getNotifications(page = 0, size = 20, unreadOnly = false): Observable<PageResponse<NotificationItem>> {
    const params = new HttpParams()
      .set('page', page.toString())
      .set('size', size.toString())
      .set('unreadOnly', unreadOnly.toString());
    return this.http.get<PageResponse<NotificationItem>>(`${this.baseUrl}/notifications`, {
      headers: this.getAuthHeaders(),
      params,
    });
  }

  public markNotificationRead(notificationId: string): Observable<NotificationItem> {
    return this.http.post<NotificationItem>(`${this.baseUrl}/notifications/${notificationId}/read`, {}, {
      headers: this.getAuthHeaders()
    });
  }

  public markAllNotificationsRead(): Observable<{ markedCount: number }> {
    return this.http.post<{ markedCount: number }>(`${this.baseUrl}/notifications/read-all`, {}, {
      headers: this.getAuthHeaders()
    });
  }

  // --- Reviews & Ratings ---

  public getReviews(listingId: string, page: number = 0, size: number = 20): Observable<PageResponse<ReviewItem>> {
    const params = new HttpParams()
      .set('listingId', listingId)
      .set('page', page.toString())
      .set('size', size.toString());

    return this.http.get<PageResponse<ReviewItem>>(`${this.baseUrl}/reviews`, {
      headers: this.getAuthHeaders(),
      params
    });
  }

  public submitReview(payload: ReviewCreateRequest): Observable<ReviewItem> {
    return this.http.post<ReviewItem>(`${this.baseUrl}/reviews`, payload, {
      headers: this.getAuthHeaders()
    });
  }

  public updateReview(reviewId: string, payload: ReviewUpdateRequest): Observable<ReviewItem> {
    return this.http.put<ReviewItem>(`${this.baseUrl}/reviews/${reviewId}`, payload, {
      headers: this.getAuthHeaders()
    });
  }

  public deleteReview(reviewId: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/reviews/${reviewId}`, {
      headers: this.getAuthHeaders()
    });
  }

  public respondToReview(reviewId: string, body: string): Observable<ReviewItem> {
    return this.http.post<ReviewItem>(`${this.baseUrl}/reviews/${reviewId}/response`, { body }, {
      headers: this.getAuthHeaders()
    });
  }

  // --- Analytics Dashboard ---

  public getAnalyticsSummary(listingId: string, from?: string, to?: string): Observable<AnalyticsSummary> {
    let params = new HttpParams().set('listingId', listingId);
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);

    return this.http.get<AnalyticsSummary>(`${this.baseUrl}/analytics/summary`, {
      headers: this.getAuthHeaders(),
      params
    });
  }
}
