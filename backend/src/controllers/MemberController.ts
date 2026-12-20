import { Request, Response } from 'express';
import { MemberRepository } from '../database/repositories/MemberRepository.js';
import { ProjectRepository } from '../database/repositories/ProjectRepository.js';
import { GitHubIntegrationService } from '../services/GitHubIntegrationService.js';
import { AuthService, type UserRole } from '../services/AuthService.js';

export class MemberController {
  private memberRepo: MemberRepository;
  private projectRepo: ProjectRepository;
  private githubService: GitHubIntegrationService;
  private authService: AuthService;

  constructor() {
    this.memberRepo = new MemberRepository();
    this.projectRepo = new ProjectRepository();
    this.githubService = new GitHubIntegrationService();
    this.authService = AuthService.getInstance();
  }

  public getLeaderboard = async (req: Request, res: Response): Promise<void> => {
    try {
      const projectId = await this.projectRepo.resolveProjectId(req.query.projectId);
      const [members, roleMap] = await Promise.all([
        this.memberRepo.findAll(projectId),
        this.authService.getUserRoleMap(),
      ]);
      const enriched = members.map((m) => ({
        ...m,
        role: roleMap.get(m.github_username.toLowerCase()) || 'member',
      }));
      res.status(200).json(enriched);
    } catch {
      res.status(500).json({ success: false, error: 'Failed to retrieve members' });
    }
  };

  public getMemberByUsername = async (req: Request, res: Response): Promise<void> => {
    try {
      const usernameParam = Array.isArray(req.params.username) ? req.params.username[0] : req.params.username;
      const projectId = await this.projectRepo.resolveProjectId(req.query.projectId);
      const member = await this.memberRepo.findByUsername(usernameParam, projectId);
      if (!member) {
        res.status(404).json({ success: false, error: `Anggota dengan username "${usernameParam}" tidak ditemukan.` });
        return;
      }
      res.status(200).json({ success: true, member });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  };

  public syncFromGitHub = async (req: Request, res: Response): Promise<void> => {
    try {
      const projectId = await this.projectRepo.resolveProjectId(req.body?.projectId ?? req.query?.projectId);
      const project = await this.projectRepo.findById(projectId);
      const result = await this.githubService.syncRealContributors(projectId, project?.github_repo);
      const updatedMembers = await this.memberRepo.findAll(projectId);
      res.status(200).json({
        success: true,
        message: `Berhasil menyinkronkan ${result.count} kontributor asli dari GitHub.`,
        members: updatedMembers,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  };

  public createMember = async (req: Request, res: Response): Promise<void> => {
    try {
      const { name, username, password, role, projectId: rawProjectId } = req.body;
      if (!name || !username) {
        res.status(400).json({ success: false, error: 'Nama dan username GitHub wajib diisi' });
        return;
      }
      const projectId = await this.projectRepo.resolveProjectId(rawProjectId ?? req.query?.projectId);
      const member = await this.memberRepo.createMember(name, username, projectId);
      if (!member) {
        res.status(500).json({ success: false, error: 'Gagal menyimpan anggota baru.' });
        return;
      }
      const safeRole: UserRole = role === 'lead' ? 'lead' : 'member';
      const userAccount = await this.authService.registerOrUpdateUser(
        member.github_username,
        member.name,
        safeRole,
        typeof password === 'string' ? password : undefined
      );
      res.status(201).json({ success: true, member: { ...member, role: userAccount.role } });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  };

  public updateMember = async (req: Request, res: Response): Promise<void> => {
    try {
      const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const memberId = parseInt(idParam, 10);
      if (isNaN(memberId)) {
        res.status(400).json({ success: false, error: 'ID anggota tidak valid.' });
        return;
      }

      const existing = await this.memberRepo.findById(memberId);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Anggota tidak ditemukan.' });
        return;
      }

      const { name, username, role, password } = req.body;
      const updated = await this.memberRepo.updateMember(memberId, {
        name: typeof name === 'string' && name.trim() ? name.trim() : existing.name,
        github_username:
          typeof username === 'string' && username.trim()
            ? username.trim().replace(/^@/, '')
            : existing.github_username,
      });

      if (!updated) {
        res.status(500).json({ success: false, error: 'Gagal memperbarui data anggota.' });
        return;
      }

      const safeRole: UserRole = role === 'lead' ? 'lead' : 'member';
      const account = await this.authService.registerOrUpdateUser(
        updated.github_username,
        updated.name,
        safeRole,
        typeof password === 'string' && password.trim() ? password.trim() : undefined
      );

      res.status(200).json({
        success: true,
        message: `Data @${updated.github_username} berhasil diperbarui.`,
        member: { ...updated, role: account.role },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  };

  public deleteMember = async (req: Request, res: Response): Promise<void> => {
    try {
      const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const memberId = parseInt(idParam, 10);
      if (isNaN(memberId)) {
        res.status(400).json({ success: false, error: 'ID anggota tidak valid.' });
        return;
      }

      const existing = await this.memberRepo.findById(memberId);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Anggota tidak ditemukan.' });
        return;
      }

      if (
        req.authUser?.username &&
        existing.github_username.toLowerCase() === req.authUser.username.toLowerCase()
      ) {
        res.status(400).json({
          success: false,
          error: 'Anda tidak dapat menghapus akun yang sedang aktif digunakan.',
        });
        return;
      }

      const deleted = await this.memberRepo.deleteMember(memberId);
      if (!deleted) {
        res.status(500).json({ success: false, error: 'Gagal menghapus anggota.' });
        return;
      }

      res.status(200).json({
        success: true,
        message: `Anggota @${existing.github_username} berhasil dihapus.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  };

  public updateMemberRole = async (req: Request, res: Response): Promise<void> => {
    try {
      const usernameParam = Array.isArray(req.params.username) ? req.params.username[0] : req.params.username;
      const rawRole = req.body?.role;
      if (rawRole !== 'lead' && rawRole !== 'member') {
        res.status(400).json({ success: false, error: 'Role harus bernilai "lead" atau "member".' });
        return;
      }

      const ok = await this.authService.updateUserRole(usernameParam, rawRole);
      if (!ok) {
        res.status(404).json({ success: false, error: `Anggota "${usernameParam}" tidak ditemukan.` });
        return;
      }

      res.status(200).json({
        success: true,
        message: `Role @${usernameParam} berhasil diubah menjadi ${rawRole === 'lead' ? 'Tech Lead' : 'Member'}.`,
        username: usernameParam,
        role: rawRole,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  };

  public clearDummy = async (req: Request, res: Response): Promise<void> => {
    try {
      const actorHeader = req.headers['x-actor-user'];
      const actor = req.authUser?.username || (Array.isArray(actorHeader) ? actorHeader[0] : (actorHeader || req.body?.actor));
      if (actor && String(actor).toLowerCase().trim() !== 'denoyey') {
        res.status(403).json({
          success: false,
          error: `Akses ditolak: Anda aktif sebagai @${actor}. Hanya Tech Lead (@denoyey) yang berhak membersihkan data dummy.`,
        });
        return;
      }

      const projectId = await this.projectRepo.resolveProjectId(req.body?.projectId ?? req.query?.projectId);
      await this.memberRepo.clearDummyMembers();
      const members = await this.memberRepo.findAll(projectId);
      res.status(200).json({ success: true, members });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  };
}
