import axios from 'axios';
import { execSync } from 'child_process';
import { EnvironmentConfig } from '../config/EnvironmentConfig.js';
import { MemberRepository } from '../database/repositories/MemberRepository.js';
import { TaskRepository } from '../database/repositories/TaskRepository.js';
import { ActivityLogRepository } from '../database/repositories/ActivityLogRepository.js';

export interface IGitHubContributor {
  login: string;
  id: number;
  avatar_url: string;
  contributions: number;
}

export interface IGitHubIssue {
  id: number;
  number: number;
  title: string;
  state: string;
  user: {
    login: string;
  };
}

export const OFFICIAL_TEAM_COLLABORATORS = [
  { name: 'Deni', username: 'denoyey' },
  { name: 'Rafli', username: 'muhamadrafli16' },
  { name: 'Fatir', username: 'Patirparkerr' },
  { name: 'Fajri', username: 'AATTTRAWRRR' },
];

import { CommitParserService } from './CommitParserService.js';

export class GitHubIntegrationService {
  private config: EnvironmentConfig;
  private memberRepo: MemberRepository;
  private taskRepo: TaskRepository;
  private logRepo: ActivityLogRepository;
  private parserService: CommitParserService;

  constructor() {
    this.config = EnvironmentConfig.getInstance();
    this.memberRepo = new MemberRepository();
    this.taskRepo = new TaskRepository();
    this.logRepo = new ActivityLogRepository();
    this.parserService = new CommitParserService();
  }

  private normalizeRepo(raw?: string): string {
    const target = raw || this.config.githubRepo;
    return target
      .trim()
      .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/^\/+|\/+$/g, '');
  }

  /**
   * Mengambil kontributor asli dari repositori GitHub
   * Dilengkapi fallback cerdas ke riwayat git repositori lokal jika GitHub API rate-limited
   */
  public async fetchContributors(customRepo?: string): Promise<IGitHubContributor[]> {
    const repo = this.normalizeRepo(customRepo);
    try {
      const response = await axios.get(`https://api.github.com/repos/${repo}/contributors`, {
        headers: {
          'User-Agent': 'SI-PATIR-Integration-Engine',
          Accept: 'application/vnd.github.v3+json',
        },
        timeout: 5000,
      });
      if (Array.isArray(response.data) && response.data.length > 0) {
        return response.data as IGitHubContributor[];
      }
    } catch {
      // Fallback ke pembacaan commit nyata lokal jika API GitHub terkena rate-limit
    }

    if (repo.toLowerCase() !== this.config.githubRepo.toLowerCase()) {
      return [];
    }

    try {
      const gitOutput = execSync('git shortlog -sn --all', {
        encoding: 'utf8',
        timeout: 5000,
      });
      const map = new Map<string, number>();
      const lines = gitOutput.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parts = trimmed.split(/\s+/);
        if (parts.length >= 2) {
          const count = parseInt(parts[0], 10);
          const author = parts.slice(1).join(' ').trim().toLowerCase();
          if (!isNaN(count)) {
            map.set(author, (map.get(author) || 0) + count);
          }
        }
      }

      const contributors: IGitHubContributor[] = [];
      for (const [author, count] of map.entries()) {
        contributors.push({
          login: author,
          id: Math.floor(Math.random() * 100000),
          avatar_url: `https://github.com/${author}.png`,
          contributions: count,
        });
      }
      return contributors;
    } catch (err: any) {
      console.warn(`[GitHubIntegrationService] Gagal fetch kontributor dari ${repo}:`, err.message);
      return [];
    }
  }

  /**
   * Mengambil issue/PR asli dari repositori GitHub
   */
  public async fetchIssues(customRepo?: string): Promise<IGitHubIssue[]> {
    const repo = this.normalizeRepo(customRepo);
    try {
      const response = await axios.get(`https://api.github.com/repos/${repo}/issues?state=all`, {
        headers: {
          'User-Agent': 'SI-PATIR-Integration-Engine',
          Accept: 'application/vnd.github.v3+json',
        },
        timeout: 8000,
      });
      return response.data as IGitHubIssue[];
    } catch (err: any) {
      console.warn(`[GitHubIntegrationService] Gagal fetch issues dari ${repo}:`, err.message);
      return [];
    }
  }

  /**
   * Sinkronisasi data kontributor nyata dari GitHub ke dalam Database
   */
  public async syncRealContributors(
    projectId: number = 1,
    customRepo?: string
  ): Promise<{ success: boolean; count: number; members: any[] }> {
    const targetRepo = customRepo || this.config.githubRepo;

    // 1. Fetch kontributor asli dari GitHub API
    const contributors = await this.fetchContributors(targetRepo);
    const synced = [];

    // 2. Pastikan kolaborator resmi terdaftar dengan data commit asli GitHub (0 jika belum ada di GitHub)
    if (projectId === 1) {
      for (const official of OFFICIAL_TEAM_COLLABORATORS) {
        const matched = contributors.find(
          (c) => c.login.toLowerCase() === official.username.toLowerCase()
        );
        const commitCount = matched ? matched.contributions : 0;
        const member = await this.memberRepo.upsertContributor(
          official.username,
          commitCount,
          official.name,
          undefined,
          projectId
        );
        synced.push(member);
      }
    }

    // 3. Daftarkan kontributor GitHub dari repositori proyek
    for (const c of contributors) {
      const isOfficial =
        projectId === 1 &&
        OFFICIAL_TEAM_COLLABORATORS.some((o) => o.username.toLowerCase() === c.login.toLowerCase());
      if (!isOfficial) {
        const member = await this.memberRepo.upsertContributor(
          c.login,
          c.contributions,
          undefined,
          undefined,
          projectId
        );
        synced.push(member);
      }
    }

    // 4. Kalkulasi ulang jumlah tugas yang selesai (tasks_done) untuk proyek ini
    await this.memberRepo.recalculateTasksDone(projectId);

    // 5. Sinkronisasikan riwayat commit nyata dari GitHub ke tabel activity_logs
    await this.syncRecentCommitsToLogs(projectId, targetRepo);

    console.log(
      `[GitHubIntegrationService] Berhasil menyinkronkan ${synced.length} kolaborator asli GitHub untuk ${targetRepo} (Project #${projectId})`
    );
    return { success: true, count: synced.length, members: synced };
  }

  /**
   * Mengambil riwayat commit terbaru dari GitHub API / git log lokal
   */
  public async fetchRecentCommits(
    customRepo?: string
  ): Promise<Array<{ sha: string; author: string; message: string; date: string }>> {
    const repo = this.normalizeRepo(customRepo);
    try {
      const response = await axios.get(`https://api.github.com/repos/${repo}/commits?per_page=30`, {
        headers: {
          'User-Agent': 'SI-PATIR-Integration-Engine',
          Accept: 'application/vnd.github.v3+json',
        },
        timeout: 5000,
      });
      if (Array.isArray(response.data) && response.data.length > 0) {
        return response.data.map((c: any) => ({
          sha: c.sha ? c.sha.substring(0, 7) : 'commit',
          author: c.author?.login || c.commit?.author?.name || 'denoyey',
          message: c.commit?.message?.split('\n')[0] || 'Git commit update',
          date: c.commit?.author?.date || new Date().toISOString(),
        }));
      }
    } catch {
      // Fallback ke git log lokal jika API GitHub rate-limited
    }

    if (repo.toLowerCase() !== this.config.githubRepo.toLowerCase()) {
      return [];
    }

    try {
      const gitOutput = execSync('git log -n 30 --format="%h|%an|%s|%cI"', {
        encoding: 'utf8',
        timeout: 5000,
      });
      const commits = [];
      for (const line of gitOutput.split('\n')) {
        const parts = line.trim().split('|');
        if (parts.length >= 3) {
          commits.push({
            sha: parts[0],
            author: parts[1],
            message: parts[2],
            date: parts[3] || new Date().toISOString(),
          });
        }
      }
      return commits;
    } catch {
      return [];
    }
  }

  /**
   * Menyinkronkan commit terbaru ke tabel activity_logs jika belum ada
   */
  public async syncRecentCommitsToLogs(projectId: number = 1, customRepo?: string): Promise<number> {
    try {
      const commits = await this.fetchRecentCommits(customRepo);
      let insertedCount = 0;
      // Proses dari commit terlama ke terbaru agar urutan ID sejalan dengan waktu
      for (const c of [...commits].reverse()) {
        const cleanMsg = this.parserService.sanitizeCommitMessage(c.message);
        const cleanAuthor = this.parserService.sanitizeAuthor(c.author);
        const taskCode = this.parserService.extractTaskCode(cleanMsg) || '';
        const eventType = taskCode ? 'TASK_COMPLETED' : 'PUSH_EVENT';

        const ok = await this.logRepo.recordIfNew(
          eventType,
          cleanAuthor,
          cleanMsg,
          taskCode,
          'SUCCESS',
          c.date,
          projectId
        );
        if (ok) insertedCount++;
      }
      return insertedCount;
    } catch (err: any) {
      console.warn('[GitHubIntegrationService] Gagal sinkronisasi commits ke log:', err.message);
      return 0;
    }
  }
}
