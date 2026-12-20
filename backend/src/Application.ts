import express, { Express } from 'express';
import http, { Server as HttpServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import { EnvironmentConfig } from './config/EnvironmentConfig.js';
import { DatabaseService } from './database/DatabaseService.js';
import { SecurityMiddleware } from './middlewares/SecurityMiddleware.js';
import { WebhookController } from './controllers/WebhookController.js';
import { TaskController } from './controllers/TaskController.js';
import { MemberController } from './controllers/MemberController.js';
import { SystemController } from './controllers/SystemController.js';
import { ProjectController } from './controllers/ProjectController.js';
import { AuthController } from './controllers/AuthController.js';
import { GitHubIntegrationService } from './services/GitHubIntegrationService.js';
import { ProjectRepository } from './database/repositories/ProjectRepository.js';

export class Application {
  private app: Express;
  private server: HttpServer;
  private io: SocketServer;
  private autoSyncTimer?: NodeJS.Timeout;
  private config: EnvironmentConfig;
  private db: DatabaseService;

  constructor() {
    this.config = EnvironmentConfig.getInstance();
    this.db = DatabaseService.getInstance();
    this.app = express();
    this.server = http.createServer(this.app);

    // Socket.io with strict CORS
    this.io = new SocketServer(this.server, {
      cors: {
        origin: (origin, callback) => {
          if (!origin || this.config.corsOrigins.includes(origin) || origin.includes('localhost')) {
            return callback(null, true);
          }
          return callback(new Error('Socket.io: Origin not allowed'));
        },
        methods: ['GET', 'POST'],
      },
    });

    this.configureMiddlewares();
    this.configureRoutes();
    this.configureErrorHandling();
  }

  private configureMiddlewares(): void {
    // 1. Security Headers
    this.app.use(SecurityMiddleware.configureHelmet());

    // 2. Strict CORS
    this.app.use(SecurityMiddleware.configureCors());

    // 3. Body Parser with 100kb limit (Anti-DoS memory exhaustion)
    this.app.use(express.json({ limit: '100kb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '100kb' }));

    // 4. General Rate Limiter
    this.app.use(SecurityMiddleware.generalRateLimiter());
  }

  private configureRoutes(): void {
    const webhookController = new WebhookController(this.io);
    const taskController = new TaskController(this.io);
    const memberController = new MemberController();
    const systemController = new SystemController();
    const projectController = new ProjectController(this.io);
    const authController = new AuthController();

    // ==========================================
    // 1. Root Discovery & Interactive API Docs (Unified URL: /docs)
    // ==========================================
    const redirectToUnifiedDocs = (req: express.Request, res: express.Response): void => {
      const host = req.get('host') || '';
      if (host.includes(':5000')) {
        res.redirect('http://localhost:3000/docs');
      } else {
        res.redirect('/docs');
      }
    };

    this.app.get('/', (req, res) => {
      // Jika request menerima HTML (misal dari browser), arahkan langsung ke /docs
      if (req.accepts('html')) {
        redirectToUnifiedDocs(req, res);
        return;
      }
      systemController.getRootCatalog(req, res);
    });
    this.app.get('/api', systemController.getRootCatalog);
    this.app.get('/api/v1', systemController.getRootCatalog);

    // Dokumentasi Tunggal: Semua alias (/api/docs, /api/v1/docs) diarahkan ke /docs
    this.app.get('/api/docs', redirectToUnifiedDocs);
    this.app.get('/api/v1/docs', redirectToUnifiedDocs);
    this.app.get('/docs', (req, res) => {
      const host = req.get('host') || '';
      if (host.includes(':5000')) {
        res.redirect('http://localhost:3000/docs');
        return;
      }
      systemController.getSwaggerHtml(req, res);
    });

    // Endpoint spesifikasi OpenAPI JSON murni (mesin/alat testing)
    this.app.get('/api/docs/json', systemController.getApiDocs);
    this.app.get('/api/v1/system/docs', systemController.getApiDocs);

    // ==========================================
    // 1.5 Auth Routes (Scrypt + HS256 Signed Token)
    // ==========================================
    this.app.post('/api/v1/auth/login', SecurityMiddleware.authRateLimiter(), authController.login);
    this.app.post('/api/auth/login', SecurityMiddleware.authRateLimiter(), authController.login);
    this.app.get('/api/v1/auth/me', SecurityMiddleware.requireAuth, authController.me);
    this.app.get('/api/auth/me', SecurityMiddleware.requireAuth, authController.me);
    this.app.post('/api/v1/auth/logout', authController.logout);
    this.app.post('/api/auth/logout', authController.logout);

    // ==========================================
    // 2. Webhook Routes (GitHub Push & Simulation)
    // ==========================================
    this.app.post(
      '/api/v1/webhooks/github',
      SecurityMiddleware.webhookRateLimiter(),
      webhookController.handleGitHubWebhook
    );
    this.app.post(
      '/api/webhooks/github',
      SecurityMiddleware.webhookRateLimiter(),
      webhookController.handleGitHubWebhook
    );
    this.app.post('/api/v1/webhooks/simulate', SecurityMiddleware.requireAuth, webhookController.handleSimulate);
    this.app.post('/api/simulate-commit', SecurityMiddleware.requireAuth, webhookController.handleSimulate);

    // ==========================================
    // 3. Tasks API (CRUD, Status Update, Sync)
    // ==========================================
    // List & Detail
    this.app.get('/api/v1/tasks', taskController.getAllTasks);
    this.app.get('/api/tasks', taskController.getAllTasks);
    this.app.get('/api/v1/tasks/:id', taskController.getTaskById);
    this.app.get('/api/tasks/:id', taskController.getTaskById);

    // Create (Tech Lead Only) & Update/Delete (Owner or Tech Lead)
    this.app.post('/api/v1/tasks', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.createTask);
    this.app.post('/api/tasks', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.createTask);
    this.app.put('/api/v1/tasks/:id', SecurityMiddleware.requireAuth, taskController.updateTask);
    this.app.put('/api/tasks/:id', SecurityMiddleware.requireAuth, taskController.updateTask);
    this.app.patch('/api/v1/tasks/:id', SecurityMiddleware.requireAuth, taskController.updateTask);
    this.app.patch('/api/tasks/:id', SecurityMiddleware.requireAuth, taskController.updateTask);
    this.app.patch('/api/v1/tasks/:id/status', SecurityMiddleware.requireAuth, taskController.updateTaskStatus);
    this.app.patch('/api/tasks/:id/status', SecurityMiddleware.requireAuth, taskController.updateTaskStatus);

    // Delete
    this.app.delete('/api/v1/tasks/:id', SecurityMiddleware.requireAuth, taskController.deleteTask);
    this.app.delete('/api/tasks/:id', SecurityMiddleware.requireAuth, taskController.deleteTask);

    // Sync GitHub & Admin Actions (Tech Lead Only)
    this.app.post('/api/v1/tasks/sync-github', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.syncFromGitHubIssues);
    this.app.post('/api/tasks/sync-github', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.syncFromGitHubIssues);
    this.app.post('/api/v1/tasks/clear-dummy', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.clearDummy);
    this.app.post('/api/tasks/clear-dummy', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.clearDummy);
    this.app.post('/api/v1/tasks/reset-demo', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.resetDemoTasks);
    this.app.post('/api/tasks/reset-demo', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, taskController.resetDemoTasks);

    // ==========================================
    // 4. Members API (Leaderboard & Profile)
    // ==========================================
    this.app.get('/api/v1/members', memberController.getLeaderboard);
    this.app.get('/api/members', memberController.getLeaderboard);
    this.app.get('/api/v1/members/:username', memberController.getMemberByUsername);
    this.app.get('/api/members/:username', memberController.getMemberByUsername);

    this.app.post('/api/v1/members', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.createMember);
    this.app.post('/api/members', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.createMember);
    this.app.patch('/api/v1/members/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.updateMember);
    this.app.patch('/api/members/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.updateMember);
    this.app.delete('/api/v1/members/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.deleteMember);
    this.app.delete('/api/members/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.deleteMember);
    this.app.patch('/api/v1/members/:username/role', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.updateMemberRole);
    this.app.patch('/api/members/:username/role', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.updateMemberRole);
    this.app.post('/api/v1/members/sync-github', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.syncFromGitHub);
    this.app.post('/api/members/sync-github', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.syncFromGitHub);
    this.app.post('/api/v1/members/clear-dummy', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.clearDummy);
    this.app.post('/api/members/clear-dummy', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, memberController.clearDummy);

    // ==========================================
    // 5. Projects API (Dynamic Multi-Repo Configuration)
    // ==========================================
    this.app.get('/api/v1/projects', projectController.getAllProjects);
    this.app.get('/api/projects', projectController.getAllProjects);
    this.app.get('/api/v1/projects/active', projectController.getActiveProject);
    this.app.get('/api/projects/active', projectController.getActiveProject);
    this.app.get('/api/v1/projects/:id', projectController.getProjectById);
    this.app.get('/api/projects/:id', projectController.getProjectById);

    this.app.post('/api/v1/projects', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.createProject);
    this.app.post('/api/projects', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.createProject);
    this.app.put('/api/v1/projects/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.updateProject);
    this.app.put('/api/projects/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.updateProject);
    this.app.patch('/api/v1/projects/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.updateProject);
    this.app.patch('/api/projects/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.updateProject);

    this.app.post('/api/v1/projects/:id/activate', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.setActiveProject);
    this.app.post('/api/projects/:id/activate', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.setActiveProject);
    this.app.delete('/api/v1/projects/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.deleteProject);
    this.app.delete('/api/projects/:id', SecurityMiddleware.requireAuth, SecurityMiddleware.requireTechLead, projectController.deleteProject);

    // ==========================================
    // 6. System API (Health, Logs, Specs)
    // ==========================================
    this.app.get('/api/v1/system/status', systemController.getStatus);
    this.app.get('/api/status', systemController.getStatus);
    this.app.get('/api/v1/system/security/status', systemController.getSecurityReport);
    this.app.post('/api/v1/system/security/verify-hmac', systemController.verifyHmacSimulation);
    this.app.get('/api/v1/system/logs', systemController.getLogs);
    this.app.get('/api/logs', systemController.getLogs);

    // Socket.io connection logging
    this.io.on('connection', (socket) => {
      console.log(`[WebSocket] Client connected: ${socket.id}`);
      socket.on('disconnect', () => {
        console.log(`[WebSocket] Client disconnected: ${socket.id}`);
      });
    });
  }

  private configureErrorHandling(): void {
    this.app.use(SecurityMiddleware.globalErrorHandler);
  }

  public async start(): Promise<void> {
    await this.db.initialize();

    // Auto-sync real contributors from GitHub
    const githubService = new GitHubIntegrationService();
    const projectRepo = new ProjectRepository();
    githubService.syncRealContributors().catch((e) => {
      console.warn('[Application] GitHub contributors sync notice:', e.message);
    });

    // Background polling setiap 20 detik agar commit baru di GitHub otomatis masuk ke localhost
    this.autoSyncTimer = setInterval(async () => {
      try {
        const activeProject = await projectRepo.findActive();
        if (!activeProject) return;
        const inserted = await githubService.syncRecentCommitsToLogs(
          activeProject.id,
          activeProject.github_repo
        );
        if (inserted > 0) {
          this.io.emit('activity_update', {
            type: 'PUSH_EVENT',
            projectId: activeProject.id,
          });
        }
      } catch {}
    }, 20_000);

    this.server.listen(this.config.port, () => {
      console.log(`=======================================================`);
      console.log(`🚀 SI-PATIR Enterprise Backend running on port ${this.config.port}`);
      console.log(`🛡️  Security Shield: Helmet, RateLimit, HMAC SHA-256 active`);
      console.log(`📡 GitHub Webhook Endpoint: http://localhost:${this.config.port}/api/webhooks/github`);
      console.log(`=======================================================`);
    });
  }

  public getApp(): Express {
    return this.app;
  }

  public getServer(): HttpServer {
    return this.server;
  }

  public async stop(): Promise<void> {
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = undefined;
    }
    return new Promise((resolve) => {
      this.server.close(() => {
        console.log('[Application] Server gracefully stopped.');
        resolve();
      });
    });
  }
}

