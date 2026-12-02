import { Router } from "express";
import * as mediaController from "../../controllers/media.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { sendSuccess } from "../../utils/response";
import { ROLES } from "../../utils/roles";
import * as mediaService from "../../services/media.service";

const router = Router();
const artistOnly = [authenticate, authorize(ROLES.ARTIST)] as const;
/** Artists (profile/media) + customers (chat media only; gated in controller). */
const uploadAuthed = [authenticate, authorize(ROLES.ARTIST, ROLES.CUSTOMER)] as const;

/**
 * @swagger
 * /media/uploads:
 *   post:
 *     tags: [Media]
 *     summary: Start direct-to-S3 upload (presigned)
 *     description: |
 *       Files ≤ 5MB get a single PUT URL (`mode=single`).
 *       Larger files use S3 multipart (`mode=multipart`) with 5MB parts.
 *       Frontend uploads bytes to S3, then calls /media/uploads/complete for multipart.
 *       Customers may only use purpose chatImage / chatVideo.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [purpose, contentType, fileSize]
 *             properties:
 *               purpose:
 *                 type: string
 *                 enum: [photo, artPhoto, faceVideo, reel, venueVideo, chatImage, chatVideo]
 *               contentType: { type: string, example: video/webm }
 *               fileSize: { type: integer, example: 12000000 }
 *               fileName: { type: string }
 *           example:
 *             purpose: faceVideo
 *             contentType: video/webm
 *             fileSize: 12000000
 *             fileName: intro.webm
 *     responses:
 *       201:
 *         description: Upload session started
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data: { $ref: '#/components/schemas/MediaUploadStart' }
 *             examples:
 *               single:
 *                 summary: File ≤5MB — one PUT URL
 *                 value:
 *                   success: true
 *                   data:
 *                     mode: single
 *                     key: artist-profile-images/e4f5a6b7-c8d9-0123-efab-234567890123/660e8400.webm
 *                     uploadUrl: https://s3.amazonaws.com/bucket/...?X-Amz-Signature=...
 *                     expiresIn: 3600
 *                     partSize: 5242880
 *               multipart:
 *                 summary: Larger file — multipart uploadId
 *                 value:
 *                   success: true
 *                   data:
 *                     mode: multipart
 *                     key: artist-profile-images/e4f5a6b7-c8d9-0123-efab-234567890123/660e8400.webm
 *                     uploadId: 2~VjGs..uploadIdExample
 *                     expiresIn: 3600
 *                     partSize: 5242880
 *       400:
 *         description: Invalid purpose/type/size
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Customer tried non-chat purpose
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/media/uploads", ...uploadAuthed, mediaController.startUpload);

/**
 * @swagger
 * /media/uploads/presign-part:
 *   post:
 *     tags: [Media]
 *     summary: Get or refresh a multipart part presigned URL
 *     description: Call again if a previous URL expired or a part upload failed with 403.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [key, uploadId, partNumber]
 *             properties:
 *               key:
 *                 type: string
 *                 description: S3 object key from POST /media/uploads
 *               uploadId:
 *                 type: string
 *                 description: Multipart uploadId from POST /media/uploads
 *               partNumber: { type: integer, minimum: 1 }
 *           example:
 *             key: artist-profile-images/e4f5a6b7-c8d9-0123-efab-234567890123/660e8400.webm
 *             uploadId: 2~VjGs..uploadIdExample
 *             partNumber: 2
 *     responses:
 *       200:
 *         description: Presigned part URL
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 uploadUrl: https://s3.amazonaws.com/bucket/...?partNumber=2&X-Amz-Signature=...
 *                 partNumber: 2
 *                 expiresIn: 3600
 *       400:
 *         description: Invalid request
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/media/uploads/presign-part", ...uploadAuthed, mediaController.presignPart);

/**
 * @swagger
 * /media/uploads/complete:
 *   post:
 *     tags: [Media]
 *     summary: Complete S3 multipart upload (merge parts)
 *     description: |
 *       Finalize a multipart upload after all parts are PUT to S3.
 *       Pass every part's `partNumber` and `etag` (strip quotes from the ETag header value if present).
 *       Returns the stable `key` to reference in `POST /artist/profile` or chat messages.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [key, uploadId, parts]
 *             properties:
 *               key: { type: string }
 *               uploadId: { type: string }
 *               parts:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [partNumber, etag]
 *                   properties:
 *                     partNumber: { type: integer }
 *                     etag:
 *                       type: string
 *                       description: ETag header value returned by S3 after each part PUT
 *           example:
 *             key: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/660e8400.mp4
 *             uploadId: "2~VjGs..uploadIdExample"
 *             parts:
 *               - partNumber: 1
 *                 etag: '"d41d8cd98f00b204e9800998ecf8427e"'
 *               - partNumber: 2
 *                 etag: '"6b7b9c2d8f3e1a0b5c4d3e2f1a0b9c8d"'
 *               - partNumber: 3
 *                 etag: '"9f86d081884c7d659a2feaa0c55ad015"'
 *     responses:
 *       200:
 *         description: Object merged on S3 — use key in profile or chat payloads
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     key: { type: string }
 *                     url: { type: string, format: uri }
 *             example:
 *               success: true
 *               data:
 *                 key: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/660e8400.mp4
 *                 url: https://cdn.example.com/artist-profile-images/.../660e8400.mp4
 *       400:
 *         description: Invalid or incomplete parts list
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Each part needs an etag from S3 }
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Unauthorized }
 */
router.post("/media/uploads/complete", ...uploadAuthed, mediaController.completeUpload);

/**
 * @swagger
 * /media/uploads/abort:
 *   post:
 *     tags: [Media]
 *     summary: Abort an in-progress multipart upload
 *     description: |
 *       Cancels a multipart session on S3 when the user abandons upload or starts over.
 *       Does not delete a fully completed object — use `POST /media/discard` for that.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [key, uploadId]
 *             properties:
 *               key: { type: string }
 *               uploadId: { type: string }
 *           example:
 *             key: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/660e8400.mp4
 *             uploadId: "2~VjGs..uploadIdExample"
 *     responses:
 *       200:
 *         description: Multipart upload aborted on S3
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     message: { type: string, example: Upload aborted. }
 *             example:
 *               success: true
 *               data:
 *                 message: Upload aborted.
 *       400:
 *         description: Invalid key or uploadId
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Invalid media key for this artist }
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Unauthorized }
 */
router.post("/media/uploads/abort", ...uploadAuthed, mediaController.abortUpload);

/**
 * @swagger
 * /media/discard:
 *   post:
 *     tags: [Media]
 *     summary: Delete an owned S3 object (replace / abandoned upload)
 *     description: |
 *       Removes an object the caller owns under `artist-profile-images/{userId}/…` or `chat-images/{userId}/…`.
 *       Use when the user re-uploads a photo before submitting profile, or abandons a completed upload they no longer need.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [key]
 *             properties:
 *               key:
 *                 type: string
 *                 description: Full S3 object key returned from upload start/complete
 *           example:
 *             key: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/old-draft.jpg
 *     responses:
 *       200:
 *         description: Object deleted (best-effort)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     message: { type: string }
 *                     key: { type: string }
 *             example:
 *               success: true
 *               data:
 *                 message: Media discarded.
 *                 key: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/old-draft.jpg
 *       400:
 *         description: Invalid or unowned key
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Invalid media key for this artist }
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Unauthorized }
 */
router.post("/media/discard", ...uploadAuthed, mediaController.discardMedia);

/**
 * @swagger
 * /media/url:
 *   get:
 *     tags: [Media]
 *     summary: Resolve an S3 object key to a public URL
 *     description: |
 *       Public helper — no auth. Verifies the object exists in S3 before returning the CDN URL.
 *       Prefer stored `photoUrl` / `reelUrls` from artist APIs when already present.
 *     parameters:
 *       - in: query
 *         name: path
 *         required: true
 *         description: S3 object key, e.g. artist-profile-images/{userId}/{file}.jpg
 *         schema: { type: string }
 *         example: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/550e8400.jpg
 *     responses:
 *       200:
 *         description: Public media URL
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     path: { type: string }
 *                     url: { type: string, format: uri }
 *                     signedUrl: { type: string, format: uri }
 *             example:
 *               success: true
 *               data:
 *                 path: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/550e8400.jpg
 *                 url: https://cdn.example.com/artist-profile-images/.../550e8400.jpg
 *                 signedUrl: https://cdn.example.com/artist-profile-images/.../550e8400.jpg
 *       400:
 *         description: path missing/invalid
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: path is required }
 *       404:
 *         description: Object not found in S3
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Media file not found }
 */
router.get("/media/url", async (req, res) => {
  const key = mediaService.normalizeObjectKey(String(req.query.path ?? ""));
  if (!key) throw new ApiError(400, "path is required");

  const exists = await mediaService.mediaExists(key);
  if (!exists) throw new ApiError(404, "Media file not found");

  const url = mediaService.publicUrl(key);
  sendSuccess(res, {
    path: key,
    url,
    signedUrl: url,
  });
});

/**
 * @swagger
 * /media/{objectKey}:
 *   get:
 *     tags: [Media]
 *     summary: Redirect to the public S3 URL for an object key
 *     description: |
 *       Public shortcut — responds with HTTP 302 to the CDN/S3 URL when the object exists.
 *       Path may contain slashes (wildcard route); encode segments when calling from clients.
 *       Example request path: `/media/artist-profile-images/{userId}/photo.jpg`
 *     parameters:
 *       - in: path
 *         name: objectKey
 *         required: true
 *         description: Full object key path (may include slashes)
 *         schema: { type: string }
 *         example: artist-profile-images/a1b2c3d4-e5f6-7890-abcd-ef1234567890/550e8400.jpg
 *     responses:
 *       302:
 *         description: Redirect to public S3/CDN URL (no JSON body)
 *       400:
 *         description: Invalid or unsafe path
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Invalid media path }
 *       404:
 *         description: Not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Media file not found }
 */
router.get("/media/*objectKey", async (req, res) => {
  const raw = String(req.params.objectKey ?? "").replace(/^\//, "");
  const key = mediaService.normalizeObjectKey(decodeURIComponent(raw));
  if (!key) throw new ApiError(400, "Invalid media path");

  const exists = await mediaService.mediaExists(key);
  if (!exists) throw new ApiError(404, "Media file not found");

  res.redirect(302, mediaService.publicUrl(key));
});

export default router;
