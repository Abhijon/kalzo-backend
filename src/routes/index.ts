import { Router } from "express";
import adminRoutes from "./admin/admin.routes";
import authRoutes from "./auth/auth.routes";
import artistRoutes from "./artist/artist.routes";
import availabilityRoutes from "./availability/availability.routes";
import bookingRoutes from "./booking/booking.routes";
import catalogRoutes from "./catalog/catalog.routes";
import customerRoutes from "./customer/customer.routes";
import favoriteRoutes from "./favorite/favorite.routes";
import kycRoutes from "./kyc/kyc.routes";
import mediaRoutes from "./media/media.routes";
import paymentRoutes from "./payment/payment.routes";
import reviewRoutes from "./review/review.routes";
import notificationRoutes from "./notification/notification.routes";
import chatRoutes from "./chat/chat.routes";
import walletRoutes from "./wallet/wallet.routes";
import supportRoutes from "./support/support.routes";

const router = Router();

router.use("/", authRoutes);
router.use("/", customerRoutes);
router.use("/", favoriteRoutes);
router.use("/", artistRoutes);
router.use("/", availabilityRoutes);
router.use("/", bookingRoutes);
router.use("/", paymentRoutes);
router.use("/", reviewRoutes);
router.use("/", notificationRoutes);
router.use("/", chatRoutes);
router.use("/", walletRoutes);
router.use("/", catalogRoutes);
router.use("/", kycRoutes);
router.use("/", adminRoutes);
router.use("/", mediaRoutes);
router.use("/", supportRoutes);

export default router;
