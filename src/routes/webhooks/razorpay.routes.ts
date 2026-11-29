import express, { Router } from "express";
import * as webhookController from "../../controllers/webhook.controller";

const router = Router();

router.post(
  "/razorpay",
  express.raw({ type: "application/json" }),
  webhookController.razorpayWebhook,
);

export default router;
