export interface AdminPendingListingPhoto {
  id: string;
  altText?: string;
  sortOrder: number;
  isPrimary: boolean;
  isApproved: boolean;
  previewUrl?: string;
}

export interface AdminPendingListing {
  id: string;
  ownerId: string;
  ownerDisplayName: string;
  title: string;
  description: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  district?: string;
  locationLabel?: string;
  location?: { lat: number; lng: number } | null;
  priceAmount: number;
  currencyCode: string;
  genderPolicy: 'any' | 'female_only' | 'male_only';
  totalSlots: number;
  availableSlots: number;
  createdAt: string;
  photos: AdminPendingListingPhoto[];
}
