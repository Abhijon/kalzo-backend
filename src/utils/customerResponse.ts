import { publicUrl } from "../services/media.service";

type CustomerProfileRow = {
  id: string;
  fullName: string;
  location: string;
  customerType: string;
  reasonForBooking: string;
  businessName: string | null;
  mobileNumber: string;
  photoPath?: string | null;
  artPhotoPath?: string | null;
};

export function toCustomerProfileDto(row: CustomerProfileRow | null | undefined) {
  if (!row) return null;
  const photoPath = row.photoPath ?? null;
  const artPhotoPath = row.artPhotoPath ?? null;
  return {
    ...row,
    photoPath,
    artPhotoPath,
    photoUrl: photoPath ? publicUrl(photoPath) || null : null,
    artPhotoUrl: artPhotoPath ? publicUrl(artPhotoPath) || null : null,
  };
}
