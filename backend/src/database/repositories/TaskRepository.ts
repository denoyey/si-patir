import { DatabaseService } from '../DatabaseService.js';
import { ITask } from '../../types/interfaces.js';

export class TaskRepository {
  private db: DatabaseService;

  constructor() {
    this.db = DatabaseService.getInstance();
  }

  public async findAll(projectId: number = 1): Promise<ITask[]> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows] = await this.db.getPool()!.query(
          'SELECT id, project_id, task_code, title, status, assignee, updated_at FROM tasks WHERE project_id = ? ORDER BY id ASC',
          [projectId]
        );
        return rows as ITask[];
      } catch (err: any) {
        console.error('[TaskRepository] DB Query Error:', err.message);
      }
    }
    return this.db.getMemoryTasks().filter((t) => (t.project_id || 1) === projectId);
  }

  public async findByCode(code: string, projectId: number = 1): Promise<ITask | null> {
    const cleanCode = code.trim().toUpperCase();

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows]: any = await this.db.getPool()!.query(
          'SELECT * FROM tasks WHERE UPPER(task_code) = ? AND project_id = ? LIMIT 1',
          [cleanCode, projectId]
        );
        return rows.length > 0 ? (rows[0] as ITask) : null;
      } catch (err: any) {
        console.error('[TaskRepository] findByCode error:', err.message);
      }
    }
    return (
      this.db
        .getMemoryTasks()
        .find((t) => t.task_code.toUpperCase() === cleanCode && (t.project_id || 1) === projectId) || null
    );
  }

  public async findById(id: number): Promise<ITask | null> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows]: any = await this.db.getPool()!.query(
          'SELECT * FROM tasks WHERE id = ? LIMIT 1',
          [id]
        );
        return rows.length > 0 ? (rows[0] as ITask) : null;
      } catch (err: any) {
        console.error('[TaskRepository] findById error:', err.message);
      }
    }
    return this.db.getMemoryTasks().find((t) => t.id === id) || null;
  }

  public async updateStatus(
    code: string,
    newStatus: 'To Do' | 'In Progress' | 'Done',
    projectId: number = 1
  ): Promise<boolean> {
    const cleanCode = code.trim().toUpperCase();

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [result]: any = await this.db.getPool()!.query(
          'UPDATE tasks SET status = ? WHERE UPPER(task_code) = ? AND project_id = ?',
          [newStatus, cleanCode, projectId]
        );
        return result.affectedRows > 0;
      } catch (err: any) {
        console.error('[TaskRepository] updateStatus error:', err.message);
      }
    }

    const task = this.db
      .getMemoryTasks()
      .find((t) => t.task_code.toUpperCase() === cleanCode && (t.project_id || 1) === projectId);
    if (task) {
      task.status = newStatus;
      return true;
    }
    return false;
  }

  public async updateStatusById(id: number, newStatus: 'To Do' | 'In Progress' | 'Done'): Promise<ITask | null> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query(
          'UPDATE tasks SET status = ? WHERE id = ?',
          [newStatus, id]
        );
        return this.findById(id);
      } catch (err: any) {
        console.error('[TaskRepository] updateStatusById error:', err.message);
      }
    }

    const task = this.db.getMemoryTasks().find((t) => t.id === id);
    if (task) {
      task.status = newStatus;
      return task;
    }
    return null;
  }

  public async updateTaskDetails(
    id: number,
    data: {
      title?: string;
      assignee?: string;
      status?: 'To Do' | 'In Progress' | 'Done';
    }
  ): Promise<ITask | null> {
    const existing = await this.findById(id);
    if (!existing) return null;

    const newTitle = data.title !== undefined ? data.title.trim() : existing.title;
    const newAssignee = data.assignee !== undefined ? data.assignee.trim().replace(/^@/, '') : existing.assignee;
    const newStatus = data.status !== undefined ? data.status : existing.status;

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query(
          'UPDATE tasks SET title = ?, assignee = ?, status = ? WHERE id = ?',
          [newTitle, newAssignee, newStatus, id]
        );
        return this.findById(id);
      } catch (err: any) {
        console.error('[TaskRepository] updateTaskDetails error:', err.message);
      }
    }

    const task = this.db.getMemoryTasks().find((t) => t.id === id);
    if (task) {
      task.title = newTitle;
      task.assignee = newAssignee;
      task.status = newStatus;
      return task;
    }
    return null;
  }

  public async upsertTask(data: {
    taskCode: string;
    title: string;
    assignee: string;
    status: 'To Do' | 'In Progress' | 'Done';
    projectId?: number;
  }): Promise<ITask | null> {
    const projectId = data.projectId || 1;
    const cleanCode = data.taskCode.trim().toUpperCase().replace(/^#/, '');
    const cleanTitle = data.title.trim();
    const cleanAssignee = data.assignee.trim().replace(/^@/, '');

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query(
          `INSERT INTO tasks (project_id, task_code, title, assignee, status)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             title = VALUES(title),
             status = VALUES(status),
             assignee = VALUES(assignee)`,
          [projectId, cleanCode, cleanTitle, cleanAssignee, data.status]
        );
        return this.findByCode(cleanCode, projectId);
      } catch (err: any) {
        console.error('[TaskRepository] upsertTask error:', err.message);
        return null;
      }
    }

    const existing = this.db
      .getMemoryTasks()
      .find((t) => t.task_code.toUpperCase() === cleanCode && (t.project_id || 1) === projectId);
    if (existing) {
      existing.title = cleanTitle;
      existing.status = data.status;
      existing.assignee = cleanAssignee;
      return existing;
    }

    const newTask: ITask = {
      id: this.db.getMemoryTasks().length + 1,
      project_id: projectId,
      task_code: cleanCode,
      title: cleanTitle,
      status: data.status,
      assignee: cleanAssignee,
    };
    this.db.getMemoryTasks().push(newTask);
    return newTask;
  }

  public async createTask(
    taskCode: string,
    title: string,
    assignee: string,
    status: 'To Do' | 'In Progress' | 'Done' = 'In Progress',
    projectId: number = 1
  ): Promise<ITask | null> {
    const cleanCode = taskCode.trim().toUpperCase().replace(/^#/, '');
    const cleanTitle = title.trim();
    const cleanAssignee = assignee.trim().replace(/^@/, '');

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [result]: any = await this.db.getPool()!.query(
          'INSERT INTO tasks (project_id, task_code, title, assignee, status) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE title = VALUES(title), assignee = VALUES(assignee), status = VALUES(status)',
          [projectId, cleanCode, cleanTitle, cleanAssignee, status]
        );
        return {
          id: result.insertId || 1,
          project_id: projectId,
          task_code: cleanCode,
          title: cleanTitle,
          status,
          assignee: cleanAssignee,
        };
      } catch (err: any) {
        console.error('[TaskRepository] createTask error:', err.message);
        return null;
      }
    }

    const newTask: ITask = {
      id: this.db.getMemoryTasks().length + 1,
      project_id: projectId,
      task_code: cleanCode,
      title: cleanTitle,
      status,
      assignee: cleanAssignee,
    };
    this.db.getMemoryTasks().push(newTask);
    return newTask;
  }

  public async deleteTask(id: number): Promise<boolean> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [result]: any = await this.db.getPool()!.query('DELETE FROM tasks WHERE id = ?', [id]);
        return result.affectedRows > 0;
      } catch (err: any) {
        console.error('[TaskRepository] deleteTask error:', err.message);
        return false;
      }
    }
    const idx = this.db.getMemoryTasks().findIndex((t) => t.id === id);
    if (idx !== -1) {
      this.db.getMemoryTasks().splice(idx, 1);
      return true;
    }
    return false;
  }

  public async clearDummyTasks(): Promise<void> {
    const dummyCodes = ['TASK-01', 'TASK-02', 'TASK-03', 'TASK-04', 'TASK-05'];
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query('DELETE FROM tasks WHERE task_code IN (?, ?, ?, ?, ?)', dummyCodes);
      } catch (err: any) {
        console.error('[TaskRepository] clearDummyTasks error:', err.message);
      }
    }
  }
}

