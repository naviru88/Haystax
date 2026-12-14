import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';

import { ListingDetailsComponent } from './listing-details.component';
import { HttpDiscoveryApiService } from '../services/http-discovery-api.service';
import { OWNER_API } from '../../owner-identity/services/owner-api.interface';
import { SupabaseAuthService } from '../../owner-identity/services/supabase-auth.service';
import { Listing } from '../models/listing.model';
import { environment } from '../../../../environments/environment';

const SAMPLE_LISTING: Listing = {
  id: 'l-101',
  title: 'GreenVilla Boarding',
  description: 'Quiet room near university.',
  city: 'Colombo',
  district: 'Colombo',
  locationLabel: 'Colombo 07',
  lat: 6.91,
  lng: 79.86,
  priceAmount: 25000,
  currencyCode: 'LKR',
  genderPolicy: 'any',
  totalSlots: 4,
  availableSlots: 2,
  status: 'published',
  ownerDisplayName: 'Kavinda Silva',
  photos: [],
  amenities: [],
  preferences: [],
};

describe('ListingDetailsComponent (guest vs authenticated)', () => {
  const mockFlagAtLoad = environment.useMockApi;
  beforeEach(() => { (environment as { useMockApi: boolean }).useMockApi = false; });
  afterEach(() => { (environment as { useMockApi: boolean }).useMockApi = mockFlagAtLoad; });

  async function setup(session: unknown) {
    await TestBed.configureTestingModule({
      imports: [ListingDetailsComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'l-101' }) } } },
        { provide: HttpDiscoveryApiService, useValue: { fetchById: () => of(SAMPLE_LISTING) } },
        { provide: OWNER_API, useValue: { getMockSessionUser: () => undefined } },
        {
          provide: SupabaseAuthService,
          useValue: {
            restoreSession: () => Promise.resolve(session),
            isEmailConfirmed: (s: { confirmed?: boolean } | null) => !!s?.confirmed,
          },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ListingDetailsComponent);
    const component = fixture.componentInstance;
    const router = TestBed.inject(Router);
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    return { fixture, component, router };
  }

  it('allows guests to view listing details read-only and prompts login on any action', async () => {
    const { fixture, component, router } = await setup(null);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    expect(component.isAuthenticated()).toBe(false);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Quiet room near university.');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Kavinda Silva');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('read-only guest mode');

    component.requestTenancy();
    expect(component.loginPromptMessage()).toContain('request tenancy');
    expect(navigate).not.toHaveBeenCalled();

    component.dismissLoginPrompt();
    component.sendInquiry();
    expect(component.loginPromptMessage()).toContain('send an inquiry');
    expect(navigate).not.toHaveBeenCalled();

    component.dismissLoginPrompt();
    component.setFormRating(5);
    expect(component.loginPromptMessage()).toContain('leave a review');

    component.formBody.set('Nice place');
    component.submitReview();
    expect(component.reviews().length).toBe(0);

    component.goToLogin();
    expect(navigate).toHaveBeenCalledWith(['/auth/login'], {
      queryParams: { notice: 'login-required', returnUrl: '/listings/l-101' },
    });
  });

  it('allows signed-in users to perform booking, inquiry, and review actions', async () => {
    const { component, router } = await setup({ confirmed: true });
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    expect(component.isAuthenticated()).toBe(true);
    expect(component.loginPromptMessage()).toBeNull();

    component.requestTenancy();
    expect(navigate).toHaveBeenCalledWith(['/booking'], { queryParams: { listingId: 'l-101' } });

    component.sendInquiry();
    expect(navigate).toHaveBeenCalledWith(['/messages'], { queryParams: { listingId: 'l-101' } });

    component.setFormRating(5);
    component.setFormBody('Great room');
    component.submitReview();
    expect(component.reviews().length).toBe(1);
  });
});
