import { Component, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { CommonModule, DecimalPipe, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { EngagementApiService } from '../services/engagement-api.service';
import { AnalyticsSummary } from '../../../core/models/review.model';
import { OWNER_API } from '../../owner-identity/services/owner-api.interface';
import { OwnerListing } from '../../owner-identity/models/owner-listing.model';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { StateViewComponent } from '../../../shared/components/state-view/state-view.component';
import { SkeletonCardComponent } from '../../../shared/components/skeleton-card/skeleton-card.component';

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DecimalPipe,
    RouterLink,
    PageHeaderComponent,
    StateViewComponent,
    SkeletonCardComponent
  ],
  templateUrl: './analytics.component.html'
})
export class AnalyticsComponent implements OnInit {
  private readonly ownerApi = inject(OWNER_API, { optional: true });
  private readonly platformId = inject(PLATFORM_ID);

  listingId = 'b1111111-0000-0000-0000-000000000101';
  fromDate = '';
  toDate = '';

  readonly ownerListings = signal<OwnerListing[]>([]);
  readonly hasNoListings = signal(false);
  readonly loading = signal(true);
  readonly errorMessage = signal('');

  readonly summary = signal<AnalyticsSummary>({
    listingId: this.listingId,
    totalInquiries: 0,
    totalBookings: 0,
    occupancyRate: 0,
    estimatedRevenue: 0,
    averageRating: null
  });

  constructor(private apiService: EngagementApiService) {}

  async ngOnInit(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    if (this.ownerApi) {
      this.loading.set(true);
      this.errorMessage.set('');
      this.hasNoListings.set(false);
      try {
        const listings = await this.ownerApi.listListings();
        this.ownerListings.set(listings);
        if (listings.length === 0) {
          this.listingId = '';
          this.hasNoListings.set(true);
          this.loading.set(false);
          return;
        }
        this.listingId = listings[0].id;
      } catch {
        this.errorMessage.set('Could not load your listings.');
        this.loading.set(false);
        return;
      }
    }

    this.loadAnalytics();
  }

  loadAnalytics(): void {
    const id = this.listingId.trim();
    if (!id) {
      this.errorMessage.set('Please select a listing.');
      this.loading.set(false);
      return;
    }

    this.loading.set(true);
    this.errorMessage.set('');

    this.apiService.getAnalyticsSummary(id, this.fromDate || undefined, this.toDate || undefined)
      .subscribe({
        next: (data) => {
          this.summary.set(data);
          this.loading.set(false);
        },
        error: () => {
          this.errorMessage.set('Could not load analytics data. Ensure you have owner access for this listing.');
          this.loading.set(false);
        }
      });
  }
}
