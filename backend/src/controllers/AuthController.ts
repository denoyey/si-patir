import { Request, Response } from 'express';
import { AuthService } from '../services/AuthService.js';

export class AuthController {
  private authService: AuthService;

  constructor() {
    this.authService = AuthService.getInstance();
  }

  public login = async (req: Request, res: Response): Promise<void> => {
    try {
      const { username, password } = req.body || {};
      if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
        res.status(400).json({
          success: false,
          error: 'Username dan password wajib diisi.',
        });
        return;
      }

      const result = await this.authService.authenticate(username, password);
      if (!result) {
        res.status(401).json({
          success: false,
          error: 'Username atau password salah.',
        });
        return;
      }

      res.status(200).json({
        success: true,
        token: result.token,
        user: result.user,
        expiresIn: result.expiresIn,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'Gagal memproses autentikasi.',
      });
    }
  };

  public me = async (req: Request, res: Response): Promise<void> => {
    if (!req.authUser) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }
    res.status(200).json({
      success: true,
      user: req.authUser,
    });
  };

  public logout = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({
      success: true,
      message: 'Logout berhasil.',
    });
  };
}
