const path = require("path");
const swaggerJsdoc = require("swagger-jsdoc");

// Development runs the TypeScript sources; the production build runs compiled JS from dist/.
const isProduction = process.env.NODE_ENV === "production";
const backendRoot = path.resolve(__dirname, "..", "..");
const routesDir = path.join(backendRoot, isProduction ? "dist" : "src", "routes");
const routeFiles = isProduction ? "**/*.routes.js" : "**/*.routes.ts";

const options = {
  definition: {
    openapi: "3.0.3",
    info: {
      title: "Kalzo API",
      version: "1.0.0",
      description: "REST API for the Kalzo web and mobile apps. Auth is email OTP (static OTP while email delivery is pending).",
    },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
      schemas: {
        Error: {
          type: "object",
          properties: {
            success: { type: "boolean", example: false },
            message: { type: "string" },
          },
        },
        PaginationMeta: {
          type: "object",
          description: "Standard page/limit metadata returned with list endpoints",
          properties: {
            page: { type: "integer", minimum: 1, example: 1 },
            limit: { type: "integer", minimum: 1, maximum: 100, example: 10 },
            totalCount: { type: "integer", example: 42 },
            totalPages: { type: "integer", example: 5 },
            hasNextPage: { type: "boolean", example: true },
            hasPrevPage: { type: "boolean", example: false },
          },
        },
        User: {
          type: "object",
          properties: {
            id: {
              type: "string",
              format: "uuid",
              example: "e4f5a6b7-c8d9-0123-efab-234567890123",
              description: "User.id — account UUID (JWT subject)",
            },
            email: { type: "string", format: "email", example: "rahul@example.com" },
            role: { type: "string", enum: ["CUSTOMER", "ARTIST", "ADMIN"], example: "CUSTOMER" },
            isActive: { type: "boolean", example: true, description: "false until the signup OTP is verified" },
            createdAt: { type: "string", format: "date-time", example: "2026-03-01T10:00:00.000Z" },
            updatedAt: { type: "string", format: "date-time", example: "2026-03-10T08:30:00.000Z" },
          },
        },
        AuthResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "object",
              properties: {
                token: { type: "string" },
                user: { $ref: "#/components/schemas/User" },
              },
            },
          },
        },
        CustomerProfile: {
          type: "object",
          properties: {
            id: {
              type: "string",
              format: "uuid",
              example: "f5a6b7c8-d9e0-1234-fabc-345678901234",
              description: "CustomerProfile.id UUID (linked to User.id)",
            },
            fullName: { type: "string", example: "Rahul Sharma" },
            location: { type: "string", example: "Mumbai" },
            customerType: { type: "string", example: "Individual / family" },
            reasonForBooking: { type: "string", example: "Wedding" },
            businessName: { type: "string", nullable: true, example: null },
            mobileNumber: { type: "string", example: "9876543210" },
          },
        },
        ArtistProfile: {
          type: "object",
          properties: {
            id: {
              type: "string",
              format: "uuid",
              example: "c3d4e5f6-a7b8-9012-cdef-123456789012",
              description: "ArtistProfile.id — use as artistId / artistProfileId in bookings and chat",
            },
            userId: {
              type: "string",
              format: "uuid",
              example: "d4e5f6a7-b8c9-0123-def0-234567890123",
              description: "User.id of the artist account",
            },
            mobileNumber: { type: "string", example: "9123456780" },
            stageName: { type: "string", nullable: true, example: "DJ Nova" },
            legalName: { type: "string", nullable: true, example: "Amit Kumar" },
            baseCity: { type: "string", nullable: true, example: "Mumbai" },
            stateName: { type: "string", nullable: true, example: "Maharashtra" },
            currentCity: { type: "string", nullable: true, example: "Mumbai" },
            currentState: { type: "string", nullable: true, example: "Maharashtra" },
            preferredCities: { type: "array", items: { type: "string" }, example: ["Mumbai", "Pune"] },
            preferredStates: { type: "array", items: { type: "string" }, example: ["Maharashtra", "Goa"] },
            discipline: { type: "string", nullable: true, example: "Music" },
            subcategory: { type: "string", nullable: true, example: "DJ" },
            bio: { type: "string", nullable: true, example: "Wedding and corporate events across Maharashtra." },
            instagram: { type: "string", nullable: true, example: "@djnova" },
            rateInr: { type: "integer", nullable: true, example: 15000 },
            pricingUnit: { type: "string", enum: ["hour", "event", "plate"], example: "event" },
            travelSetting: { type: "string", enum: ["including", "excluding", "none"], example: "excluding" },
            travelChargeInr: { type: "integer", example: 2000 },
            stayChargeInr: { type: "integer", example: 0 },
            cityRates: { type: "object", additionalProperties: true },
            photoPath: { type: "string", nullable: true, description: "S3 object key" },
            artPhotoPath: { type: "string", nullable: true },
            faceVideoPath: { type: "string", nullable: true },
            reels: { type: "array", items: { type: "string" }, maxItems: 4, description: "S3 object keys" },
            photoUrl: { type: "string", format: "uri", nullable: true, description: "Public S3 URL" },
            artPhotoUrl: { type: "string", format: "uri", nullable: true },
            faceVideoUrl: { type: "string", format: "uri", nullable: true },
            reelUrls: { type: "array", items: { type: "string", format: "uri" }, maxItems: 4 },
            primaryReel: { type: "integer", minimum: 0, maximum: 3 },
            verificationStatus: {
              type: "string",
              enum: ["unverified", "verified", "rejected"],
              example: "verified",
            },
            rejectionReason: { type: "string", nullable: true, example: null },
            kycStatus: {
              type: "string",
              enum: ["not_started", "pending", "success", "failed"],
              example: "success",
              description: "Surepass Digilocker KYC status (separate from admin verification)",
            },
            kycClientId: { type: "string", nullable: true },
            kycVerifiedName: { type: "string", nullable: true },
            kycMaskedAadhaar: { type: "string", nullable: true },
            kycDob: { type: "string", nullable: true },
            kycGender: { type: "string", nullable: true },
            kycVerifiedAt: { type: "string", format: "date-time", nullable: true },
            bankAccountHolder: { type: "string", nullable: true, description: "Admin-only in list/detail responses" },
            bankName: { type: "string", nullable: true },
            bankAccountNumber: { type: "string", nullable: true },
            bankIfsc: { type: "string", nullable: true },
          },
        },
        RejectArtistRequest: {
          type: "object",
          required: ["reason"],
          properties: {
            reason: { type: "string", minLength: 1, maxLength: 2000, description: "Required rejection comment" },
          },
        },

        CustomerSignupRequest: {
          type: "object",
          required: ["email", "fullName", "location", "customerType", "reasonForBooking", "mobileNumber"],
          properties: {
            email: { type: "string", format: "email", example: "rahul@example.com" },
            fullName: { type: "string", example: "Rahul Sharma" },
            location: { type: "string", description: "City", example: "Mumbai" },
            customerType: { type: "string", description: '"You are" dropdown value, e.g. Individual / family', example: "Individual / family" },
            reasonForBooking: { type: "string", description: "Reason for booking dropdown value", example: "Wedding" },
            businessName: { type: "string", maxLength: 120, description: "Optional; for business customers (hotel, corporate, café, etc.)", example: "Sunrise Banquets" },
            mobileNumber: { type: "string", pattern: "^\\d{10}$", description: "10-digit mobile number without +91", example: "9876543210" },
          },
        },
        ArtistSignupRequest: {
          type: "object",
          required: ["email", "mobileNumber"],
          properties: {
            email: { type: "string", format: "email", example: "nova@example.com" },
            mobileNumber: { type: "string", pattern: "^\\d{10}$", description: "10-digit mobile number without +91", example: "9123456780" },
          },
        },
        MeResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "object",
              properties: {
                user: { $ref: "#/components/schemas/User" },
                profile: {
                  description: "CustomerProfile for customers, ArtistProfile for artists, null otherwise",
                  nullable: true,
                  oneOf: [
                    { $ref: "#/components/schemas/CustomerProfile" },
                    { $ref: "#/components/schemas/ArtistProfile" },
                  ],
                },
              },
            },
          },
        },
        CustomerSignupResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "object",
              properties: {
                message: { type: "string", example: "Account created. Verify the OTP to activate it." },
                user: { $ref: "#/components/schemas/User" },
                profile: { $ref: "#/components/schemas/CustomerProfile" },
              },
            },
          },
        },
        ArtistSignupResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "object",
              properties: {
                message: { type: "string", example: "Account created. Verify the OTP to activate it." },
                user: { $ref: "#/components/schemas/User" },
                profile: { $ref: "#/components/schemas/ArtistProfile" },
              },
            },
          },
        },
        LoginOtpResponse: {
          type: "object",
          properties: {
            success: { type: "boolean", example: true },
            data: {
              type: "object",
              properties: {
                message: { type: "string", example: "OTP sent. Enter the code to log in." },
                email: { type: "string", format: "email" },
                cooldownSeconds: { type: "integer", example: 60 },
              },
            },
          },
        },
        BookingArtistSnippet: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "ArtistProfile.id" },
            stageName: { type: "string", nullable: true },
            discipline: { type: "string", nullable: true },
            subcategory: { type: "string", nullable: true },
            rateInr: { type: "integer", nullable: true },
            baseCity: { type: "string", nullable: true },
            photoUrl: { type: "string", format: "uri", nullable: true },
            email: { type: "string", format: "email" },
          },
        },
        BookingCustomerSnippet: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "User.id (CUSTOMER)" },
            email: { type: "string", format: "email" },
            fullName: { type: "string", nullable: true },
            mobileNumber: { type: "string", nullable: true },
            location: { type: "string", nullable: true },
          },
        },
        BookingReviewSnippet: {
          type: "object",
          nullable: true,
          properties: {
            id: { type: "string", format: "uuid", description: "Review.id" },
            rating: { type: "integer", minimum: 1, maximum: 5 },
            body: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        Booking: {
          type: "object",
          description: "Booking row from toBookingDto — shape varies slightly by audience",
          properties: {
            id: { type: "string", format: "uuid", description: "Booking.id" },
            customerUserId: { type: "string", format: "uuid", description: "User.id of patron" },
            artistProfileId: { type: "string", format: "uuid", description: "ArtistProfile.id" },
            eventDate: { type: "string", format: "date", example: "2026-11-24" },
            weekday: { type: "integer", minimum: 0, maximum: 6 },
            day: { type: "string", example: "monday" },
            address: { type: "string" },
            guests: { type: "string", nullable: true },
            note: { type: "string", nullable: true },
            amountInr: { type: "integer", description: "Artist earnings (excludes platform fee)" },
            platformFeeInr: { type: "integer" },
            customerPaysInr: { type: "integer", description: "amountInr + platformFeeInr" },
            totalPaidInr: { type: "integer" },
            status: {
              type: "string",
              enum: ["pending", "accepted", "rejected", "arrived", "arrival_confirmed", "performing", "finished", "completed", "cancelled"],
            },
            paymentStatus: { type: "string", enum: ["unpaid", "created", "paid"] },
            razorpayOrderId: { type: "string", nullable: true },
            razorpayPaymentId: { type: "string", nullable: true },
            paidAt: { type: "string", format: "date-time", nullable: true },
            codeReveal: { type: "string", enum: ["none", "arrival", "closing"] },
            arrivalCode: { type: "string", nullable: true, description: "Patron-only when codeReveal=arrival" },
            closingCode: { type: "string", nullable: true, description: "Patron-only when codeReveal=closing" },
            hasVenueVideo: { type: "boolean" },
            venueVideoUrl: { type: "string", format: "uri", nullable: true },
            payoutStatus: { type: "string" },
            review: { $ref: "#/components/schemas/BookingReviewSnippet" },
            artist: { $ref: "#/components/schemas/BookingArtistSnippet" },
            customer: { $ref: "#/components/schemas/BookingCustomerSnippet" },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        PaymentOrderPayload: {
          type: "object",
          properties: {
            message: { type: "string" },
            bookingId: { type: "string", format: "uuid", description: "Booking.id" },
            amountInr: { type: "integer", description: "customerPaysInr (INR)" },
            amountPaise: { type: "integer" },
            currency: { type: "string", example: "INR" },
            keyId: { type: "string", nullable: true },
            orderId: { type: "string", description: "Razorpay order id" },
            paymentStatus: { type: "string" },
            reused: { type: "boolean" },
            alreadyPaid: { type: "boolean" },
            booking: { $ref: "#/components/schemas/Booking" },
          },
        },
        MediaUploadStart: {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["single", "multipart"] },
            key: { type: "string", description: "S3 object key — reference in profile/booking/chat payloads" },
            uploadUrl: { type: "string", format: "uri", description: "Present when mode=single" },
            uploadId: { type: "string", description: "Present when mode=multipart" },
            expiresIn: { type: "integer", example: 3600 },
            partSize: { type: "integer", example: 5242880 },
          },
        },
        WalletSummary: {
          type: "object",
          properties: {
            availableInr: { type: "integer", example: 18750 },
            totalEarnedInr: { type: "integer", example: 25000 },
            totalWithdrawnInr: { type: "integer", example: 0 },
            pendingWithdrawInr: { type: "integer", example: 2000 },
          },
        },
        WalletEarning: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "ArtistWalletEarning.id" },
            bookingId: { type: "string", format: "uuid", description: "Booking.id" },
            artistProfileId: { type: "string", format: "uuid" },
            customerUserId: { type: "string", format: "uuid" },
            customerName: { type: "string" },
            eventDate: { type: "string", format: "date" },
            bookingAmountInr: { type: "integer" },
            platformFeeInr: { type: "integer" },
            advanceInr: { type: "integer" },
            balanceInr: { type: "integer" },
            creditedInr: { type: "integer" },
            paymentStatus: { type: "string", enum: ["pending", "advance_credited", "completed"] },
            advanceCreditedAt: { type: "string", format: "date-time", nullable: true },
            balanceCreditedAt: { type: "string", format: "date-time", nullable: true },
          },
        },
        WalletWithdrawal: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "WalletWithdrawRequest.id" },
            artistProfileId: { type: "string", format: "uuid" },
            amountInr: { type: "integer" },
            status: { type: "string", enum: ["pending", "approved", "rejected", "paid"] },
            adminRemark: { type: "string", nullable: true },
            reviewedByUserId: { type: "string", format: "uuid", nullable: true, description: "Admin User.id" },
            reviewedAt: { type: "string", format: "date-time", nullable: true },
            paidAt: { type: "string", format: "date-time", nullable: true },
            bank: {
              type: "object",
              nullable: true,
              properties: {
                holder: { type: "string" },
                bankName: { type: "string" },
                accountNumber: { type: "string" },
                ifsc: { type: "string" },
              },
            },
          },
        },
        Conversation: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "Conversation.id" },
            artist_id: { type: "string", format: "uuid", description: "ArtistProfile.id (alias)" },
            artist_profile_id: { type: "string", format: "uuid" },
            artist_name: { type: "string" },
            artist_owner_id: { type: "string", format: "uuid", description: "Artist User.id" },
            customer_user_id: { type: "string", format: "uuid", description: "Patron User.id" },
            participant_name: { type: "string" },
            latest_message: { type: "string", nullable: true },
            last_message_at: { type: "string", format: "date-time", nullable: true },
            unread_count: { type: "integer" },
            status: { type: "string", example: "active" },
            created_at: { type: "string", format: "date-time" },
            updated_at: { type: "string", format: "date-time" },
          },
        },
        ChatMessage: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "ChatMessage.id" },
            conversation_id: { type: "string", format: "uuid" },
            sender_id: { type: "string", format: "uuid", description: "User.id of sender" },
            body: { type: "string" },
            image_path: { type: "string", nullable: true },
            image_url: { type: "string", format: "uri", nullable: true },
            media_mime: { type: "string", nullable: true },
            media: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  path: { type: "string" },
                  mime: { type: "string" },
                  url: { type: "string", format: "uri" },
                },
              },
            },
            created_at: { type: "string", format: "date-time" },
            seen_by_peer: { type: "boolean" },
          },
        },
        DeviceRegistration: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid", description: "DeviceToken.id" },
            platform: { type: "string", enum: ["web", "android", "ios"] },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
      },
    },
    paths: {
      "/health": {
        get: {
          tags: ["Health"],
          summary: "Backend server status",
          servers: [{ url: "/" }],
          responses: {
            200: {
              description: "Server is running",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      status: { type: "string", example: "ok" },
                      message: { type: "string", example: "Backend server is healthy" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  // swagger-jsdoc globs need forward slashes, including on Windows.
  apis: [path.join(routesDir, routeFiles).replace(/\\/g, "/")],
};

module.exports = swaggerJsdoc(options);
