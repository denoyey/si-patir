import { DatabaseService } from '../DatabaseService.js';
import { IActivityLog } from '../../types/interfaces.js';

export class ActivityLogRepository {
  private db: DatabaseService;

  constructor() {
    this.db = DatabaseService.getInstance();
  }

  public async findAll(limit: number = 50, projectId: number = 1): Promise<IActivityLog[]> {
    const safeLimit = Math.min(Math.max(1, limit), 100);

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows] = await this.db.getPool()!.query(
          'SELECT id, project_id, event_type, author, commit_message, task_code, status, created_at FROM activity_logs WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
          [projectId, safeLimit]
        );
        return rows as IActivityLog[];
      } catch (err: any) {
        console.error('[ActivityLogRepository] DB Query Error:', err.message);
      }
    }
    return this.db
      .getMemoryLogs()
      .filter((l) => (l.project_id || 1) === projectId)
      .slice(0, safeLimit);
  }

  public async record(
    eventType: 'PUSH_EVENT' | 'TASK_COMPLETED' | 'TASK_UPDATED' | 'SYSTEM_ALERT',
    author: string,
    commitMsg: string,
    taskCode: string = '',
    status: 'SUCCESS' | 'FAILED' | 'WARNING' = 'SUCCESS',
    projectId: number = 1
  ): Promise<void> {
    const timeStr = new Date().toISOString();

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query(
          'INSERT INTO activity_logs (project_id, event_type, author, commit_message, task_code, status) VALUES (?, ?, ?, ?, ?, ?)',
          [projectId, eventType, author, commitMsg, taskCode, status]
        );
        return;
      } catch (err: any) {
        console.error('[ActivityLogRepository] record error:', err.message);
      }
    }

    const memoryLogs = this.db.getMemoryLogs();
    memoryLogs.unshift({
      id: memoryLogs.length + 1,
      project_id: projectId,
      event_type: eventType,
      author,
      commit_message: commitMsg,
      task_code: taskCode,
      status,
      created_at: timeStr,
    });
  }

  public async recordIfNew(
    eventType: 'PUSH_EVENT' | 'TASK_COMPLETED' | 'TASK_UPDATED' | 'SYSTEM_ALERT',
    author: string,
    commitMsg: string,
    taskCode: string = '',
    status: 'SUCCESS' | 'FAILED' | 'WARNING' = 'SUCCESS',
    createdAt?: string,
    projectId: number = 1
  ): Promise<boolean> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [existing]: any = createdAt
          ? await this.db.getPool()!.query(
              'SELECT id FROM activity_logs WHERE project_id = ? AND commit_message = ? AND created_at = ? LIMIT 1',
              [projectId, commitMsg, new Date(createdAt)]
            )
          : await this.db.getPool()!.query(
              'SELECT id FROM activity_logs WHERE project_id = ? AND commit_message = ? LIMIT 1',
              [projectId, commitMsg]
            );
        if (existing && existing.length > 0) {
          return false;
        }

        if (createdAt) {
          await this.db.getPool()!.query(
            'INSERT INTO activity_logs (project_id, event_type, author, commit_message, task_code, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [projectId, eventType, author, commitMsg, taskCode, status, new Date(createdAt)]
          );
        } else {
          await this.db.getPool()!.query(
            'INSERT INTO activity_logs (project_id, event_type, author, commit_message, task_code, status) VALUES (?, ?, ?, ?, ?, ?)',
            [projectId, eventType, author, commitMsg, taskCode, status]
          );
        }
        return true;
      } catch (err: any) {
        console.error('[ActivityLogRepository] recordIfNew error:', err.message);
      }
    }
    return false;
  }

  public async clearByProject(projectId: number): Promise<void> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query('DELETE FROM activity_logs WHERE project_id = ?', [projectId]);
      } catch (err: any) {
        console.error('[ActivityLogRepository] clearByProject error:', err.message);
      }
    }
  }
}

