import { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import { EnvironmentConfig } from '../config/EnvironmentConfig.js';
import { AuthService, AuthUser } from '../services/AuthService.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export class SecurityMiddleware {
  private static config = EnvironmentConfig.getInstance();

  /**
   * Mengamankan HTTP response headers dengan Helmet (anti-XSS, clickjacking, MIME sniffing)
   */
  public static configureHelmet() {
    return helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          'script-src-attr': ["'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
        },
      },
      crossOriginEmbedderPolicy: false,
    });
  }

  /**
   * Rate Limiter Umum: 120 request per menit per IP
   */
  public static generalRateLimiter() {
    return rateLimit({
      windowMs: 60 * 1000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: 'Too many requests, please slow down.',
      },
    });
  }

  /**
   * Rate Limiter Ketat untuk Webhook Endpoint: 30 request per menit
   */
  public static webhookRateLimiter() {
    return rateLimit({
      windowMs: 60 * 1000,
      max: 30,
      message: {
        success: false,
        error: 'Webhook rate limit exceeded.',
      },
    });
  }

  /**
   * Rate Limiter Ketat untuk Login Endpoint: 10 percobaan per menit per IP (Anti Brute-Force)
   */
  public static authRateLimiter() {
    return rateLimit({
      windowMs: 60 * 1000,
      max: 10,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: 'Terlalu banyak percobaan login. Silakan tunggu 1 menit.',
      },
    });
  }

  /**
   * Middleware Autentikasi Bearer Token (HS256 + Timing-Safe)
   */
  public static requireAuth(req: Request, res: Response, next: NextFunction): void {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        success: false,
        error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.',
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    const user = AuthService.getInstance().verifyToken(token);
    if (!user) {
      res.status(401).json({
        success: false,
        error: 'Sesi tidak valid atau sudah kedaluwarsa. Silakan login ulang.',
      });
      return;
    }

    req.authUser = user;
    next();
  }

  /**
   * Middleware Otorisasi Khusus Tech Lead
   */
  public static requireTechLead(req: Request, res: Response, next: NextFunction): void {
    if (!req.authUser || req.authUser.role !== 'lead') {
      res.status(403).json({
        success: false,
        error: 'Akses ditolak: Hanya Tech Lead (@denoyey) yang berhak melakukan aksi ini.',
      });
      return;
    }
    next();
  }

  /**
   * Strict CORS Policy
   */
  public static configureCors() {
    return cors({
      origin: (origin, callback) => {
        // Izinkan request tanpa origin (seperti curl atau local git hook)
        if (!origin) return callback(null, true);
        if (SecurityMiddleware.config.corsOrigins.includes(origin) || origin.includes('localhost')) {
          return callback(null, true);
        }
        return callback(new Error('CORS Policy: Origin not allowed'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Hub-Signature-256', 'X-Actor-User'],
      credentials: true,
    });
  }

  /**
   * Global Error Sanitizer Middleware (Mencegah Information Disclosure / Stack Leak)
   */
  public static globalErrorHandler(err: any, req: Request, res: Response, next: NextFunction) {
    const isDev = SecurityMiddleware.config.nodeEnv === 'development';

    console.error(`[SecurityMiddleware] Handled Error at ${req.method} ${req.url}:`, err.message);

    res.status(err.status || 500).json({
      success: false,
      error: isDev ? err.message : 'Internal Server Error. Request safely handled.',
      timestamp: new Date().toISOString(),
    });
  }
}

