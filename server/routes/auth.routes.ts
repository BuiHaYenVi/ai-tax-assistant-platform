// ==============================================================================
// Định tuyến Endpoint Xác thực (Authentication Routes)
// Hệ thống: ThuTra TNCN
// ==============================================================================

import { Router, Request, Response, NextFunction } from 'express';
import { authController } from '../controllers/auth.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { dbSessionMiddleware } from '../middlewares/db-session.middleware';
import { validateLoginRequest } from '../middlewares/validation.middleware';
import { otpService } from '../services/otp.service';

const router = Router();

/**
 * @route   POST /api/auth/send-register-otp
 * @desc    Gửi mã OTP xác thực email trước khi đăng ký
 * @access  Public
 */
router.post('/send-register-otp', dbSessionMiddleware, authController.sendRegisterOtp);

/**
 * @route   POST /api/auth/register
 * @desc    Đăng ký tài khoản người nộp thuế mới
 * @access  Public
 */
router.post('/register', dbSessionMiddleware, authController.register);

/**
 * @route   POST /api/auth/forgot-password
 * @desc    Gửi mã OTP qua email để khôi phục mật khẩu
 * @access  Public
 */
router.post('/forgot-password', dbSessionMiddleware, authController.forgotPassword);

/**
 * @route   POST /api/auth/reset-password
 * @desc    Xác thực mã OTP và đặt lại mật khẩu mới
 * @access  Public
 */
router.post('/reset-password', dbSessionMiddleware, authController.resetPassword);

/**
 * @route   POST /api/auth/login
 * @desc    Đăng nhập tài khoản và nhận Access Token + Refresh Token
 * @access  Public
 */
router.post('/login', validateLoginRequest, authController.login);

/**
 * @route   POST /api/auth/refresh
 * @desc    Cấp mới Access Token từ Refresh Token
 * @access  Public
 */
router.post('/refresh', dbSessionMiddleware, authController.refreshToken);

/**
 * @route   GET /api/auth/me
 * @desc    Lấy thông tin tài khoản hiện tại qua RLS Session Context
 * @access  Private (Bearer Token required)
 */
router.get('/me', authMiddleware, dbSessionMiddleware, authController.getMe);

/**
 * @route   POST /api/auth/logout
 * @desc    Thu hồi phiên làm việc và đăng xuất an toàn
 * @access  Private (Bearer Token required)
 */
router.post('/logout', authMiddleware, authController.logout);

router.post('/otp/send', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, purpose } = req.body;
    const result = await otpService.sendOtp(email, purpose || 'verify_email');
    res.status(200).json({ success: true, statusCode: 200, message: 'Đã gửi mã xác thực OTP.', data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/otp/verify', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, otp, purpose } = req.body;
    const result = await otpService.verifyOtp(email, otp, purpose || 'verify_email');
    res.status(200).json({ success: true, statusCode: 200, message: 'Xác thực OTP thành công.', data: result });
  } catch (err) {
    next(err);
  }
});

export const authRouter = router;
