import mysql, { Pool, PoolConnection } from 'mysql2/promise';
import { EnvironmentConfig } from '../config/EnvironmentConfig.js';
import { IMember, ITask, IActivityLog, IProject } from '../types/interfaces.js';

export class DatabaseService {
  private static instance: DatabaseService;
  private pool: Pool | null = null;
  private connected: boolean = false;
  private config: EnvironmentConfig;

  // In-memory persistent fallback if MySQL is offline or not yet configured
  private memoryProjects: IProject[] = [];

  private memoryMembers: IMember[] = [
    { id: 1, project_id: 1, name: 'Deni', github_username: 'denoyey', total_commits: 0, tasks_done: 0 },
    { id: 2, project_id: 1, name: 'Fatir', github_username: 'Patirparkerr', total_commits: 0, tasks_done: 0 },
    { id: 3, project_id: 1, name: 'Rafli', github_username: 'muhamadrafli16', total_commits: 0, tasks_done: 0 },
    { id: 4, project_id: 1, name: 'Fajri', github_username: 'AATTTRAWRRR', total_commits: 0, tasks_done: 0 },
  ];

  private memoryTasks: ITask[] = [
    { id: 1, project_id: 1, task_code: 'TASK-01', title: 'Buat Database & Skema User', status: 'To Do', assignee: 'denoyey' },
    { id: 2, project_id: 1, task_code: 'TASK-02', title: 'Integrasi Basis Data & Task State Engine', status: 'To Do', assignee: 'Patirparkerr' },
    { id: 3, project_id: 1, task_code: 'TASK-03', title: 'Desain Layout Dashboard & UI Realtime', status: 'To Do', assignee: 'muhamadrafli16' },
    { id: 4, project_id: 1, task_code: 'TASK-04', title: 'Setup Webhook Handler & Logger HMAC', status: 'To Do', assignee: 'denoyey' },
    { id: 5, project_id: 1, task_code: 'TASK-05', title: 'Testing Otomasi QA & Security Rate Limiter', status: 'To Do', assignee: 'AATTTRAWRRR' },
  ];

  private memoryLogs: IActivityLog[] = [];

  private constructor() {
    this.config = EnvironmentConfig.getInstance();
    this.memoryProjects = [
      {
        id: 1,
        name: 'SI-PATIR (DevOps Lite)',
        slug: 'si-patir',
        github_repo: this.config.githubRepo || 'denoyey/si-patir',
        github_webhook_secret: this.config.githubWebhookSecret || 'sipatir_secret_123',
        discord_webhook_url: this.config.discordWebhookUrl || '',
        is_active: true,
        created_at: new Date().toISOString(),
      },
    ];
  }

  public static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  public async initialize(): Promise<void> {
    try {
      // 1. Initial connection to guarantee database existence
      const rootConn = await mysql.createConnection({
        host: this.config.dbHost,
        user: this.config.dbUser,
        password: this.config.dbPassword,
        port: this.config.dbPort,
      });

      await rootConn.query(`CREATE DATABASE IF NOT EXISTS \`${this.config.dbName}\`;`);
      await rootConn.end();

      // 2. Instantiate production connection pool with strict security limits
      this.pool = mysql.createPool({
        host: this.config.dbHost,
        user: this.config.dbUser,
        password: this.config.dbPassword,
        database: this.config.dbName,
        port: this.config.dbPort,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        enableKeepAlive: true,
        keepAliveInitialDelay: 10000,
      });

      await this.runMigrations();
      this.connected = true;
      console.log(`[DatabaseService] MySQL Pool connected successfully to "${this.config.dbName}".`);
    } catch (error: any) {
      this.connected = false;
      console.warn(`[DatabaseService] Notice: MySQL unavailable (${error.message}).`);
      console.log(`[DatabaseService] Active Memory Fallback engaged. System will seamlessly operate.`);
    }
  }

  private async runMigrations(): Promise<void> {
    if (!this.pool) return;

    // Prepared DDL with constraints and indexes (Multi-Project Scoped)
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS members (
        id INT AUTO_INCREMENT PRIMARY KEY,
        project_id INT NOT NULL DEFAULT 1,
        name VARCHAR(100) NOT NULL,
        github_username VARCHAR(100) NOT NULL,
        total_commits INT DEFAULT 0,
        tasks_done INT DEFAULT 0,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_project_member (project_id, github_username),
        INDEX idx_members_project (project_id),
        INDEX idx_commits (total_commits DESC),
        INDEX idx_username (github_username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id INT AUTO_INCREMENT PRIMARY KEY,
        project_id INT NOT NULL DEFAULT 1,
        task_code VARCHAR(50) NOT NULL,
        title VARCHAR(255) NOT NULL,
        status ENUM('To Do', 'In Progress', 'Done') DEFAULT 'To Do',
        assignee VARCHAR(100),
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_project_task (project_id, task_code),
        INDEX idx_tasks_project (project_id),
        INDEX idx_task_code (task_code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        project_id INT NOT NULL DEFAULT 1,
        event_type VARCHAR(50) NOT NULL,
        author VARCHAR(100) NOT NULL,
        commit_message TEXT NOT NULL,
        task_code VARCHAR(50),
        status VARCHAR(50) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_logs_project (project_id, id DESC),
        INDEX idx_created (created_at DESC),
        INDEX idx_task_created (task_code, created_at DESC),
        INDEX idx_author_created (author, created_at DESC),
        INDEX idx_event_status (event_type, status),
        INDEX idx_commit_msg (commit_message(100))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Migrate existing single-project tables to multi-project schema safely
    await this.ensureMultiProjectColumns();

    // Tuning Indeks Query untuk performa pencatatan ribuan log aktivitas (Task 3.8)
    try {
      const [existingIndexes]: any = await this.pool.query('SHOW INDEX FROM activity_logs');
      const indexNames = existingIndexes.map((i: any) => i.Key_name);

      if (!indexNames.includes('idx_task_created')) {
        await this.pool.query('CREATE INDEX idx_task_created ON activity_logs (task_code, created_at DESC)');
      }
      if (!indexNames.includes('idx_author_created')) {
        await this.pool.query('CREATE INDEX idx_author_created ON activity_logs (author, created_at DESC)');
      }
      if (!indexNames.includes('idx_event_status')) {
        await this.pool.query('CREATE INDEX idx_event_status ON activity_logs (event_type, status)');
      }
      if (!indexNames.includes('idx_commit_msg')) {
        await this.pool.query('CREATE INDEX idx_commit_msg ON activity_logs (commit_message(100))');
      }
    } catch (idxErr: any) {
      console.warn('[DatabaseService] Notice on activity_logs index tuning:', idxErr.message);
    }

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS projects (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        slug VARCHAR(100) NOT NULL UNIQUE,
        github_repo VARCHAR(150) NOT NULL,
        github_webhook_secret VARCHAR(150),
        discord_webhook_url TEXT,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_slug (slug),
        INDEX idx_repo (github_repo)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL UNIQUE,
        name VARCHAR(100) NOT NULL,
        role ENUM('lead', 'member') NOT NULL DEFAULT 'member',
        password_hash VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_users_username (username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Seed defaults if empty
    const [projectCount]: any = await this.pool.query('SELECT COUNT(*) as count FROM projects');
    if (projectCount[0].count === 0) {
      await this.pool.query(
        `INSERT INTO projects (id, name, slug, github_repo, github_webhook_secret, discord_webhook_url, is_active)
         VALUES (1, ?, 'si-patir', ?, ?, ?, TRUE)
         ON DUPLICATE KEY UPDATE github_repo = VALUES(github_repo)`,
        [
          'SI-PATIR (DevOps Lite)',
          this.config.githubRepo || 'denoyey/si-patir',
          this.config.githubWebhookSecret || 'sipatir_secret_123',
          this.config.discordWebhookUrl || '',
        ]
      );
    }

    // Seed defaults if empty
    const [memberCount]: any = await this.pool.query('SELECT COUNT(*) as count FROM members');
    if (memberCount[0].count === 0) {
      for (const m of this.memoryMembers) {
        await this.pool.query(
          'INSERT INTO members (project_id, name, github_username, total_commits, tasks_done) VALUES (?, ?, ?, ?, ?)',
          [m.project_id || 1, m.name, m.github_username, m.total_commits, m.tasks_done]
        );
      }
    }

    const [taskCount]: any = await this.pool.query('SELECT COUNT(*) as count FROM tasks');
    if (taskCount[0].count === 0) {
      for (const t of this.memoryTasks) {
        await this.pool.query(
          'INSERT INTO tasks (project_id, task_code, title, status, assignee) VALUES (?, ?, ?, ?, ?)',
          [t.project_id || 1, t.task_code, t.title, t.status, t.assignee]
        );
      }
    }
  }

  private async ensureMultiProjectColumns(): Promise<void> {
    if (!this.pool) return;
    const migrations: Array<{ table: string; checkCol: string; alterSql: string[] }> = [
      {
        table: 'members',
        checkCol: 'project_id',
        alterSql: [
          'ALTER TABLE members ADD COLUMN project_id INT NOT NULL DEFAULT 1 AFTER id',
          'ALTER TABLE members DROP INDEX github_username',
          'ALTER TABLE members ADD UNIQUE KEY uniq_project_member (project_id, github_username)',
          'ALTER TABLE members ADD INDEX idx_members_project (project_id)',
        ],
      },
      {
        table: 'tasks',
        checkCol: 'project_id',
        alterSql: [
          'ALTER TABLE tasks ADD COLUMN project_id INT NOT NULL DEFAULT 1 AFTER id',
          'ALTER TABLE tasks DROP INDEX task_code',
          'ALTER TABLE tasks ADD UNIQUE KEY uniq_project_task (project_id, task_code)',
          'ALTER TABLE tasks ADD INDEX idx_tasks_project (project_id)',
        ],
      },
      {
        table: 'activity_logs',
        checkCol: 'project_id',
        alterSql: [
          'ALTER TABLE activity_logs ADD COLUMN project_id INT NOT NULL DEFAULT 1 AFTER id',
          'ALTER TABLE activity_logs ADD INDEX idx_logs_project (project_id, id DESC)',
        ],
      },
    ];

    for (const m of migrations) {
      try {
        const [cols]: any = await this.pool.query(`SHOW COLUMNS FROM \`${m.table}\` LIKE ?`, [m.checkCol]);
        if (!cols || cols.length === 0) {
          for (const sql of m.alterSql) {
            try {
              await this.pool.query(sql);
            } catch (sqlErr: any) {
              console.warn(`[DatabaseService] Migration notice (${m.table}): ${sqlErr.message}`);
            }
          }
        }
      } catch (err: any) {
        console.warn(`[DatabaseService] Column check notice (${m.table}): ${err.message}`);
      }
    }
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getPool(): Pool | null {
    return this.pool;
  }

  // Memory fallbacks accessors
  public getMemoryMembers(): IMember[] {
    return this.memoryMembers;
  }

  public setMemoryMembers(members: IMember[]): void {
    this.memoryMembers = members;
  }

  public getMemoryTasks(): ITask[] {
    return this.memoryTasks;
  }

  public getMemoryLogs(): IActivityLog[] {
    return this.memoryLogs;
  }

  public getMemoryProjects(): IProject[] {
    return this.memoryProjects;
  }

  public setMemoryProjects(projects: IProject[]): void {
    this.memoryProjects = projects;
  }
}

