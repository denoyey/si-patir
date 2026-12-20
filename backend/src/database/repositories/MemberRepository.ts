import { DatabaseService } from '../DatabaseService.js';
import { IMember } from '../../types/interfaces.js';

export class MemberRepository {
  private db: DatabaseService;

  constructor() {
    this.db = DatabaseService.getInstance();
  }

  public async findAll(projectId: number = 1): Promise<IMember[]> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows] = await this.db.getPool()!.query(
          'SELECT id, project_id, name, github_username, total_commits, tasks_done, updated_at FROM members WHERE project_id = ? ORDER BY total_commits DESC, tasks_done DESC',
          [projectId]
        );
        return rows as IMember[];
      } catch (err: any) {
        console.error('[MemberRepository] DB Query Error:', err.message);
      }
    }
    return [...this.db.getMemoryMembers()]
      .filter((m) => (m.project_id || 1) === projectId)
      .sort((a, b) => b.total_commits - a.total_commits);
  }

  public async findByUsername(username: string, projectId: number = 1): Promise<IMember | null> {
    const cleanUser = username.trim().replace(/^@/, '');
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows]: any = await this.db.getPool()!.query(
          'SELECT * FROM members WHERE LOWER(REPLACE(github_username, "@", "")) = LOWER(?) AND project_id = ? LIMIT 1',
          [cleanUser, projectId]
        );
        return rows.length > 0 ? (rows[0] as IMember) : null;
      } catch (err: any) {
        console.error('[MemberRepository] findByUsername error:', err.message);
      }
    }
    return (
      this.db
        .getMemoryMembers()
        .find(
          (m) =>
            m.github_username.replace(/^@/, '').toLowerCase() === cleanUser.toLowerCase() &&
            (m.project_id || 1) === projectId
        ) || null
    );
  }

  public async incrementStats(username: string, incTaskDone: boolean, projectId: number = 1): Promise<void> {
    const cleanUser = username.trim().replace(/^@/, '');
    const taskInc = incTaskDone ? 1 : 0;

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const existing = await this.findByUsername(cleanUser, projectId);
        if (existing) {
          await this.db.getPool()!.query(
            'UPDATE members SET total_commits = total_commits + 1, tasks_done = tasks_done + ? WHERE id = ?',
            [taskInc, existing.id]
          );
        } else {
          await this.db.getPool()!.query(
            'INSERT INTO members (project_id, name, github_username, total_commits, tasks_done) VALUES (?, ?, ?, 1, ?)',
            [projectId, cleanUser, cleanUser, taskInc]
          );
        }
        return;
      } catch (err: any) {
        console.error('[MemberRepository] incrementStats error:', err.message);
      }
    }

    // Memory Fallback
    const memoryMembers = this.db.getMemoryMembers();
    const mem = memoryMembers.find(
      (m) =>
        m.github_username.replace(/^@/, '').toLowerCase() === cleanUser.toLowerCase() &&
        (m.project_id || 1) === projectId
    );
    if (mem) {
      mem.total_commits += 1;
      if (incTaskDone) mem.tasks_done += 1;
    } else {
      memoryMembers.push({
        id: memoryMembers.length + 1,
        project_id: projectId,
        name: cleanUser,
        github_username: cleanUser,
        total_commits: 1,
        tasks_done: taskInc,
      });
    }
  }

  public async clearDummyMembers(): Promise<void> {
    const officialUsernames = ['denoyey', 'muhamadrafli16', 'patirparkerr', 'aatttrawrrr'];

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query(
          'DELETE FROM members WHERE LOWER(github_username) NOT IN (?, ?, ?, ?)',
          officialUsernames
        );
        await this.db.getPool()!.query(
          'DELETE FROM activity_logs WHERE author NOT IN (?, ?, ?, ?, ?)',
          ['denoyey', 'muhamadrafli16', 'Patirparkerr', 'AATTTRAWRRR', 'system']
        );
      } catch (err: any) {
        console.error('[MemberRepository] clearDummyMembers error:', err.message);
      }
    }

    // Clear memory fallback dummy
    const memory = this.db.getMemoryMembers();
    const filtered = memory.filter((m) => officialUsernames.includes(m.github_username.toLowerCase()));
    this.db.setMemoryMembers(filtered);
  }

  public async recalculateTasksDone(projectId?: number): Promise<void> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        if (projectId) {
          await this.db.getPool()!.query(
            `UPDATE members m
             SET tasks_done = (
               SELECT COUNT(*) FROM tasks t
               WHERE t.project_id = m.project_id
                 AND LOWER(REPLACE(t.assignee, '@', '')) = LOWER(REPLACE(m.github_username, '@', ''))
                 AND t.status = 'Done'
             )
             WHERE m.project_id = ?`,
            [projectId]
          );
        } else {
          await this.db.getPool()!.query(`
            UPDATE members m
            SET tasks_done = (
              SELECT COUNT(*) FROM tasks t
              WHERE t.project_id = m.project_id
                AND LOWER(REPLACE(t.assignee, '@', '')) = LOWER(REPLACE(m.github_username, '@', ''))
                AND t.status = 'Done'
            )
          `);
        }
      } catch (err: any) {
        console.error('[MemberRepository] recalculateTasksDone error:', err.message);
      }
    }
  }

  public async upsertContributor(
    username: string,
    contributions: number,
    displayName?: string,
    tasksDone?: number,
    projectId: number = 1
  ): Promise<IMember> {
    const cleanUser = username.trim().replace(/^@/, '');
    const finalName = displayName || cleanUser;
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const existing = await this.findByUsername(cleanUser, projectId);
        if (existing) {
          const newCommits = contributions;
          const newTasks = tasksDone !== undefined ? tasksDone : existing.tasks_done;
          await this.db.getPool()!.query(
            'UPDATE members SET total_commits = ?, name = COALESCE(?, name), tasks_done = ? WHERE id = ?',
            [newCommits, displayName || null, newTasks, existing.id]
          );
          return {
            ...existing,
            total_commits: newCommits,
            name: displayName || existing.name,
            tasks_done: newTasks,
          };
        } else {
          const [result]: any = await this.db.getPool()!.query(
            'INSERT INTO members (project_id, name, github_username, total_commits, tasks_done) VALUES (?, ?, ?, ?, ?)',
            [projectId, finalName, cleanUser, contributions, tasksDone || 0]
          );
          return {
            id: result.insertId,
            project_id: projectId,
            name: finalName,
            github_username: cleanUser,
            total_commits: contributions,
            tasks_done: tasksDone || 0,
          };
        }
      } catch (err: any) {
        console.error('[MemberRepository] upsertContributor error:', err.message);
      }
    }

    // Memory Fallback
    const mem = this.db
      .getMemoryMembers()
      .find((m) => m.github_username.toLowerCase() === cleanUser.toLowerCase() && (m.project_id || 1) === projectId);
    if (mem) {
      mem.total_commits = contributions;
      if (displayName) mem.name = displayName;
      if (tasksDone !== undefined) mem.tasks_done = tasksDone;
      return mem;
    } else {
      const newMember: IMember = {
        id: this.db.getMemoryMembers().length + 1,
        project_id: projectId,
        name: finalName,
        github_username: cleanUser,
        total_commits: contributions,
        tasks_done: tasksDone || 0,
      };
      this.db.getMemoryMembers().push(newMember);
      return newMember;
    }
  }

  public async createMember(name: string, username: string, projectId: number = 1): Promise<IMember | null> {
    const cleanName = name.trim();
    const cleanUser = username.trim().replace(/^@/, '');

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [result]: any = await this.db.getPool()!.query(
          'INSERT INTO members (project_id, name, github_username, total_commits, tasks_done) VALUES (?, ?, ?, 0, 0)',
          [projectId, cleanName, cleanUser]
        );
        return {
          id: result.insertId,
          project_id: projectId,
          name: cleanName,
          github_username: cleanUser,
          total_commits: 0,
          tasks_done: 0,
        };
      } catch (err: any) {
        console.error('[MemberRepository] createMember error:', err.message);
        return null;
      }
    }

    const newMem: IMember = {
      id: this.db.getMemoryMembers().length + 1,
      project_id: projectId,
      name: cleanName,
      github_username: cleanUser,
      total_commits: 0,
      tasks_done: 0,
    };
    this.db.getMemoryMembers().push(newMem);
    return newMem;
  }

  public async findById(id: number): Promise<IMember | null> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [rows]: any = await this.db.getPool()!.query(
          'SELECT id, project_id, name, github_username, total_commits, tasks_done, updated_at FROM members WHERE id = ? LIMIT 1',
          [id]
        );
        return rows.length > 0 ? (rows[0] as IMember) : null;
      } catch (err: any) {
        console.error('[MemberRepository] findById error:', err.message);
      }
    }
    return this.db.getMemoryMembers().find((m) => m.id === id) || null;
  }

  public async updateMember(
    id: number,
    data: { name?: string; github_username?: string }
  ): Promise<IMember | null> {
    const existing = await this.findById(id);
    if (!existing) return null;

    const cleanName = data.name !== undefined ? data.name.trim() : existing.name;
    const cleanUser =
      data.github_username !== undefined
        ? data.github_username.trim().replace(/^@/, '')
        : existing.github_username;

    if (this.db.isConnected() && this.db.getPool()) {
      try {
        await this.db.getPool()!.query(
          'UPDATE members SET name = ?, github_username = ? WHERE id = ?',
          [cleanName, cleanUser, id]
        );
        return await this.findById(id);
      } catch (err: any) {
        console.error('[MemberRepository] updateMember error:', err.message);
        return null;
      }
    }

    existing.name = cleanName;
    existing.github_username = cleanUser;
    return existing;
  }

  public async deleteMember(id: number): Promise<boolean> {
    if (this.db.isConnected() && this.db.getPool()) {
      try {
        const [res]: any = await this.db.getPool()!.query('DELETE FROM members WHERE id = ?', [id]);
        return res.affectedRows > 0;
      } catch (err: any) {
        console.error('[MemberRepository] deleteMember error:', err.message);
        return false;
      }
    }

    const list = this.db.getMemoryMembers();
    const idx = list.findIndex((m) => m.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    return true;
  }
}

