import { prisma } from "../lib/prisma";
import { ApiError } from "../utils/apiError";
import { BOOKING_STATUS } from "../utils/bookingStatus";
import { PAYMENT_STATUS } from "../utils/paymentStatus";
import { VERIFICATION_STATUS } from "../utils/verification";
import { artistProfileSelect } from "./artist.service";

const publicUserFields = {
  id: true,
  email: true,
  isActive: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { name: true } },
} as const;

export function findUserByEmail(email: string) {
  return prisma.user.findFirst({
    where: { email, deletedAt: null },
    select: publicUserFields,
  });
}

export function findUserWithProfileById(id: string) {
  return prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: {
      ...publicUserFields,
      customerProfile: {
        select: {
          id: true,
          fullName: true,
          location: true,
          customerType: true,
          reasonForBooking: true,
          businessName: true,
          mobileNumber: true,
          photoPath: true,
          artPhotoPath: true,
        },
      },
      artistProfile: {
        select: artistProfileSelect,
      },
    },
  });
}

export function activateUser(id: string) {
  return prisma.user.update({
    where: { id },
    data: { isActive: true },
    select: publicUserFields,
  });
}

const ACTIVE_PAID_BOOKING_STATUSES = [
  BOOKING_STATUS.PENDING,
  BOOKING_STATUS.ACCEPTED,
  BOOKING_STATUS.ARRIVED,
  BOOKING_STATUS.ARRIVAL_CONFIRMED,
  BOOKING_STATUS.PERFORMING,
  BOOKING_STATUS.FINISHED,
];

export async function softDeleteUserAccount(userId: string): Promise<{ deletedKeys: string[] }> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      id: true,
      customerProfile: { select: { id: true, photoPath: true, artPhotoPath: true } },
      artistProfile: {
        select: {
          id: true,
          photoPath: true,
          artPhotoPath: true,
          faceVideoPath: true,
          reels: true,
        },
      },
    },
  });
  if (!user) {
    throw new ApiError(404, "User not found");
  }

  const activePaidBookings = await prisma.booking.count({
    where: {
      paymentStatus: PAYMENT_STATUS.PAID,
      status: { in: ACTIVE_PAID_BOOKING_STATUSES },
      OR: [
        { customerUserId: userId },
        ...(user.artistProfile ? [{ artistProfileId: user.artistProfile.id }] : []),
      ],
    },
  });
  if (activePaidBookings > 0) {
    throw new ApiError(
      409,
      "Complete or cancel your active paid bookings before deleting your account.",
    );
  }

  const deletedKeys: string[] = [];
  if (user.customerProfile?.photoPath) deletedKeys.push(user.customerProfile.photoPath);
  if (user.customerProfile?.artPhotoPath) deletedKeys.push(user.customerProfile.artPhotoPath);
  if (user.artistProfile) {
    if (user.artistProfile.photoPath) deletedKeys.push(user.artistProfile.photoPath);
    if (user.artistProfile.artPhotoPath) deletedKeys.push(user.artistProfile.artPhotoPath);
    if (user.artistProfile.faceVideoPath) deletedKeys.push(user.artistProfile.faceVideoPath);
    deletedKeys.push(...(user.artistProfile.reels ?? []));
  }

  await prisma.$transaction(async (tx) => {
    await tx.deviceToken.deleteMany({ where: { userId } });

    // Cancel any unpaid pending bookings belonging to this customer.
    await tx.booking.updateMany({
      where: {
        customerUserId: userId,
        paymentStatus: { not: PAYMENT_STATUS.PAID },
        status: { in: [BOOKING_STATUS.PENDING, BOOKING_STATUS.ACCEPTED] },
      },
      data: { status: BOOKING_STATUS.CANCELLED },
    });

    if (user.customerProfile) {
      await tx.customerFavorite.deleteMany({ where: { userId } });
      await tx.customerProfile.update({
        where: { userId },
        data: {
          fullName: "Deleted User",
          location: "",
          businessName: null,
          mobileNumber: "0000000000",
          photoPath: null,
          artPhotoPath: null,
        },
      });
    }

    if (user.artistProfile) {
      await tx.artistAvailabilityWeekday.deleteMany({
        where: { artistProfileId: user.artistProfile.id },
      });
      await tx.artistProfile.update({
        where: { userId },
        data: {
          verificationStatus: VERIFICATION_STATUS.REJECTED,
          rejectionReason: "Account deleted by user",
          stageName: "Deleted Artist",
          legalName: null,
          mobileNumber: "0000000000",
          bio: null,
          instagram: null,
          photoPath: null,
          artPhotoPath: null,
          faceVideoPath: null,
          reels: [],
          bankAccountHolder: null,
          bankName: null,
          bankAccountNumber: null,
          bankIfsc: null,
        },
      });
    }

    await tx.user.update({
      where: { id: userId },
      data: {
        isActive: false,
        deletedAt: new Date(),
        email: `deleted_${userId}@deleted.kalzo.local`,
      },
    });
  });

  return { deletedKeys };
}
