import { Request, Response } from 'express';
import { Server as SocketServer } from 'socket.io';
import { EnvironmentConfig } from '../config/EnvironmentConfig.js';
import { WebhookSecurityService } from '../services/WebhookSecurityService.js';
import { CommitParserService } from '../services/CommitParserService.js';
import { DiscordNotificationService } from '../services/DiscordNotificationService.js';
import { MemberRepository } from '../database/repositories/MemberRepository.js';
import { TaskRepository } from '../database/repositories/TaskRepository.js';
import { ActivityLogRepository } from '../database/repositories/ActivityLogRepository.js';
import { ProjectRepository } from '../database/repositories/ProjectRepository.js';

export class WebhookController {
  private config: EnvironmentConfig;
  private securityService: WebhookSecurityService;
  private parserService: CommitParserService;
  private discordService: DiscordNotificationService;
  private memberRepo: MemberRepository;
  private taskRepo: TaskRepository;
  private logRepo: ActivityLogRepository;
  private projectRepo: ProjectRepository;
  private io: SocketServer;

  constructor(io: SocketServer) {
    this.config = EnvironmentConfig.getInstance();
    this.securityService = new WebhookSecurityService();
    this.parserService = new CommitParserService();
    this.discordService = new DiscordNotificationService();
    this.memberRepo = new MemberRepository();
    this.taskRepo = new TaskRepository();
    this.logRepo = new ActivityLogRepository();
    this.projectRepo = new ProjectRepository();
    this.io = io;
  }

  public handleGitHubWebhook = async (req: Request, res: Response): Promise<void> => {
    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    const rawBody = JSON.stringify(req.body);

    const payload = req.body;
    // Identify project by payload repo or active project fallback BEFORE signature check so each project can use its own webhook secret
    const repoFullName = payload?.repository?.full_name;
    let targetProject = repoFullName ? await this.projectRepo.findByRepo(repoFullName) : null;
    if (!targetProject) {
      targetProject = await this.projectRepo.findActive();
    }

    // 1. Signature Security Verification (Timing Attack Protection, per-project secret aware)
    if (!this.securityService.verifyGitHubSignature(rawBody, signature, targetProject?.github_webhook_secret)) {
      console.warn('[WebhookController] Permintaan ditolak: Signature HMAC tidak valid!');
      res.status(401).json({ success: false, error: 'Unauthorized: Invalid signature' });
      return;
    }

    const projectId = targetProject?.id || 1;
    const commits = payload.commits || (payload.message ? [payload] : []);

    if (!Array.isArray(commits) || commits.length === 0) {
      res.status(200).json({ success: true, message: 'No actionable commits found.' });
      return;
    }

    const discordWebhookUrl = targetProject?.discord_webhook_url;

    for (const commit of commits) {
      const rawMsg = commit.message || '';
      const rawAuthor = commit.author?.username || payload.pusher?.name || commit.author?.name || 'unknown_dev';
      const commitUrl = commit.url || '';

      const commitMsg = this.parserService.sanitizeCommitMessage(rawMsg);
      const author = this.parserService.sanitizeAuthor(rawAuthor);
      const taskCode = this.parserService.extractTaskCode(commitMsg);

      if (taskCode) {
        console.log(`[WebhookController] 🎯 Terdeteksi task close: [${taskCode}] oleh @${author} (Project #${projectId})`);

        const task = await this.taskRepo.findByCode(taskCode, projectId);
        const taskTitle = task ? task.title : 'Integrasi Fitur Proyek';
        const oldStatus = task ? task.status : 'In Progress';
        const wasAlreadyDone = task?.status === 'Done';

        // Validasi Otoritas & Kepemilikan Tugas (Task Ownership Validation)
        if (task && task.assignee && task.assignee.toLowerCase().trim() !== author.toLowerCase().trim()) {
          console.warn(`[WebhookController] ⚠️ Validasi Akses Gagal: Commit @${author} mencoba menutup tugas #${taskCode} milik @${task.assignee}.`);
          await this.logRepo.record('SYSTEM_ALERT', author, commitMsg, taskCode, 'FAILED', projectId);
          await this.memberRepo.incrementStats(author, false, projectId);

          await this.discordService.sendCommitPush({
            developer: author,
            commitMsg: `${commitMsg} ⚠️ [Ditolak: Tugas #${taskCode} milik @${task.assignee}]`,
            commitUrl,
          }, discordWebhookUrl);

          this.io.emit('activity_update', {
            type: 'COMMIT_PUSHED',
            projectId,
            author,
            commitMsg: `${commitMsg} ⚠️ [Tugas #${taskCode} tidak ditutup: ditugaskan ke @${task.assignee}]`,
            commitUrl,
            time: new Date().toLocaleTimeString('id-ID'),
          });
          continue;
        }

        // Update Repositories
        await this.taskRepo.updateStatus(taskCode, 'Done', projectId);
        await this.memberRepo.incrementStats(author, !wasAlreadyDone, projectId);
        await this.logRepo.record('TASK_COMPLETED', author, commitMsg, taskCode, 'SUCCESS', projectId);

        // Discord Notification
        await this.discordService.sendTaskCompletion({
          developer: author,
          taskCode,
          taskTitle,
          commitMsg,
          commitUrl,
          oldStatus,
          newStatus: 'Done',
        }, discordWebhookUrl);

        // Real-time Event to Frontend Dashboard
        this.io.emit('activity_update', {
          type: 'TASK_COMPLETED',
          projectId,
          author,
          taskCode,
          taskTitle,
          commitMsg,
          commitUrl,
          time: new Date().toLocaleTimeString('id-ID'),
        });
      } else {
        // Regular commit
        await this.memberRepo.incrementStats(author, false, projectId);
        await this.logRepo.record('PUSH_EVENT', author, commitMsg, '', 'SUCCESS', projectId);

        // Notifikasi commit reguler ke Discord
        await this.discordService.sendCommitPush({
          developer: author,
          commitMsg,
          commitUrl,
        }, discordWebhookUrl);

        this.io.emit('activity_update', {
          type: 'COMMIT_PUSHED',
          projectId,
          author,
          commitMsg,
          commitUrl,
          time: new Date().toLocaleTimeString('id-ID'),
        });
      }
    }

    res.status(200).json({
      success: true,
      message: 'Webhook processed securely',
      processedCount: commits.length,
    });
  };

  public handleSimulate = async (req: Request, res: Response): Promise<void> => {
    const projectId = await this.projectRepo.resolveProjectId(req.body?.projectId ?? req.query?.projectId);
    const targetProject = (await this.projectRepo.findById(projectId)) || (await this.projectRepo.findActive());
    const currentRepo = targetProject?.github_repo || this.config.githubRepo;
    const defaultDev = currentRepo.split('/')[0] || 'denoyey';
    const { developer, message, commitMsg: reqCommitMsg, command } = req.body;
    const rawMsg = message || reqCommitMsg || command || 'Update fitur via terminal simulator';

    const commitMsg = this.parserService.sanitizeCommitMessage(rawMsg);
    const taskCode = req.body.taskCode || this.parserService.extractTaskCode(commitMsg);

    const discordWebhookUrl = targetProject?.discord_webhook_url;

    // Authoritative author dari sesi login terverifikasi (atau fallback untuk mode internal)
    let targetAuthor = req.authUser?.username
      ? this.parserService.sanitizeAuthor(req.authUser.username)
      : (developer ? this.parserService.sanitizeAuthor(developer) : '');

    if (!targetAuthor && taskCode) {
      const task = await this.taskRepo.findByCode(taskCode);
      if (task && task.assignee) {
        targetAuthor = this.parserService.sanitizeAuthor(task.assignee);
      }
    }

    if (!targetAuthor) {
      targetAuthor = this.parserService.sanitizeAuthor(defaultDev);
    }

    const author = targetAuthor;
    const commitSha = Math.random().toString(16).substring(2, 9);
    const commitUrl = `https://github.com/${currentRepo}/commit/${commitSha}`;

    const shouldNotifyDiscord = req.body.notifyDiscord !== false;

    if (taskCode) {
      const task = await this.taskRepo.findByCode(taskCode, projectId);

      if (!task) {
        res.status(404).json({
          success: false,
          error: `Kartu tugas [${taskCode}] tidak ditemukan di database.`,
        });
        return;
      }

      // Validasi Otoritas & Kepemilikan Tugas (Task Ownership Validation):
      // Hanya developer yang ditugaskan (assignee) yang berhak menyelesaikan tugasnya!
      if (task.assignee && task.assignee.toLowerCase().trim() !== author.toLowerCase().trim()) {
        console.warn(`[WebhookController] ⚠️ Akses Ditolak: Tugas #${taskCode} dimiliki oleh @${task.assignee}, tetapi dicoba diselesaikan oleh @${author}`);
        res.status(403).json({
          success: false,
          error: `Validasi Akses Gagal: Tugas #${taskCode} ("${task.title}") ditugaskan kepada @${task.assignee}. Developer @${author} tidak berhak menyelesaikan tugas milik anggota lain.`,
        });
        return;
      }

      const taskTitle = task.title || 'Integrasi Fitur';
      const wasAlreadyDone = task.status === 'Done';

      await this.taskRepo.updateStatus(taskCode, 'Done', projectId);
      await this.memberRepo.incrementStats(author, !wasAlreadyDone, projectId);
      await this.logRepo.record('TASK_COMPLETED', author, commitMsg, taskCode, 'SUCCESS', projectId);

      // Kirim notifikasi Discord jika penyelesaian tugas nyata (default true)
      if (shouldNotifyDiscord) {
        await this.discordService.sendTaskCompletion({
          taskCode,
          taskTitle,
          developer: author,
          commitMsg,
          commitUrl,
        }, discordWebhookUrl);
      }

      this.io.emit('activity_update', {
        type: 'TASK_COMPLETED',
        projectId,
        author,
        taskCode,
        taskTitle,
        commitMsg,
        commitUrl,
        time: new Date().toLocaleTimeString('id-ID'),
      });
    } else {
      await this.memberRepo.incrementStats(author, false, projectId);
      await this.logRepo.record('PUSH_EVENT', author, commitMsg, '', 'SUCCESS', projectId);

      // Kirim notifikasi Discord untuk commit reguler / spam test (default true)
      if (shouldNotifyDiscord) {
        await this.discordService.sendCommitPush({
          developer: author,
          commitMsg,
          commitUrl,
        }, discordWebhookUrl);
      }

      this.io.emit('activity_update', {
        type: 'COMMIT_PUSHED',
        projectId,
        author,
        commitMsg,
        commitUrl,
        time: new Date().toLocaleTimeString('id-ID'),
      });
    }

    res.status(200).json({
      success: true,
      author,
      taskCode,
      commitMsg,
      commitUrl,
      message: 'Commit web berhasil diproses dan disinkronkan ke Database serta Discord.',
    });
  };
}
