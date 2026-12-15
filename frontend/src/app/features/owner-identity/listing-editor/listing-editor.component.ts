import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  AbstractControl, FormArray, FormBuilder, FormGroup, ReactiveFormsModule, ValidationErrors, Validators,
} from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { OWNER_API } from '../services/owner-api.interface';
import { Amenity, ListingPhoto, ListingRuleWrite, ListingWrite, OwnerListing } from '../models/owner-listing.model';
import { OwnerUser } from '../models/owner-user.model';
import { ApiError, toApiError } from '../services/api-error';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { SkeletonCardComponent } from '../../../shared/components/skeleton-card/skeleton-card.component';
import { StateViewComponent } from '../../../shared/components/state-view/state-view.component';
import { LocationMapComponent } from '../../../shared/components/location-map/location-map.component';

export type EditorState = 'loading' | 'ready' | 'notFound' | 'forbidden' | 'suspended' | 'readOnly' | 'error';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS = 10;
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function nonBlank(control: AbstractControl): ValidationErrors | null {
  return typeof control.value === 'string' && control.value.trim().length === 0
    ? { blank: true }
    : null;
}

@Component({
  selector: 'app-listing-editor',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    PageHeaderComponent,
    SkeletonCardComponent,
    StateViewComponent,
    LocationMapComponent,
  ],
  templateUrl: './listing-editor.component.html',
})
export class ListingEditorComponent implements OnInit, OnDestroy {
  private readonly api = inject(OWNER_API);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  readonly state = signal<EditorState>('loading');
  readonly isNew = signal(false);
  readonly listingId = signal<string | null>(null);

  readonly me = signal<OwnerUser | undefined>(undefined);
  readonly listing = signal<OwnerListing | undefined>(undefined);
  readonly amenities = signal<Amenity[]>([]);

  readonly errorMessage = signal('');
  readonly formError = signal<string[]>([]);

  readonly saving = signal(false);
  readonly savedAt = signal<string | null>(null);
  readonly dirtyLeaving = signal(false);

  readonly publishSaving = signal(false);
  readonly publishMissing = signal<string[]>([]);
  readonly publishMessage = signal<string | null>(null);

  readonly uploads = signal<Record<string, { percent: number; error: string | null; done: ListingPhoto | null }>>({});
  readonly pendingPhotos = signal<Array<{ id: string; file: File; previewUrl: string }>>([]);
  readonly deleteTarget = signal<ListingPhoto | null>(null);
  readonly deleting = signal(false);
  readonly thumbnails = signal<Record<string, string>>({});
  private readonly objectUrls = new Map<string, string>();
  private uploadId = 0;

  readonly form = this.fb.group({
    title: ['', [Validators.required, nonBlank, Validators.minLength(5), Validators.maxLength(160)]],
    description: ['', [Validators.required, nonBlank]],
    address_line_1: ['', [Validators.required, nonBlank]],
    address_line_2: [''],
    city: ['', [Validators.required, nonBlank]],
    district: [''],
    location_label: [''],
    lat: [null as number | null, [Validators.required, Validators.pattern(/^-?\d+(\.\d+)?$/), Validators.min(-90), Validators.max(90)]],
    lng: [null as number | null, [Validators.required, Validators.pattern(/^-?\d+(\.\d+)?$/), Validators.min(-180), Validators.max(180)]],
    price_amount: [null as number | null, [Validators.required, Validators.min(0)]],
    currency_code: ['LKR', [Validators.required, Validators.pattern(/^[A-Z]{3}$/)]],
    gender_policy: ['any'],
    total_slots: [null as number | null, [Validators.required, Validators.min(1)]],
    available_slots: [null as number | null, [Validators.required, Validators.min(0)]],
    amenity_ids: this.fb.array<boolean>([]),
    rules: this.fb.array<FormGroup>([]),
  }, { validators: this.slotsRangeValidator });

  readonly ruleControls = computed(() => this.form.get('rules') as FormArray);

  get c(): Record<string, AbstractControl> {
    const g = this.form;
    return {
      title: g.get('title')!,
      description: g.get('description')!,
      address_line_1: g.get('address_line_1')!,
      address_line_2: g.get('address_line_2')!,
      city: g.get('city')!,
      district: g.get('district')!,
      location_label: g.get('location_label')!,
      lat: g.get('lat')!,
      lng: g.get('lng')!,
      price_amount: g.get('price_amount')!,
      currency_code: g.get('currency_code')!,
      gender_policy: g.get('gender_policy')!,
      total_slots: g.get('total_slots')!,
      available_slots: g.get('available_slots')!,
    };
  }

  async ngOnInit(): Promise<void> {
    const raw = this.route.snapshot.paramMap.get('id');
    // If the route is 'new' or empty, we are in create mode
    if (raw === 'new' || !raw) {
      this.isNew.set(true);
      this.state.set('ready');
      await this.loadAmenities();
      return;
    }
    this.listingId.set(raw);
    await this.load(raw);
  }

  ngOnDestroy(): void {
    this.revokeAllThumbnails();
  }

  private async load(id: string): Promise<void> {
    this.state.set('loading');
    try {
      const [me, listing] = await Promise.all([this.api.getMe(), this.api.getListing(id)]);
      this.me.set(me);
      this.listing.set(listing);

      if (!me.is_owner && !me.is_suspended) {
        this.state.set('forbidden');
        return;
      }

      await this.loadAmenities();
      this.populateForm(listing);

      if (me.is_suspended) {
        this.form.disable();
        this.state.set('suspended');
        return;
      }
      if (listing.status === 'removed') {
        this.form.disable();
        this.state.set('readOnly');
        return;
      }

      this.state.set('ready');
      this.loadThumbnails(listing.photos);
    } catch (err) {
      const e = toApiError(err);
      if (e.kind === 'notfound') {
        this.notFoundState();
      } else {
        this.errorMessage.set(e.message || 'Could not load this listing.');
        this.state.set('error');
      }
    }
  }

  private notFoundState(): void {
    this.state.set('notFound');
    this.errorMessage.set('');
  }

  private syncAmenityControls(list: Amenity[], selectedIds: ReadonlySet<string> = new Set()): void {
    const amenityArr = this.form.get('amenity_ids') as FormArray;
    amenityArr.clear();
    for (const a of list) {
      amenityArr.push(this.fb.control(selectedIds.has(a.id)));
    }
  }

  private async loadAmenities(): Promise<void> {
    try {
      const list = await this.api.listAmenities();
      this.syncAmenityControls(list);
      this.amenities.set(list);
    } catch {
      this.syncAmenityControls([]);
      this.amenities.set([]);
    }
  }

  private populateForm(l: OwnerListing): void {
    this.form.patchValue({
      title: l.title,
      description: l.description,
      address_line_1: l.address_line_1,
      address_line_2: l.address_line_2 ?? '',
      city: l.city,
      district: l.district ?? '',
      location_label: l.location_label ?? '',
      lat: l.location?.lat ?? null,
      lng: l.location?.lng ?? null,
      price_amount: l.price_amount,
      currency_code: l.currency_code,
      gender_policy: l.gender_policy,
      total_slots: l.total_slots,
      available_slots: l.available_slots,
    });

    this.syncAmenityControls(this.amenities(), new Set(l.amenities.map(a => a.id)));

    const rulesArr = this.form.get('rules') as FormArray;
    rulesArr.clear();
    for (const r of l.rules) rulesArr.push(this.newRule(r));
  }

  private newRule(r?: ListingRuleWrite): FormGroup {
    return this.fb.group({
      rule_code: [r?.rule_code ?? '', Validators.required],
      label: [r?.label ?? '', Validators.required],
      is_allowed: [r?.is_allowed ?? true],
      notes: [r?.notes ?? ''],
    });
  }

  addRule(): void {
    (this.form.get('rules') as FormArray).push(this.newRule());
  }

  removeRule(i: number): void {
    (this.form.get('rules') as FormArray).removeAt(i);
  }

  private slotsRangeValidator(g: AbstractControl): ValidationErrors | null {
    const total = g.get('total_slots')?.value;
    const available = g.get('available_slots')?.value;
    if (total === null || total === undefined || total === '' ||
        available === null || available === undefined || available === '') {
      return null;
    }
    const t = Number(total);
    const a = Number(available);
    if (Number.isNaN(t) || Number.isNaN(a)) return null;
    if (a < 0 || a > t) return { slotsRange: true };
    return null;
  }

  buildPayload(): ListingWrite {
    const v = this.form.getRawValue() as {
      title: string; description: string; address_line_1: string; address_line_2: string;
      city: string; district: string; location_label: string;
      lat: number | null; lng: number | null;
      price_amount: number | null; currency_code: string; gender_policy: string;
      total_slots: number | null; available_slots: number | null;
      amenity_ids: boolean[];
      rules: Array<{ rule_code: string; label: string; is_allowed: boolean; notes: string }>;
    };
    return {
      title: v.title,
      description: v.description,
      address_line_1: v.address_line_1,
      address_line_2: v.address_line_2 || undefined,
      city: v.city,
      district: v.district || undefined,
      location_label: v.location_label || undefined,
      location: (v.lat !== null && v.lat !== undefined && (v.lat as unknown) !== ''
                 && v.lng !== null && v.lng !== undefined && (v.lng as unknown) !== '')
        ? { lat: Number(v.lat), lng: Number(v.lng) }
        : null,
      price_amount: Number(v.price_amount),
      currency_code: v.currency_code,
      gender_policy: v.gender_policy as ListingWrite['gender_policy'],
      total_slots: Number(v.total_slots),
      available_slots: Number(v.available_slots),
      amenity_ids: (v.amenity_ids as boolean[]).map((sel, i) => (sel ? this.amenities()[i].id : null))
        .filter((x): x is string => x !== null),
      rules: (v.rules as Array<{ rule_code: string; label: string; is_allowed: boolean; notes?: string }>)
        .map(r => ({ rule_code: r.rule_code, label: r.label, is_allowed: r.is_allowed, notes: r.notes || undefined }))
        .filter(r => r.rule_code && r.label),
    };
  }

  mapLatitude(): number {
    return this.form.get('lat')?.value ?? 6.9271;
  }

  mapLongitude(): number {
    return this.form.get('lng')?.value ?? 79.8612;
  }

  hasSelectedLocation(): boolean {
    return this.form.get('lat')?.value != null && this.form.get('lng')?.value != null;
  }

  setLocation(location: { lat: number; lng: number }): void {
    this.form.patchValue({ lat: location.lat, lng: location.lng });
    this.form.get('lat')?.markAsTouched();
    this.form.get('lng')?.markAsTouched();
    this.form.markAsDirty();
  }

  locationError(): string {
    return this.errorText(this.c['lat'], 'Select a location on the map.')
      || this.errorText(this.c['lng'], 'Select a location on the map.');
  }

  private applyFieldErrors(fieldErrors: ApiError['fieldErrors']): void {
    const mapped: string[] = [];
    for (const fe of fieldErrors) {
      if (fe.field === 'location') {
        this.form.get('lat')?.setErrors({ server: fe.message });
        this.form.get('lat')?.markAsTouched();
        this.form.get('lng')?.setErrors({ server: fe.message });
        this.form.get('lng')?.markAsTouched();
        continue;
      }
      const fieldName = fe.field.startsWith('location.')
        ? fe.field.slice('location.'.length)
        : fe.field.replace(/([a-z])([A-Z])/g, '$1_$2')
          .replace(/([a-zA-Z])([0-9])/g, '$1_$2')
          .toLowerCase();
      const control = this.form.get(fieldName);
      if (control) {
        control.setErrors({ server: fe.message });
        control.markAsTouched();
      } else {
        mapped.push(fe.message);
      }
    }
    this.formError.set(mapped);
  }

  private async save(): Promise<OwnerListing | null> {
    if (this.saving()) return null;
    this.formError.set([]);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return null;
    }
    this.saving.set(true);
    try {
      const payload = this.buildPayload();
      const saved = this.isNew()
        ? await this.api.createListing(payload)
        : await this.api.updateListing(this.listingId()!, payload);
      this.savedAt.set(new Date().toISOString());
      if (this.isNew()) {
        await this.uploadPendingPhotos(saved.id);
        await this.router.navigate(['/owner', saved.id]);
      }
      return saved;
    } catch (err) {
      const e = toApiError(err);
      if (e.kind === 'validation' && e.fieldErrors.length > 0) {
        this.applyFieldErrors(e.fieldErrors);
      } else if (e.kind === 'validation') {
        this.formError.set([e.message]);
      } else {
        this.formError.set([e.message || 'Could not save the listing.']);
      }
      return null;
    } finally {
      this.saving.set(false);
    }
  }

  async saveDraft(): Promise<void> {
    await this.save();
  }

  async submitForPublication(): Promise<void> {
    if (this.publishSaving()) return;
    this.publishMissing.set([]);
    this.publishMessage.set(null);

    if (this.form.dirty || this.form.touched) {
      const saved = await this.save();
      if (!saved) return;
      this.listing.set(saved);
    }

    const id = this.listingId();
    if (!id) return;
    this.publishSaving.set(true);
    try {
      const updated = await this.api.publishListing(id);
      this.listing.set(updated);
      this.publishMessage.set(null);
      this.publishMissing.set([]);
      this.savedAt.set(new Date().toISOString());
    } catch (err) {
      const e = toApiError(err);
      if (e.kind === 'validation' && e.fieldErrors.length > 0) {
        this.publishMissing.set(e.fieldErrors.map(fe => fe.message));
      } else {
        this.publishMessage.set(e.message || 'Could not submit for publication.');
      }
    } finally {
      this.publishSaving.set(false);
    }
  }

  onLeave(): void {
    if (this.form.dirty && !this.saving()) {
      this.dirtyLeaving.set(true);
      return;
    }
    void this.router.navigate(['/owner/dashboard']);
  }

  confirmLeave(): void {
    this.dirtyLeaving.set(false);
    void this.router.navigate(['/owner/dashboard']);
  }

  isReadOnly(): boolean {
    return this.state() === 'suspended' || this.state() === 'readOnly';
  }

  canUpload(): boolean {
    if (this.isReadOnly()) return false;
    return this.photoCount() < MAX_PHOTOS;
  }

  photoCount(): number {
    return this.isNew()
      ? this.pendingPhotos().length
      : (this.listing()?.photos.length ?? 0);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (files.length === 0) return;

    for (const file of files) {
      if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
        this.pushUploadError(file, `Only JPEG, PNG or WebP images are allowed (got ${file.type || 'unknown type'}).`);
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        this.pushUploadError(file, 'Images must be 5 MB or smaller.');
        continue;
      }
      if (this.photoCount() >= MAX_PHOTOS) {
        this.pushUploadError(file, `A listing can have at most ${MAX_PHOTOS} photos.`);
        break;
      }

      if (this.isNew()) {
        const id = `pending-${++this.uploadId}`;
        const previewUrl = typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(file)
          : '';
        this.pendingPhotos.update(list => [...list, { id, file, previewUrl }]);
        continue;
      }

      const listingId = this.listingId();
      if (!listingId) continue;
      this.dispatchUpload(listingId, file);
    }
  }

  removePendingPhoto(id: string): void {
    const target = this.pendingPhotos().find(p => p.id === id);
    if (target?.previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(target.previewUrl);
    }
    this.pendingPhotos.update(list => list.filter(p => p.id !== id));
  }

  private dispatchUpload(listingId: string, file: File): void {
    const id = `upload-${++this.uploadId}`;
    this.uploads.update(u => ({ ...u, [id]: { percent: 0, error: null, done: null } }));

    this.api.uploadPhoto(listingId, file, {}).subscribe({
      next: ev => {
        if (ev.kind === 'progress') {
          this.uploads.update(u => ({ ...u, [id]: { ...u[id], percent: ev.percent } }));
        } else {
          const photo = ev.photo;
          this.uploads.update(u => ({ ...u, [id]: { percent: 100, error: null, done: photo } }));
          const l = this.listing();
          if (l) {
            this.listing.set({ ...l, photos: [...l.photos, photo] });
            void this.loadThumbnails([...l.photos, photo]);
          }
        }
      },
      error: err => {
        const e = toApiError(err);
        this.uploads.update(u => ({ ...u, [id]: { percent: 0, error: e.message || 'Upload failed.', done: null } }));
      },
    });
  }

  private async uploadPendingPhotos(listingId: string): Promise<void> {
    const queued = this.pendingPhotos();
    if (queued.length === 0) return;

    for (let i = 0; i < queued.length; i++) {
      const item = queued[i];
      try {
        await firstValueFrom(
          this.api.uploadPhoto(listingId, item.file, { is_primary: i === 0, sort_order: i }),
        );
      } catch (err) {
        const e = toApiError(err);
        this.pushUploadError(item.file, e.message || 'Upload failed.');
      } finally {
        if (item.previewUrl && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    }
    this.pendingPhotos.set([]);
  }

  private pushUploadError(file: File, message: string): void {
    const id = `upload-err-${++this.uploadId}`;
    this.uploads.update(u => ({ ...u, [id]: { percent: 0, error: `${file.name}: ${message}`, done: null } }));
  }

  uploadsList(): Array<{ id: string; percent: number; error: string | null; done: ListingPhoto | null }> {
    return Object.entries(this.uploads()).map(([id, v]) => ({ id, ...v }));
  }

  clearUpload(id: string): void {
    this.uploads.update(u => {
      const next = { ...u };
      delete next[id];
      return next;
    });
  }

  requestDelete(photo: ListingPhoto): void {
    this.deleteTarget.set(photo);
  }

  closeDelete(): void {
    if (this.deleting()) return;
    this.deleteTarget.set(null);
  }

  async confirmDelete(): Promise<void> {
    const target = this.deleteTarget();
    if (!target || this.deleting()) return;
    this.deleting.set(true);
    try {
      const listingId = this.listingId()!;
      await this.api.deletePhoto(listingId, target.id);
      const l = this.listing();
      if (l) {
        const photos = l.photos.filter(p => p.id !== target.id);
        this.listing.set({ ...l, photos });
        this.revokeThumbnail(target.id);
      }
      this.deleteTarget.set(null);
    } catch (err) {
      const e = toApiError(err);
      this.formError.set([e.message || 'Could not delete the photo.']);
    } finally {
      this.deleting.set(false);
    }
  }

  async loadThumbnails(photos: ListingPhoto[]): Promise<void> {
    const next = { ...this.thumbnails() };
    for (const p of photos) {
      if (next[p.id]) continue;
      try {
        const blob = await this.api.getPhotoBlob(this.listingId()!, p.id);
        const url = URL.createObjectURL(blob);
        this.objectUrls.set(p.id, url);
        next[p.id] = url;
      } catch {
        // template falls back to the placeholder
      }
    }
    this.thumbnails.set(next);
  }

  private revokeThumbnail(photoId: string): void {
    const url = this.objectUrls.get(photoId);
    if (url) {
      URL.revokeObjectURL(url);
      this.objectUrls.delete(photoId);
    }
    this.thumbnails.update(t => {
      const next = { ...t };
      delete next[photoId];
      return next;
    });
  }

  private revokeAllThumbnails(): void {
    for (const url of this.objectUrls.values()) URL.revokeObjectURL(url);
    this.objectUrls.clear();
    this.thumbnails.set({});
    for (const item of this.pendingPhotos()) {
      if (item.previewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
  }

  statusLabel(s: OwnerListing['status']): string {
    switch (s) {
      case 'draft': return 'Draft';
      case 'pending_review': return 'Under review';
      case 'published': return 'Published';
      case 'paused': return 'Paused';
      case 'removed': return 'Removed';
    }
  }

  errorText(control: AbstractControl | null, fallback: string): string {
    if (!control || !control.errors || !control.touched) return '';
    if (control.errors['server']) return control.errors['server'] as string;
    if (control.errors['required']) return fallback;
    if (control.errors['blank']) return 'Cannot be blank.';
    if (control.errors['minlength']) return `Must be at least ${control.errors['minlength'].requiredLength} characters.`;
    if (control.errors['maxlength']) return `Must be at most ${control.errors['maxlength'].requiredLength} characters.`;
    if (control.errors['min']) return `Must be at least ${control.errors['min'].min}.`;
    if (control.errors['max']) return `Must be at most ${control.errors['max'].max}.`;
    if (control.errors['pattern']) return 'Invalid value.';
    return '';
  }
}
