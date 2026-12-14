import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AnalyticsComponent } from './analytics.component';
import { EngagementApiService } from '../services/engagement-api.service';
import { OWNER_API } from '../../owner-identity/services/owner-api.interface';
import { of, throwError } from 'rxjs';
import { AnalyticsSummary } from '../../../core/models/review.model';

describe('AnalyticsComponent', () => {
  let component: AnalyticsComponent;
  let fixture: ComponentFixture<AnalyticsComponent>;
  let apiServiceMock: any;

  const mockSummary: AnalyticsSummary = {
    listingId: 'b1111111-0000-0000-0000-000000000101',
    totalInquiries: 8,
    totalBookings: 5,
    occupancyRate: 75.0,
    estimatedRevenue: 45000,
    averageRating: 4.8
  };

  beforeEach(async () => {
    apiServiceMock = {
      getAnalyticsSummary: vi.fn().mockReturnValue(of(mockSummary))
    };

    await TestBed.configureTestingModule({
      imports: [AnalyticsComponent],
      providers: [
        provideRouter([]),
        { provide: EngagementApiService, useValue: apiServiceMock }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(AnalyticsComponent);
    component = fixture.componentInstance;
  });

  it('should load analytics summary on init', () => {
    fixture.detectChanges();
    expect(component.summary().totalInquiries).toBe(8);
    expect(component.summary().totalBookings).toBe(5);
    expect(component.summary().occupancyRate).toBe(75.0);
    expect(component.loading()).toBeFalsy();
  });

  it('should handle error when unauthorized', () => {
    apiServiceMock.getAnalyticsSummary.mockReturnValue(throwError(() => ({ status: 403 })));
    component.loadAnalytics();

    expect(component.errorMessage()).toContain('Ensure you have owner access');
    expect(component.loading()).toBeFalsy();
  });

  it('should select first owner listing when OWNER_API is provided', async () => {
    TestBed.resetTestingModule();
    const ownerApiMock = {
      listListings: vi.fn().mockResolvedValue([
        { id: 'own-listing-1', title: 'Sunset Villa', city: 'Colombo' },
        { id: 'own-listing-2', title: 'Hilltop Room', city: 'Kandy' }
      ])
    };
    await TestBed.configureTestingModule({
      imports: [AnalyticsComponent],
      providers: [
        provideRouter([]),
        { provide: EngagementApiService, useValue: apiServiceMock },
        { provide: OWNER_API, useValue: ownerApiMock }
      ]
    }).compileComponents();

    const f = TestBed.createComponent(AnalyticsComponent);
    const c = f.componentInstance;
    f.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    f.detectChanges();

    expect(ownerApiMock.listListings).toHaveBeenCalled();
    expect(c.listingId).toBe('own-listing-1');
    expect(apiServiceMock.getAnalyticsSummary).toHaveBeenCalledWith('own-listing-1', undefined, undefined);
    expect(c.loading()).toBeFalsy();
  });

  it('should show empty state when owner has no listings', async () => {
    TestBed.resetTestingModule();
    const ownerApiMock = {
      listListings: vi.fn().mockResolvedValue([])
    };
    await TestBed.configureTestingModule({
      imports: [AnalyticsComponent],
      providers: [
        provideRouter([]),
        { provide: EngagementApiService, useValue: apiServiceMock },
        { provide: OWNER_API, useValue: ownerApiMock }
      ]
    }).compileComponents();

    const f = TestBed.createComponent(AnalyticsComponent);
    const c = f.componentInstance;
    f.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    f.detectChanges();

    expect(c.hasNoListings()).toBe(true);
    expect(c.errorMessage()).toBe('');
    expect(apiServiceMock.getAnalyticsSummary).not.toHaveBeenCalled();
    expect((f.nativeElement as HTMLElement).textContent).toContain('No listings yet');
  });
});
