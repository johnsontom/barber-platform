"use strict";

/** @file Salon image storage, accepted MIME types, file limits, and upload error responses. */
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const multer = require("multer");
/** Configure image storage once; each route selects its expected upload field. */
class SalonUploads {
  constructor({
    projectRoot
  }) {
    const salonUploadDir = path.join(projectRoot, "public", "uploads", "salons");
    this.handle = this.handle.bind(this);
    fs.mkdirSync(salonUploadDir, {
      recursive: true
    });
    const allowedImageTypes = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp"
    };
    const salonStorage = multer.diskStorage({
      destination: (req, file, cb) => {
        cb(null, salonUploadDir);
      },
      filename: (req, file, cb) => {
        const extension = allowedImageTypes[file.mimetype];
        if (!extension) {
          return cb(new Error("Only JPG, PNG and WebP images are allowed."));
        }
        cb(null, `${crypto.randomUUID()}${extension}`);
      }
    });
    const salonUpload = multer({
      storage: salonStorage,
      limits: {
        fileSize: 5 * 1024 * 1024,
        files: 8
      },
      fileFilter: (req, file, cb) => {
        if (!allowedImageTypes[file.mimetype]) {
          return cb(new Error("Only JPG, PNG and WebP images are allowed."));
        }
        cb(null, true);
      }
    });
    this.middleware = salonUpload;
  }

  /** Turn upload failures into the same clear HTTP 400 response used by salon forms. */
  handle(middleware) {
    return (req, res, next) => {
      middleware(req, res, error => {
        if (error) {
          return res.status(400).send(error instanceof multer.MulterError ? "Upload failed. Images must be no larger than 5 MB each, with a maximum of 8 gallery images." : error.message);
        }
        next();
      });
    };
  }
}

module.exports = SalonUploads;
