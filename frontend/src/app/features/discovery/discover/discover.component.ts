import {
  AfterViewInit,
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  afterNextRender,
  computed,
  effect,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import type * as LeafletNS from 'leaflet';
import { DiscoveryApiService } from '../services/discovery-api.service';
import { HttpDiscoveryApiService } from '../services/http-discovery-api.service';
import { DiscoveryView, Listing, SearchFilters } from '../models/listing.model';
import { environment } from '../../../../environments/environment';
import { LocationService, ResolvedLocation } from '../../../shared/services/location.service';
import { ListingCardComponent } from '../../../shared/components/listing-card/listing-card.component';
import { StateViewComponent } from '../../../shared/components/state-view/state-view.component';
import { FilterBarComponent } from './filter-bar/filter-bar.component';
import { ListingToggleComponent } from './listing-toggle/listing-toggle.component';

type LocationState = 'idle' | 'requesting' | 'active' | 'denied' | 'error';

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface MapMarkerData {
  id: string;
  position: LatLngLiteral;
  title: string;
}

@Component({
  selector: 'app-discover',
  standalone: true,
  imports: [
    ListingCardComponent,
    StateViewComponent,
    FilterBarComponent,
    ListingToggleComponent,
  ],
  templateUrl: './discover.component.html',
})
export class DiscoverComponent implements AfterViewInit, OnDestroy {
  private readonly mockApi = inject(DiscoveryApiService);
  private readonly httpApi = inject(HttpDiscoveryApiService);
  private readonly locationService = inject(LocationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly injector = inject(Injector);

  // Map — center/zoom are signals so "Near me" can move them
  readonly center = signal<LatLngLiteral>({ lat: 6.9271, lng: 79.8612 }); // Colombo
  readonly zoom = signal(12);

  // OpenStreetMap (Leaflet) — lazy-loaded only in the browser (SSR-safe)
  @ViewChild('osmContainer') osmContainer?: ElementRef<HTMLDivElement>;
  private L: typeof LeafletNS | null = null;
  private leafletMap: LeafletNS.Map | null = null;
  private markerLayer: LeafletNS.LayerGroup | null = null;
  private initPromise: Promise<void> | null = null;

  private readonly pageSize = 12;
  readonly defaultRadiusKm = 2;

  readonly radiusOptions: { value: number; label: string }[] = [
    { value: 2,  label: '2 km' },
    { value: 5,  label: '5 km' },
    { value: 10, label: '10 km' },
    { value: 25, label: '25 km' },
    { value: 50, label: '50 km' },
  ];

  readonly filters = signal<SearchFilters>({});
  readonly view = signal<DiscoveryView>('recommended');
  readonly page = signal(1);

  readonly items = signal<Listing[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // Location state
  readonly locationState = signal<LocationState>('idle');
  readonly locationError = signal<string | null>(null);
  readonly nearActive = signal(false);
  readonly radiusKm = signal<number>(this.defaultRadiusKm);
  readonly detectedCity = signal<string | null>(null);
  readonly locationSource = signal<'gps' | 'ip' | 'none'>('none');
  readonly locationAccuracy = signal<'high' | 'city' | 'none'>('none');

  private lastLat: number | null = null;
  private lastLng: number | null = null;

  readonly result = computed(() => ({
    items: this.items(),
    total: this.total(),
  }));

  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.total() / this.pageSize)),
  );

  // Markers derived from listings. Uses `lat`/`lng` from the Listing model.
  readonly markers = computed<MapMarkerData[]>(() =>
    this.items()
      .filter(l => l.lat != null && l.lng != null)
      .map(l => ({
        id: l.id,
        position: { lat: l.lat, lng: l.lng },
        title: l.title,
      })),
  );

  constructor() {
    // Browser-only: subscribe to query params (skip on SSR)
    if (isPlatformBrowser(this.platformId)) {
      this.route.queryParams.subscribe((params) => {
        if (this.nearActive()) return;

        this.view.set(params['view'] === 'all' ? 'all' : 'recommended');
        this.filters.set({
          city: params['city'] || undefined,
          minPrice: params['minPrice'] ? +params['minPrice'] : undefined,
          maxPrice: params['maxPrice'] ? +params['maxPrice'] : undefined,
          genderPolicy: params['genderPolicy'] || undefined,
          sort: params['sort'] || 'relevance',
        });
        this.page.set(params['page'] ? +params['page'] : 1);
      });
    }

    effect(() => {
      if (this.nearActive()) return;

      // Skip data loading during SSR — let the browser fetch after hydration
      if (!isPlatformBrowser(this.platformId)) {
        this.loading.set(false);
        return;
      }

      const filters = this.filters();
      const view = this.view();
      const page = this.page();
      this.load(filters, view, page);
    });

    if (isPlatformBrowser(this.platformId)) {
      afterNextRender(() => void this.initOrRefreshLeaflet());
    }
  }

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    void this.initOrRefreshLeaflet();

    // Refresh markers or center whenever listings or "Near me" changes
    runInInjectionContext(this.injector, () => {
      effect(() => {
        const _m = this.markers();
        const _c = this.center();
        if (this.leafletMap) {
          this.refreshLeafletMarkers();
          if (this.nearActive() || _m.length === 0) {
            this.leafletMap.setView([_c.lat, _c.lng], this.zoom());
          }
        }
      });
    });
  }

  ngOnDestroy(): void {
    if (this.leafletMap) {
      this.leafletMap.remove();
      this.leafletMap = null;
      this.markerLayer = null;
    }
  }

  // OpenStreetMap (Leaflet)

  private async loadLeaflet(): Promise<typeof LeafletNS | null> {
    if (!isPlatformBrowser(this.platformId)) {
      return null;
    }
    if (this.L) {
      return this.L;
    }
    const mod = await import('leaflet');
    const L = ((mod as unknown as { default?: typeof LeafletNS }).default ?? mod) as typeof LeafletNS;
    this.L = L;
    return L;
  }

  private async initOrRefreshLeaflet(): Promise<void> {
    if (!isPlatformBrowser(this.platformId) || !this.osmContainer) {
      return;
    }

    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    if (this.leafletMap) {
      this.refreshLeafletMarkers();
      this.leafletMap.invalidateSize();
      return;
    }

    this.initPromise = (async () => {
      const L = await this.loadLeaflet();
      if (!L || !this.osmContainer || this.leafletMap) {
        return;
      }

      const c = this.center();
      this.leafletMap = L.map(this.osmContainer.nativeElement, {
        center: [c.lat, c.lng],
        zoom: this.zoom(),
        zoomControl: true,
        scrollWheelZoom: false,
        attributionControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(this.leafletMap);

      this.markerLayer = L.layerGroup().addTo(this.leafletMap);
      this.refreshLeafletMarkers();
      setTimeout(() => this.leafletMap?.invalidateSize(), 0);
      setTimeout(() => this.leafletMap?.invalidateSize(), 150);
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private buildMarkerIcon(L: typeof LeafletNS): LeafletNS.DivIcon {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="26" height="34" viewBox="0 0 32 42">
        <path
          fill="var(--color-primary, #1E6B7A)"
          stroke="#ffffff"
          stroke-width="2"
          d="M16 1 C 8 1 2 7 2 15 C 2 25 16 41 16 41 C 16 41 30 25 30 15 C 30 7 24 1 16 1 Z"
        />
        <circle cx="16" cy="15" r="5" fill="#ffffff"/>
      </svg>
    `;
    return L.divIcon({
      html: svg,
      className: 'haystax-marker',
      iconSize: [26, 34],
      iconAnchor: [13, 34],
      popupAnchor: [0, -30],
    });
  }

  private refreshLeafletMarkers(): void {
    const L = this.L;
    if (!L || !this.leafletMap || !this.markerLayer) return;

    this.markerLayer.clearLayers();

    const list = this.markers();
    for (const m of list) {
      const marker = L.marker([m.position.lat, m.position.lng], {
        icon: this.buildMarkerIcon(L),
      }).addTo(this.markerLayer);
      marker.bindTooltip(this.escapeHtml(m.title), { direction: 'top' });
      marker.on('click', () => this.onMarkerClick(m.id));
    }

    if (!this.nearActive() && list.length > 0) {
      const bounds = L.latLngBounds(list.map(m => [m.position.lat, m.position.lng] as [number, number]));
      this.leafletMap.fitBounds(bounds, { padding: [12, 12], maxZoom: 13 });
    }
  }

  private escapeHtml(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Data loading

  private load(filters: SearchFilters, view: DiscoveryView, page: number): void {
    if (environment.useMockApi) {
      const result = this.mockApi.listByView(view, {
        ...filters,
        page,
        pageSize: this.pageSize,
      });
      this.items.set(result.items);
      this.total.set(result.total);
      this.loading.set(false);
      this.error.set(null);
      return;
    }

    const effectiveSort =
      filters.sort && filters.sort !== 'relevance'
        ? filters.sort
        : view === 'all'
          ? 'title_asc'
          : 'relevance';

    this.loading.set(true);
    this.error.set(null);

    this.httpApi
      .fetchSearch(view, { ...filters, sort: effectiveSort, page }, this.pageSize)
      .subscribe({
        next: (res) => {
          this.items.set(res.items);
          this.total.set(res.total);
          this.loading.set(false);
        },
        error: (err) => {
          this.error.set('Failed to load listings. Is the backend running?');
          this.loading.set(false);
          console.error('Discovery fetch failed', err);
        },
      });
  }

  async activateNearMe(): Promise<void> {
    this.locationState.set('requesting');
    this.locationError.set(null);

    try {
      const loc: ResolvedLocation = await this.locationService.resolve();
      this.applyLocation(loc);
    } catch (err) {
      console.error('Location resolution failed', err);
      this.locationState.set('error');
      this.locationError.set(
        'Could not determine your location. Please select a city manually.',
      );
    }
  }

  private applyLocation(loc: ResolvedLocation): void {
    this.lastLat = loc.lat;
    this.lastLng = loc.lng;
    this.detectedCity.set(loc.city ?? null);
    this.locationSource.set(loc.source);
    this.locationAccuracy.set(loc.accuracy);
    this.locationState.set('active');
    this.nearActive.set(true);

    this.center.set({ lat: loc.lat, lng: loc.lng });
    if (this.leafletMap) {
      this.leafletMap.setView([loc.lat, loc.lng], this.zoom());
    }

    if (loc.source === 'ip' && loc.city) {
      this.filters.update(f => ({ ...f, city: loc.city }));
    }

    this.refreshNear();
  }

  private refreshNear(): void {
    if (this.lastLat == null || this.lastLng == null) return;

    if (environment.useMockApi) {
      const result = this.mockApi.listByView('all', {});
      this.items.set(result.items);
      this.total.set(result.total);
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    this.httpApi
      .fetchNearby(this.lastLat, this.lastLng, this.radiusKm(), this.filters())
      .subscribe({
        next: (listings) => {
          this.items.set(listings);
          this.total.set(listings.length);
          this.loading.set(false);
        },
        error: (err) => {
          this.error.set('Failed to load nearby listings.');
          this.loading.set(false);
          console.error('Near fetch failed', err);
        },
      });
  }

  setRadius(km: number): void {
    this.radiusKm.set(km);
    if (this.nearActive()) {
      this.refreshNear();
    }
  }

  clearNearMe(): void {
    this.nearActive.set(false);
    this.locationState.set('idle');
    this.locationError.set(null);
    this.detectedCity.set(null);
    this.locationSource.set('none');
    this.locationAccuracy.set('none');
    this.lastLat = null;
    this.lastLng = null;
    this.load(this.filters(), this.view(), this.page());
  }

  onMarkerClick(listingId: string): void {
    this.router.navigate(['/listings', listingId]);
  }

  onFiltersChange(next: SearchFilters): void {
    this.filters.set(next);
    this.page.set(1);

    if (this.nearActive()) {
      this.refreshNear();
      return;
    }

    this.applyToUrl(next, this.view(), 1);
  }

  onViewChange(next: DiscoveryView): void {
    this.view.set(next);
    this.page.set(1);

    if (this.nearActive()) {
      this.nearActive.set(false);
      this.locationState.set('idle');
    }

    this.applyToUrl(this.filters(), next, 1);
  }

  goToPage(p: number): void {
    if (p < 1 || p > this.totalPages()) return;
    this.page.set(p);
    this.applyToUrl(this.filters(), this.view(), p);
  }

  private applyToUrl(filters: SearchFilters, view: DiscoveryView, page: number): void {
    const queryParams: Record<string, unknown> = {};
    if (view === 'all') queryParams['view'] = 'all';
    if (filters.city) queryParams['city'] = filters.city;
    if (filters.minPrice != null) queryParams['minPrice'] = filters.minPrice;
    if (filters.maxPrice != null) queryParams['maxPrice'] = filters.maxPrice;
    if (filters.genderPolicy) queryParams['genderPolicy'] = filters.genderPolicy;
    if (filters.sort && filters.sort !== 'relevance') queryParams['sort'] = filters.sort;
    if (page > 1) queryParams['page'] = page;
    this.router.navigate([], { queryParams, replaceUrl: false });
  }
}
