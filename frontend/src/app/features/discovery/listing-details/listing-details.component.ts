import { Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DatePipe, DecimalPipe, isPlatformBrowser } from '@angular/common';
import { DiscoveryApiService } from '../services/discovery-api.service';
import { HttpDiscoveryApiService } from '../services/http-discovery-api.service';
import { Listing } from '../models/listing.model';
import { Review } from '../models/review.model';
import { environment } from '../../../../environments/environment';
import { OWNER_API } from '../../owner-identity/services/owner-api.interface';
import { SupabaseAuthService } from '../../owner-identity/services/supabase-auth.service';
import { RatingStarsComponent } from '../../../shared/components/rating-stars/rating-stars.component';
import { StateViewComponent } from '../../../shared/components/state-view/state-view.component';
import { LocationMapComponent } from '../../../shared/components/location-map/location-map.component';

@Component({
  selector: 'app-listing-details',
  imports: [
    RouterLink,
    DecimalPipe,
    DatePipe,
    RatingStarsComponent,
    StateViewComponent,
    LocationMapComponent,
  ],
  templateUrl: './listing-details.component.html',
})
export class ListingDetailsComponent {
  private readonly mockApi = inject(DiscoveryApiService);
  private readonly httpApi = inject(HttpDiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly ownerApi = inject(OWNER_API, { optional: true });
  private readonly supabase = inject(SupabaseAuthService, { optional: true });

  protected readonly Math = Math;

  readonly listing = signal<Listing | undefined>(undefined);
  readonly notFound = signal(false);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly activePhotoIndex = signal(0);

  readonly isAuthenticated = signal(false);
  readonly authChecked = signal(false);
  readonly loginPromptMessage = signal<string | null>(null);

  // Reviews for the current listing. Still mock-only (M3 owns the real API).
  readonly reviews = signal<Review[]>([]);

  // New-review form state.
  readonly formRating = signal<number>(0);
  readonly formBody = signal<string>('');
  readonly formError = signal<string | null>(null);

  readonly primaryPhoto = computed(() => {
    const l = this.listing();
    if (!l || l.photos.length === 0) return null;
    return l.photos[this.activePhotoIndex()] ?? l.photos[0];
  });

  readonly starOptions = [1, 2, 3, 4, 5] as const;

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      void this.resolveAuthState();
    }

    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.notFound.set(true);
      return;
    }

    if (environment.useMockApi) {
      const found = this.mockApi.getById(id);
      if (!found) {
        this.notFound.set(true);
      } else {
        this.listing.set(found);
        this.reviews.set(this.mockApi.getReviewsForListing(found.id));
      }
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    this.httpApi.fetchById(id).subscribe({
      next: (data) => {
        this.listing.set(data);
        this.loading.set(false);
      },
      error: (err) => {
        if (err?.status === 404) {
          this.notFound.set(true);
        } else {
          this.error.set('Failed to load listing. Is the backend running?');
          console.error('Listing fetch failed', err);
        }
        this.loading.set(false);
      },
    });
  }

  private async resolveAuthState(): Promise<void> {
    try {
      if (environment.useMockApi) {
        this.isAuthenticated.set(!!this.ownerApi?.getMockSessionUser());
      } else if (this.supabase) {
        const session = await this.supabase.restoreSession();
        this.isAuthenticated.set(!!session && this.supabase.isEmailConfirmed(session));
      } else {
        this.isAuthenticated.set(false);
      }
    } catch {
      this.isAuthenticated.set(false);
    } finally {
      this.authChecked.set(true);
    }
  }

  setActivePhoto(i: number): void {
    this.activePhotoIndex.set(i);
  }

  requestTenancy(): void {
    const l = this.listing();
    if (!l) return;
    if (!this.isAuthenticated()) {
      this.loginPromptMessage.set('Please sign in to request tenancy for this boarding.');
      return;
    }
    void this.router.navigate(['/booking'], { queryParams: { listingId: l.id } });
  }

  sendInquiry(): void {
    const l = this.listing();
    if (!l) return;
    if (!this.isAuthenticated()) {
      this.loginPromptMessage.set('Please sign in to send an inquiry to the owner.');
      return;
    }
    void this.router.navigate(['/messages'], { queryParams: { listingId: l.id } });
  }

  onReviewInteract(): void {
    if (!this.isAuthenticated()) {
      this.loginPromptMessage.set('Please sign in to leave a review for this boarding.');
    }
  }

  setFormRating(n: number): void {
    if (!this.isAuthenticated()) {
      this.loginPromptMessage.set('Please sign in to leave a review for this boarding.');
      return;
    }
    this.formRating.set(n);
    this.formError.set(null);
  }

  setFormBody(v: string): void {
    this.formBody.set(v);
    this.formError.set(null);
  }

  submitReview(): void {
    const l = this.listing();
    if (!l) return;
    if (!this.isAuthenticated()) {
      this.loginPromptMessage.set('Please sign in to leave a review for this boarding.');
      return;
    }

    if (this.formRating() < 1 || this.formRating() > 5) {
      this.formError.set('Please select a star rating.');
      return;
    }
    if (this.formBody().trim().length === 0) {
      this.formError.set('Please write a short comment.');
      return;
    }

    const newReview: Review = {
      id: `r-${Date.now()}`,
      listingId: l.id,
      authorDisplayName: 'You',
      rating: this.formRating(),
      body: this.formBody().trim(),
      createdAt: new Date().toISOString(),
    };

    this.reviews.update((rs) => [newReview, ...rs]);
    this.formRating.set(0);
    this.formBody.set('');
    this.formError.set(null);
  }

  goToLogin(): void {
    const id = this.listing()?.id;
    this.loginPromptMessage.set(null);
    void this.router.navigate(['/auth/login'], {
      queryParams: {
        notice: 'login-required',
        returnUrl: id ? `/listings/${id}` : '/discover',
      },
    });
  }

  dismissLoginPrompt(): void {
    this.loginPromptMessage.set(null);
  }
}