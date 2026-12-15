import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ListingApprovalsComponent } from './listing-approvals.component';
import { AdminApiService } from '../services/admin-api.service';
import { HttpAdminApiService } from '../services/http-admin-api.service';
import { AdminPendingListing } from '../models/pending-listing.model';

const LISTING: AdminPendingListing = {
  id: 'listing-1',
  ownerId: 'owner-1',
  ownerDisplayName: 'Kavinda Silva',
  title: 'Boarding House',
  description: 'A clean room near town.',
  addressLine1: '12 Main Road',
  city: 'Colombo',
  location: { lat: 6.9, lng: 79.8 },
  priceAmount: 18000,
  currencyCode: 'LKR',
  genderPolicy: 'any',
  totalSlots: 2,
  availableSlots: 1,
  createdAt: '2026-12-01T10:00:00Z',
  photos: [],
};

async function mount(httpApi: Partial<HttpAdminApiService>): Promise<{
  fixture: import('@angular/core/testing').ComponentFixture<ListingApprovalsComponent>;
  component: ListingApprovalsComponent;
}> {
  await TestBed.configureTestingModule({
    imports: [ListingApprovalsComponent],
    providers: [
      { provide: AdminApiService, useValue: {} },
      { provide: HttpAdminApiService, useValue: httpApi },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(ListingApprovalsComponent);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance };
}

describe('ListingApprovalsComponent', () => {
  it('displays pending listing details and removes the listing after approval', async () => {
    const approve = vi.fn(() => of(void 0));
    const { fixture, component } = await mount({
      fetchPendingListings: () => of([LISTING]),
      approvePendingListing: approve,
    });

    expect(component.listings()).toEqual([LISTING]);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Boarding House');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Kavinda Silva');

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();

    expect(approve).toHaveBeenCalledWith('listing-1');
    expect(component.listings()).toEqual([]);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('is now published');
  });

  it('keeps the listing visible and reports an approval conflict', async () => {
    const { fixture, component } = await mount({
      fetchPendingListings: () => of([LISTING]),
      approvePendingListing: () => throwError(() =>
        new HttpErrorResponse({ status: 409, error: { detail: 'Listing is already published.' } })),
    });

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();

    expect(component.listings()).toEqual([LISTING]);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Listing is already published.');
  });

  it('shows an error when the pending listing queue cannot load', async () => {
    const { fixture, component } = await mount({
      fetchPendingListings: () => throwError(() => new Error('offline')),
    });

    expect(component.error()).toContain('Could not load pending listings');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Could not load pending listings.');
  });
});
