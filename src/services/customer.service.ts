import { prisma } from "../lib/prisma";

export type CustomerProfileInput = {
  fullName: string;
  location: string;
  customerType: string;
  reasonForBooking?: string;
  businessName?: string;
  mobileNumber: string;
  photoPath?: string;
  artPhotoPath?: string;
};

const customerProfileSelect = {
  id: true,
  fullName: true,
  location: true,
  customerType: true,
  reasonForBooking: true,
  businessName: true,
  mobileNumber: true,
  photoPath: true,
  artPhotoPath: true,
} as const;

/**
 * Resume an unverified signup: overwrite the profile with what the user just submitted
 * (they may have changed details) and return the same shape as createCustomer.
 */
export function resumeCustomerSignup(userId: string, profile: CustomerProfileInput) {
  const data = {
    fullName: profile.fullName,
    location: profile.location,
    customerType: profile.customerType,
    reasonForBooking: profile.reasonForBooking ?? "",
    businessName: profile.businessName ?? null,
    mobileNumber: profile.mobileNumber,
    ...(profile.photoPath !== undefined ? { photoPath: profile.photoPath } : {}),
    ...(profile.artPhotoPath !== undefined ? { artPhotoPath: profile.artPhotoPath } : {}),
  };
  return prisma.user.update({
    where: { id: userId },
    data: {
      customerProfile: {
        upsert: {
          create: { ...profile, reasonForBooking: profile.reasonForBooking ?? "" },
          update: data,
        },
      },
    },
    select: {
      id: true,
      email: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      role: { select: { name: true } },
      customerProfile: { select: customerProfileSelect },
    },
  });
}

export function createCustomer(email: string, roleId: string, profile: CustomerProfileInput) {
  return prisma.user.create({
    data: { email, roleId, customerProfile: { create: profile } },
    select: {
      id: true,
      email: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      role: { select: { name: true } },
      customerProfile: { select: customerProfileSelect },
    },
  });
}
