import multer from "multer";

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  if (file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf")) {
    cb(null, true);
  } else {
    cb(new Error("Only PDF files are allowed!"), false);
  }
};

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB per file limit
    files: 10 // Max 10 files per order
  },
  fileFilter,
});

export const uploadDocuments = upload.fields([
  { name: "documents", maxCount: 10 },
  { name: "document", maxCount: 1 }
]);

export default upload;
