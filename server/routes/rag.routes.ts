import { Router } from 'express';
import multer from 'multer';
import { ragController } from '../controllers/rag.controller';
import { authMiddleware, requireRoles } from '../middlewares/auth.middleware';
import { dbSessionMiddleware } from '../middlewares/db-session.middleware';
import { ValidationError } from '../errors/app-error';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 30 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
      'text/markdown',
    ];
    if (allowedMimes.includes(file.mimetype) || Boolean(file.originalname.match(/\.(pdf|docx|txt|md)$/i))) {
      cb(null, true);
    } else {
      cb(new ValidationError('Chỉ chấp nhận tệp văn bản định dạng PDF, DOCX, TXT hoặc MD.') as unknown as null, false);
    }
  },
});

router.get(
  '/documents',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  ragController.getDocuments.bind(ragController)
);

router.post(
  '/documents/preview',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  upload.single('document'),
  ragController.preview.bind(ragController)
);

router.patch(
  '/documents/:id/status',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  ragController.updateStatus.bind(ragController)
);

router.post(
  '/documents/upload',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  upload.single('document'),
  ragController.upload.bind(ragController)
);

router.delete(
  '/documents/:id',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  ragController.delete.bind(ragController)
);

router.post(
  '/documents/:id/repair',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  ragController.repair.bind(ragController)
);

router.post(
  '/query',
  authMiddleware,
  requireRoles('admin_manager', 'super_admin'),
  dbSessionMiddleware,
  ragController.query.bind(ragController)
);

export const ragRouter = router;
