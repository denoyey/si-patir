import crypto from 'crypto';
import { EnvironmentConfig } from '../config/EnvironmentConfig.js';
import { DatabaseService } from '../database/DatabaseService.js';
import { MemberRepository } from '../database/repositories/MemberRepository.js';

export type UserRole = 'lead' | 'member';

export interface AuthUser {
  username: string;
  name: string;
  role: UserRole;
}

interface TokenPayload extends AuthUser {
  sub: string;
  iat: number;
  exp: number;
}

interface CredentialRecord {
  username: string;
  name: string;
  role: UserRole;
  passwordHash: string;
}

/**
 * AuthService — Autentikasi & Otorisasi Berbasis Scrypt + Signed Token (HS256)
 * - Password di-hash dengan crypto.scryptSync + random 16-byte salt
 * - Verifikasi password dan tanda tangan token menggunakan crypto.timingSafeEqual (anti-timing attack)
 */
export class AuthService {
  private static instance: AuthService;
  private config: EnvironmentConfig;
  private db: DatabaseService;
  private memberRepo: MemberRepository;
  private credentials: Map<string, CredentialRecord> = new Map();
  private readonly tokenTtlSeconds = 8 * 60 * 60; // 8 jam

  private constructor() {
    this.config = EnvironmentConfig.getInstance();
    this.db = DatabaseService.getInstance();
    this.memberRepo = new MemberRepository();
    this.seedDefaultCredentials();
  }

  public static getInstance(): AuthService {
    if (!AuthService.instance) {
      AuthService.instance = new AuthService();
    }
    return AuthService.instance;
  }

  private seedDefaultCredentials(): void {
    const leadPass = process.env.AUTH_LEAD_PASSWORD || 'sipatir123';
    const memberPass = process.env.AUTH_DEFAULT_PASSWORD || 'sipatir123';

    const defaults: Array<{ username: string; name: string; role: UserRole; password: string }> = [
      { username: 'denoyey', name: 'Deni', role: 'lead', password: leadPass },
      { username: 'Patirparkerr', name: 'Fatir', role: 'member', password: memberPass },
      { username: 'muhamadrafli16', name: 'Rafli', role: 'member', password: memberPass },
      { username: 'AATTTRAWRRR', name: 'Fajri', role: 'member', password: memberPass },
    ];

    for (const acc of defaults) {
      this.credentials.set(acc.username.toLowerCase(), {
        username: acc.username,
        name: acc.name,
        role: acc.role,
        passwordHash: this.hashPassword(acc.password),
      });
    }
  }

  public hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  public verifyPassword(password: string, storedHash: string): boolean {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    try {
      const keyBuf = Buffer.from(keyHex, 'hex');
      const derivedBuf = crypto.scryptSync(password, salt, 64);
      if (keyBuf.length !== derivedBuf.length) return false;
      return crypto.timingSafeEqual(keyBuf, derivedBuf);
    } catch {
      return false;
    }
  }

  public async authenticate(
    username: string,
    password: string
  ): Promise<{ token: string; user: AuthUser; expiresIn: number } | null> {
    const cleanUser = username.trim().replace(/^@/, '');
    if (!cleanUser || !password || cleanUser.length > 64 || password.length > 128) {
      return null;
    }

    const key = cleanUser.toLowerCase();
    let record: CredentialRecord | undefined;

    // 1. Cek di tabel users MySQL terlebih dahulu
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows]: any = await this.db.getPool()!.query(
          'SELECT username, name, role, password_hash FROM users WHERE LOWER(username) = ? LIMIT 1',
          [key]
        );
        if (rows && rows.length > 0) {
          record = {
            username: rows[0].username,
            name: rows[0].name,
            role: rows[0].role === 'lead' ? 'lead' : 'member',
            passwordHash: rows[0].password_hash,
          };
        }
      } catch (err: any) {
        console.warn('[AuthService] DB query error:', err.message);
      }
    }

    // 2. Fallback ke in-memory credentials (seed defaults)
    if (!record) {
      record = this.credentials.get(key);
      if (record && this.db.isConnected() && this.db.getPool()) {
        try {
          await this.db.getPool()!.query(
            `INSERT IGNORE INTO users (username, name, role, password_hash) VALUES (?, ?, ?, ?)`,
            [record.username, record.name, record.role, record.passwordHash]
          );
        } catch {}
      }
    }

    // 3. Jika anggota ada di tabel members tetapi belum ada di users, buatkan kredensial default
    if (!record) {
      const member = await this.memberRepo.findByUsername(cleanUser);
      if (!member) {
        // Jalankan dummy scrypt agar waktu eksekusi tetap konstan saat username tidak ditemukan
        this.verifyPassword(password, this.hashPassword('dummy_timing_pad'));
        return null;
      }
      const defaultPass = process.env.AUTH_DEFAULT_PASSWORD || 'sipatir123';
      const defaultRole: UserRole = member.github_username.toLowerCase() === 'denoyey' ? 'lead' : 'member';
      record = {
        username: member.github_username,
        name: member.name,
        role: defaultRole,
        passwordHash: this.hashPassword(defaultPass),
      };
      this.credentials.set(key, record);
      if (this.db.isConnected() && this.db.getPool()) {
        try {
          await this.db.getPool()!.query(
            `INSERT IGNORE INTO users (username, name, role, password_hash) VALUES (?, ?, ?, ?)`,
            [record.username, record.name, record.role, record.passwordHash]
          );
        } catch {}
      }
    }

    const valid = this.verifyPassword(password, record.passwordHash);
    if (!valid) {
      return null;
    }

    const user: AuthUser = {
      username: record.username,
      name: record.name,
      role: record.role,
    };

    const token = this.signToken(user);
    return { token, user, expiresIn: this.tokenTtlSeconds };
  }

  public signToken(user: AuthUser): string {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payloadObj: TokenPayload = {
      sub: user.username,
      username: user.username,
      name: user.name,
      role: user.role,
      iat: now,
      exp: now + this.tokenTtlSeconds,
    };
    const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
    const signature = crypto
      .createHmac('sha256', this.config.authSecret)
      .update(`${header}.${payload}`)
      .digest('base64url');

    return `${header}.${payload}.${signature}`;
  }

  public verifyToken(token: string): AuthUser | null {
    if (!token || typeof token !== 'string' || token.length > 2048) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, payload, signature] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.config.authSecret)
      .update(`${header}.${payload}`)
      .digest('base64url');

    try {
      const sigBuf = Buffer.from(signature);
      const expectedBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return null;
      }

      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as TokenPayload;
      const now = Math.floor(Date.now() / 1000);
      if (!decoded.exp || decoded.exp < now || !decoded.username) {
        return null;
      }

      return {
        username: decoded.username,
        name: decoded.name || decoded.username,
        role: decoded.role === 'lead' ? 'lead' : 'member',
      };
    } catch {
      return null;
    }
  }

  /**
   * Mendaftarkan atau memperbarui akun login anggota tim (persisten di MySQL + memory)
   */
  public async registerOrUpdateUser(
    username: string,
    name: string,
    role: UserRole = 'member',
    password?: string
  ): Promise<{ username: string; name: string; role: UserRole }> {
    const cleanUser = username.trim().replace(/^@/, '');
    const cleanName = (name || cleanUser).trim();
    const safeRole: UserRole = role === 'lead' ? 'lead' : 'member';
    const rawPass = password && password.trim().length > 0 ? password.trim() : process.env.AUTH_DEFAULT_PASSWORD || 'sipatir123';
    const passwordHash = this.hashPassword(rawPass);

    this.credentials.set(cleanUser.toLowerCase(), {
      username: cleanUser,
      name: cleanName,
      role: safeRole,
      passwordHash,
    });

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query(
          `INSERT INTO users (username, name, role, password_hash)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             name = VALUES(name),
             role = VALUES(role),
             password_hash = IF(? IS NOT NULL, VALUES(password_hash), password_hash)`,
          [cleanUser, cleanName, safeRole, passwordHash, password && password.trim() ? 1 : null]
        );
      } catch (err: any) {
        console.warn('[AuthService] registerOrUpdateUser DB error:', err.message);
      }
    }

    return { username: cleanUser, name: cleanName, role: safeRole };
  }

  /**
   * Mengubah role anggota (lead <-> member)
   */
  public async updateUserRole(username: string, role: UserRole): Promise<boolean> {
    const cleanUser = username.trim().replace(/^@/, '');
    const key = cleanUser.toLowerCase();
    const safeRole: UserRole = role === 'lead' ? 'lead' : 'member';

    const existingMem = this.credentials.get(key);
    if (existingMem) {
      existingMem.role = safeRole;
    }

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [res]: any = await this.db.getPool()!.query(
          'UPDATE users SET role = ? WHERE LOWER(username) = ?',
          [safeRole, key]
        );
        if (res.affectedRows === 0) {
          const member = await this.memberRepo.findByUsername(cleanUser);
          if (!member) return false;
          await this.registerOrUpdateUser(member.github_username, member.name, safeRole);
        }
        return true;
      } catch (err: any) {
        console.warn('[AuthService] updateUserRole DB error:', err.message);
      }
    }

    return Boolean(existingMem);
  }

  /**
   * Mengambil peta role berdasarkan username (lowercase)
   */
  public async getUserRoleMap(): Promise<Map<string, UserRole>> {
    const map = new Map<string, UserRole>();
    for (const [k, v] of this.credentials.entries()) {
      map.set(k, v.role);
    }
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows]: any = await this.db.getPool()!.query('SELECT username, role FROM users');
        for (const r of rows || []) {
          map.set(String(r.username).toLowerCase(), r.role === 'lead' ? 'lead' : 'member');
        }
      } catch {}
    }
    return map;
  }
}
