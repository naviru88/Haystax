import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe, isPlatformBrowser } from '@angular/common';
import { Component, DestroyRef, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AdminApiService } from '../services/admin-api.service';
import { HttpAdminApiService } from '../services/http-admin-api.service';
import { AdminPendingListing, AdminPendingListingPhoto } from '../models/pending-listing.model';
import { environment } from '../../../../environments/environment';

@Component({
  selector: 'app-admin-listing-approvals',
  imports: [DatePipe],
  templateUrl: './listing-approvals.component.html',
})
export class ListingApprovalsComponent implements OnDestroy {
  private readonly mockApi = inject(AdminApiService);
  private readonly httpApi = inject(HttpAdminApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly useMock = environment.useMockApi;
  readonly listings = signal<AdminPendingListing[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly approvalError = signal<string | null>(null);
  readonly approvedMessage = signal<string | null>(null);
  readonly approvingId = signal<string | null>(null);
  readonly photoUrls = signal<Record<string, string>>({});
  readonly photoErrors = signal<Record<string, string>>({});

  private readonly objectUrls = new Set<string>();

  constructor() {
    this.reload();
  }

  ngOnDestroy(): void {
    this.revokePhotoUrls();
  }

  reload(): void {
    this.revokePhotoUrls();
    this.loading.set(true);
    this.error.set(null);
    this.approvalError.set(null);
    this.approvedMessage.set(null);

    if (this.useMock) {
      const listings = this.mockApi.pendingListings();
      this.listings.set(listings);
      this.loading.set(false);
      this.loadPhotoPreviews(listings);
      return;
    }

    this.httpApi.fetchPendingListings().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: listings => {
        this.listings.set(listings);
        this.loading.set(false);
        this.loadPhotoPreviews(listings);
      },
      error: error => {
        this.error.set(this.errorMessage(error, 'Could not load pending listings.'));
        this.loading.set(false);
      },
    });
  }

  approve(listing: AdminPendingListing): void {
    if (this.approvingId()) return;
    this.approvingId.set(listing.id);
    this.approvalError.set(null);
    this.approvedMessage.set(null);

    if (this.useMock) {
      const approved = this.mockApi.approvePendingListing(listing.id);
      this.approvingId.set(null);
      if (!approved) {
        this.approvalError.set('This listing is no longer pending review. Refresh the queue.');
        return;
      }
      this.removeListing(listing.id);
      this.approvedMessage.set(`“${listing.title}” is now published.`);
      return;
    }

    this.httpApi.approvePendingListing(listing.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.removeListing(listing.id);
          this.approvedMessage.set(`“${listing.title}” is now published.`);
        },
        error: error => {
          this.approvalError.set(this.errorMessage(error, 'Could not approve this listing.'));
          this.approvingId.set(null);
        },
        complete: () => this.approvingId.set(null),
      });
  }

  photoKey(listingId: string, photoId: string): string {
    return `${listingId}:${photoId}`;
  }

  photoSrc(listingId: string, photo: AdminPendingListingPhoto): string | null {
    return photo.previewUrl ?? this.photoUrls()[this.photoKey(listingId, photo.id)] ?? null;
  }

  formatPrice(amount: number): string {
    return amount.toLocaleString('en-LK');
  }

  locationUrl(listing: AdminPendingListing): string | null {
    const location = listing.location;
    if (!location) return null;
    return `https://www.openstreetmap.org/?mlat=${location.lat}&mlon=${location.lng}#map=16/${location.lat}/${location.lng}`;
  }

  private loadPhotoPreviews(listings: AdminPendingListing[]): void {
    if (this.useMock || !this.isBrowser) return;
    for (const listing of listings) {
      for (const photo of listing.photos) {
        this.httpApi.fetchListingPhoto(listing.id, photo.id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: blob => {
              const url = URL.createObjectURL(blob);
              if (!this.listings().some(item => item.id === listing.id)) {
                URL.revokeObjectURL(url);
                return;
              }
              this.objectUrls.add(url);
              this.photoUrls.update(urls => ({
                ...urls,
                [this.photoKey(listing.id, photo.id)]: url,
              }));
            },
            error: () => {
              this.photoErrors.update(errors => ({
                ...errors,
                [this.photoKey(listing.id, photo.id)]: 'Photo preview could not be loaded.',
              }));
            },
          });
      }
    }
  }

  private removeListing(id: string): void {
    this.listings.update(listings => listings.filter(listing => listing.id !== id));
    const prefix = `${id}:`;
    const urls = this.photoUrls();
    const nextUrls: Record<string, string> = {};
    for (const [key, url] of Object.entries(urls)) {
      if (key.startsWith(prefix)) {
        URL.revokeObjectURL(url);
        this.objectUrls.delete(url);
      } else {
        nextUrls[key] = url;
      }
    }
    this.photoUrls.set(nextUrls);
  }

  private revokePhotoUrls(): void {
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
    this.objectUrls.clear();
    this.photoUrls.set({});
    this.photoErrors.set({});
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { detail?: unknown; message?: unknown } | null;
      if (typeof body?.detail === 'string') return body.detail;
      if (typeof body?.message === 'string') return body.message;
    }
    return fallback;
  }
}
