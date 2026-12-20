import { useState, useEffect, useLayoutEffect, useMemo, useRef, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import axios from 'axios';
import { useGsapScope } from '../animations/hooks/useGsapScope';
import { LenisScrollEngine } from '../services/scroll/LenisScrollEngine';
import {
  GitBranch,
  GitCommit,
  CheckCircle2,
  RefreshCw,
  Trophy,
  CheckSquare,
  Search,
  Activity,
  ShieldCheck,
  Plus,
  Trash2,
  Pencil,
  X,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Code2,
  FolderGit2,
  MoreVertical,
  Maximize2,
  Workflow,
  AlertCircle,
  Lock,
  LogOut,
  Eye,
  EyeOff,
} from 'lucide-react';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { useNavbarVisibility } from '../services/scroll/hooks/useNavbarVisibility';
import { useBodyScrollLock } from '../services/scroll/hooks/useBodyScrollLock';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ApiExplorerModal } from '../components/ApiExplorerModal';
import { EditTaskModal } from '../components/EditTaskModal';
import { ContributionChart } from '../components/ContributionChart';
import { ProjectConfigModal, type Project } from '../components/ProjectConfigModal';
import { AvatarWithFallback } from '../components/AvatarWithFallback';
import { ActivityLogItem } from '../components/ActivityLogItem';
import { ActivityLogsModal } from '../components/ActivityLogsModal';
import type { ActivityLog } from '../utils/logFormatters';

interface Member {
  id: number;
  name: string;
  github_username: string;
  total_commits: number;
  tasks_done: number;
  role?: 'lead' | 'member';
}

interface Task {
  id: number;
  task_code: string;
  title: string;
  status: 'To Do' | 'In Progress' | 'Done';
  assignee: string;
}

interface SystemStatus {
  mysql: boolean;
  discord: boolean;
  github: boolean;
  repository?: string;
  uptime?: number;
  timestamp?: string;
}

export function DashboardPage() {
  const { containerRef, engine } = useGsapScope();
  const isNavbarVisible = useNavbarVisibility({ threshold: 60 });

  // Ensure dashboard starts at the top (0, 0) upon navigating to this page
  useLayoutEffect(() => {
    LenisScrollEngine.getInstance().resetToTop();
  }, []);

  // GSAP Animation Element References
  const totalCommitsRef = useRef<HTMLDivElement | null>(null);
  const totalDoneRef = useRef<HTMLDivElement | null>(null);
  const completionRateRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const toastRef = useRef<HTMLElement | null>(null);
  const topLogRef = useRef<HTMLDivElement | null>(null);
  const modalTaskRef = useRef<HTMLDivElement | null>(null);
  const modalTaskBackdropRef = useRef<HTMLDivElement | null>(null);
  const modalMemberRef = useRef<HTMLDivElement | null>(null);
  const modalMemberBackdropRef = useRef<HTMLDivElement | null>(null);
  const streamContainerRef = useRef<HTMLDivElement | null>(null);

  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [status, setStatus] = useState<SystemStatus>({
    mysql: false,
    discord: true,
    github: true,
    repository: 'denoyey/si-patir',
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'In Progress' | 'Done' | 'To Do'>('ALL');
  const [isSyncingGitHub, setIsSyncingGitHub] = useState(false);
  const [activeToast, setActiveToast] = useState<{ title: string; desc?: string; variant?: 'success' | 'error' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Filament v5 Data Table Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number>(5);

  // Modals state for team management & API Explorer
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [showApiModal, setShowApiModal] = useState(false);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  // Live Webhook Stream Search & Progressive Display State
  const [logSearchQuery, setLogSearchQuery] = useState('');
  const [visibleLogCount, setVisibleLogCount] = useState<number>(5);
  const [showAllLogsModal, setShowAllLogsModal] = useState(false);
  const [expandedLogIds, setExpandedLogIds] = useState<Record<number, boolean>>({});

  // Active filter for developer in Leaderboard
  const [selectedAssignee, setSelectedAssignee] = useState<string | null>(null);
  const [updatingTaskId, setUpdatingTaskId] = useState<number | null>(null);
  const [teamViewMode, setTeamViewMode] = useState<'table' | 'chart'>('table');

  // Form states
  const [newTaskCode, setNewTaskCode] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');
  const [newTaskStatus, setNewTaskStatus] = useState<'To Do' | 'In Progress' | 'Done'>('In Progress');

  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberUsername, setNewMemberUsername] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<'lead' | 'member'>('member');
  const [newMemberPassword, setNewMemberPassword] = useState('');

  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberUsername, setEditMemberUsername] = useState('');
  const [editMemberRole, setEditMemberRole] = useState<'lead' | 'member'>('member');
  const [editMemberPassword, setEditMemberPassword] = useState('');

  // Authenticated Developer Session State (Bearer Token)
  const [authToken, setAuthToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('sipatir_auth_token');
    } catch {
      return null;
    }
  });
  const [authUser, setAuthUser] = useState<{ username: string; name: string; role: 'lead' | 'member' } | null>(() => {
    try {
      const raw = localStorage.getItem('sipatir_auth_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem('sipatir_auth_token'));
    } catch {
      return false;
    }
  });
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const currentUser = authUser?.username || 'denoyey';
  const isTechLead = authUser?.role === 'lead' || currentUser.toLowerCase() === 'denoyey';
  const [showSwitchUserModal, setShowSwitchUserModal] = useState<boolean>(false);

  // Sync & Mobile Dropdown States
  const [isSyncMenuOpen, setIsSyncMenuOpen] = useState(false);
  const syncMenuRef = useRef<HTMLDivElement | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);

  // Reusable custom confirm dialog state
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmText?: string;
    cancelText?: string;
    variant?: 'danger' | 'warning' | 'primary';
    isLoading?: boolean;
    onConfirm: () => void | Promise<void>;
  }>({
    isOpen: false,
    title: '',
    description: '',
    onConfirm: () => { },
  });

  // Lock body scroll and pause Lenis while any modal/overlay is open
  const isAnyModalOpen =
    showAddTaskModal ||
    showAddMemberModal ||
    showProjectModal ||
    showApiModal ||
    showAllLogsModal ||
    showSwitchUserModal ||
    Boolean(editingTask) ||
    Boolean(editingMember) ||
    confirmDialog.isOpen;

  useBodyScrollLock(isAnyModalOpen);

  // Fetch initial system state (scoped to active project)
  const refreshData = async (explicitProjectId?: number) => {
    try {
      const [projectsRes, activeProjRes, statusRes] = await Promise.all([
        axios.get('/api/v1/projects').catch(() => ({ data: { projects: [] } })),
        axios.get('/api/v1/projects/active').catch(() => ({ data: { project: null } })),
        axios.get('/api/status'),
      ]);

      const resolvedProject = activeProjRes.data?.project || activeProject;
      const projectId = explicitProjectId ?? resolvedProject?.id ?? 1;

      const [membersRes, tasksRes, logsRes] = await Promise.all([
        axios.get(`/api/members?projectId=${projectId}`),
        axios.get(`/api/tasks?projectId=${projectId}`),
        axios.get(`/api/logs?projectId=${projectId}`),
      ]);

      setMembers(membersRes.data);
      setTasks(tasksRes.data);
      setLogs(logsRes.data);
      setStatus(statusRes.data);
      if (projectsRes.data?.projects) {
        setProjects(projectsRes.data.projects);
      }
      if (activeProjRes.data?.project) {
        setActiveProject(activeProjRes.data.project);
      }
    } catch (err) {
      console.error('[SI-PATIR Client] Sync Failure:', err);
    }
  };

  const showToast = (title: string, desc?: string, variant: 'success' | 'error' = 'success', duration = 3500) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setActiveToast({ title, desc, variant });
    toastTimerRef.current = setTimeout(() => setActiveToast(null), duration);
  };

  const handleShowToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    showToast(type === 'error' ? 'Gagal' : 'Berhasil', message, type === 'error' ? 'error' : 'success');
  };

  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    refreshData();

    // WebSocket real-time subscription
    const socket = io();

    socket.on('project_updated', () => {
      refreshData();
    });

    socket.on('activity_update', (event) => {
      if (event.type === 'TASK_COMPLETED') {
        showToast(`Tugas #${event.taskCode} selesai`, `Ditutup oleh @${event.author || 'tim'}.`);
      } else if (event.type === 'TASK_STATUS_UPDATED') {
        showToast(`Status #${event.taskCode} diubah`, `Status: ${event.status}`);
      } else if (event.type === 'TASK_CREATED') {
        showToast(`Tugas #${event.taskCode} ditambahkan`, event.title);
      } else if (event.author && event.commitMsg) {
        showToast(`Commit dari @${event.author}`, event.commitMsg);
      }
      refreshData();
      streamContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });

      // Highlight new log item with GSAP
      setTimeout(() => {
        if (topLogRef.current) {
          engine.animateLogArrival(topLogRef.current);
        }
      }, 120);
    });

    return () => {
      socket.disconnect();
    };
  }, [engine]);

  // Filter tasks based on search, status, and selected developer assignee
  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      const matchSearch =
        task.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        task.task_code.toLowerCase().includes(searchQuery.toLowerCase()) ||
        task.assignee.toLowerCase().includes(searchQuery.toLowerCase());

      const matchStatus = statusFilter === 'ALL' || task.status === statusFilter;
      const matchAssignee = !selectedAssignee || task.assignee.toLowerCase() === selectedAssignee.toLowerCase();

      return matchSearch && matchStatus && matchAssignee;
    });
  }, [tasks, searchQuery, statusFilter, selectedAssignee]);

  // Paginated tasks slice for Filament v5 Table
  const totalResults = filteredTasks.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / perPage));
  const activePage = Math.min(currentPage, totalPages);
  const startIndex = totalResults === 0 ? 0 : (activePage - 1) * perPage;
  const endIndex = Math.min(startIndex + perPage, totalResults);
  const paginatedTasks = useMemo(() => {
    return filteredTasks.slice(startIndex, startIndex + perPage);
  }, [filteredTasks, startIndex, perPage]);

  // Scope logs: all project members can view the active project's webhook & commit stream
  const sessionLogs = logs;

  // Filtered Live Webhook Activity Stream
  const filteredLogs = useMemo(() => {
    return sessionLogs.filter((log) => {
      const q = logSearchQuery.trim().toLowerCase();
      return (
        !q ||
        log.commit_message.toLowerCase().includes(q) ||
        log.author.toLowerCase().includes(q) ||
        log.event_type.toLowerCase().includes(q) ||
        (log.task_code && log.task_code.toLowerCase().includes(q))
      );
    });
  }, [sessionLogs, logSearchQuery]);

  const displayedLogs = useMemo(() => {
    return filteredLogs.slice(0, visibleLogCount);
  }, [filteredLogs, visibleLogCount]);

  const remainingLogsCount = Math.max(0, filteredLogs.length - displayedLogs.length);

  const toggleLogExpanded = (logId: number) => {
    setExpandedLogIds((prev) => ({
      ...prev,
      [logId]: !prev[logId],
    }));
  };

  // Save edited task details (Point 2.7)
  const handleSaveEditTask = async (
    taskId: number,
    data: { title: string; assignee: string; status: 'To Do' | 'In Progress' | 'Done' }
  ) => {
    try {
      const res = await axios.patch(`/api/v1/tasks/${taskId}`, data, {
        headers: { 'x-actor-user': currentUser },
      });
      showToast('Tugas diperbarui', res.data?.message || 'Perubahan disimpan.');
      await refreshData();
    } catch (err: any) {
      showToast('Gagal memperbarui tugas', err.response?.data?.error || err.message, 'error');
    }
  };

  // Aggregate Metrics
  const metrics = useMemo(() => {
    const totalCommits = members.reduce((acc, m) => acc + m.total_commits, 0);
    const totalDone = tasks.filter((t) => t.status === 'Done').length;
    const completionRate = tasks.length > 0 ? Math.round((totalDone / tasks.length) * 100) : 0;
    return { totalCommits, totalDone, completionRate };
  }, [members, tasks]);

  // Reactive GSAP Animations for Dynamic Metric Changes
  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    if (totalCommitsRef.current) {
      engine.animateStatCounter(totalCommitsRef.current, metrics.totalCommits);
    }
    if (totalDoneRef.current) {
      engine.animateStatCounter(totalDoneRef.current, metrics.totalDone);
    }
    if (completionRateRef.current) {
      engine.animateStatCounter(completionRateRef.current, metrics.completionRate, '%');
    }
    if (progressBarRef.current) {
      engine.animateProgressBar(progressBarRef.current, metrics.completionRate);
    }
  }, [metrics, engine]);

  // GSAP Modal Entrance Effects
  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    if (showAddTaskModal && modalTaskRef.current && modalTaskBackdropRef.current) {
      engine.animateModalEntrance(modalTaskRef.current, modalTaskBackdropRef.current);
    }
  }, [showAddTaskModal, engine]);

  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    if (showAddMemberModal && modalMemberRef.current && modalMemberBackdropRef.current) {
      engine.animateModalEntrance(modalMemberRef.current, modalMemberBackdropRef.current);
    }
  }, [showAddMemberModal, engine]);

  // GSAP Toast Entrance Effect
  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    if (activeToast && toastRef.current) {
      engine.animateToastEntrance(toastRef.current);
    }
  }, [activeToast, engine]);

  // Dropdown Click-Outside & Keyboard Escape Handler (Sync, Mobile Menu)
  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (syncMenuRef.current && !syncMenuRef.current.contains(target)) {
        setIsSyncMenuOpen(false);
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(target)) {
        setIsMobileMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSyncMenuOpen(false);
        setIsMobileMenuOpen(false);
      }
    };

    if (isSyncMenuOpen || isMobileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSyncMenuOpen, isMobileMenuOpen]);

  // Sync real contributors from GitHub repository
  const handleSyncGitHub = async () => {
    setIsSyncingGitHub(true);
    try {
      const res = await axios.post('/api/members/sync-github', {
        projectId: activeProject?.id || 1,
      });
      showToast('Kontributor tersinkron', res.data.message || 'Data kontributor GitHub diperbarui.');
      await refreshData();
    } catch (err: any) {
      console.error('GitHub sync error:', err);
    } finally {
      setIsSyncingGitHub(false);
    }
  };

  // Sync real issues from GitHub repository
  const handleSyncGitHubIssues = async () => {
    setIsSyncingGitHub(true);
    try {
      const res = await axios.post('/api/tasks/sync-github', {
        projectId: activeProject?.id || 1,
      });
      showToast('Issue tersinkron', res.data.message || 'Daftar issue GitHub diperbarui.');
      await refreshData();
    } catch (err: any) {
      console.error('GitHub issues sync error:', err);
      showToast('Gagal sinkronisasi issue', err.response?.data?.error || err.message, 'error');
    } finally {
      setIsSyncingGitHub(false);
    }
  };

  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    if (authToken) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${authToken}`;
    } else {
      delete axios.defaults.headers.common['Authorization'];
    }
  }, [authToken]);

  // Verify stored token on mount
  // Keep axios Authorization header synced with authToken
  useEffect(() => {
    if (!authToken) {
      setIsAuthChecking(false);
      return;
    }
    let cancelled = false;
    axios.defaults.headers.common['Authorization'] = `Bearer ${authToken}`;
    axios
      .get('/api/v1/auth/me')
      .then((res) => {
        if (cancelled) return;
        if (res.data?.user) {
          setAuthUser(res.data.user);
        }
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem('sipatir_auth_token');
        localStorage.removeItem('sipatir_auth_user');
        delete axios.defaults.headers.common['Authorization'];
        setAuthToken(null);
        setAuthUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginUsername.trim() || !loginPassword) {
      setLoginError('Username dan password wajib diisi.');
      return;
    }
    setIsLoggingIn(true);
    setLoginError('');
    try {
      const res = await axios.post('/api/v1/auth/login', {
        username: loginUsername.trim(),
        password: loginPassword,
      });
      const { token, user } = res.data;
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      try {
        localStorage.setItem('sipatir_auth_token', token);
        localStorage.setItem('sipatir_auth_user', JSON.stringify(user));
      } catch {}
      setAuthToken(token);
      setAuthUser(user);
      setLoginPassword('');
      showToast(`Selamat datang, @${user.username}`);
    } catch (err: any) {
      setLoginError(err.response?.data?.error || 'Username atau password salah.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await axios.post('/api/v1/auth/logout');
    } catch {}
    try {
      localStorage.removeItem('sipatir_auth_token');
      localStorage.removeItem('sipatir_auth_user');
    } catch {}
    delete axios.defaults.headers.common['Authorization'];
    setShowSwitchUserModal(false);
    setAuthToken(null);
    setAuthUser(null);
  };

  // Inline update task status with ownership validation
  const handleUpdateTaskStatus = async (taskId: number, newStatus: 'To Do' | 'In Progress' | 'Done') => {
    const targetTask = tasks.find((t) => t.id === taskId);
    if (!targetTask) return;

    const isOwner = targetTask.assignee.toLowerCase() === currentUser.toLowerCase();
    const isTechLead = currentUser.toLowerCase() === 'denoyey';

    if (!isOwner && !isTechLead) {
      showToast('Akses ditolak', `Hanya @${targetTask.assignee} atau Tech Lead yang bisa mengubah status.`, 'error');
      return;
    }

    setUpdatingTaskId(taskId);
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: newStatus } : t))
    );

    try {
      await axios.patch(
        `/api/v1/tasks/${taskId}/status`,
        { status: newStatus },
        { headers: { 'x-actor-user': currentUser } }
      );
      showToast(`Status #${targetTask.task_code} diperbarui`, `Diubah ke ${newStatus}.`);
      await refreshData();
    } catch (err: any) {
      console.error('Update status error:', err);
      showToast('Gagal mengubah status', err.response?.data?.error || err.message, 'error');
      await refreshData();
    } finally {
      setUpdatingTaskId(null);
    }
  };

  // Create real task (Tech Lead only)
  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!isTechLead) {
      showToast('Akses ditolak', 'Hanya Tech Lead (@denoyey) yang bisa menambah tugas.', 'error');
      return;
    }
    if (!newTaskCode || !newTaskTitle) return;

    try {
      await axios.post('/api/tasks', {
        taskCode: newTaskCode,
        title: newTaskTitle,
        assignee: newTaskAssignee || members[0]?.github_username || 'denoyey',
        status: newTaskStatus,
        projectId: activeProject?.id || 1,
      }, {
        headers: { 'x-actor-user': currentUser },
      });
      setShowAddTaskModal(false);
      setNewTaskCode('');
      setNewTaskTitle('');
      setNewTaskAssignee('');
      await refreshData();
      showToast(`Tugas #${newTaskCode} ditambahkan`, newTaskTitle);
    } catch (err: any) {
      showToast('Gagal menambah tugas', err.response?.data?.error || 'Terjadi kesalahan saat menyimpan tugas.', 'error');
    }
  };

  // Delete task with ownership validation
  const handleDeleteTask = (id: number) => {
    const taskToDelete = tasks.find((t) => t.id === id);
    if (!taskToDelete) return;

    const isOwner = taskToDelete.assignee.toLowerCase() === currentUser.toLowerCase();
    const isTechLead = currentUser.toLowerCase() === 'denoyey';

    if (!isOwner && !isTechLead) {
      showToast('Akses ditolak', `Hanya @${taskToDelete.assignee} atau Tech Lead yang bisa menghapus tugas ini.`, 'error');
      return;
    }

    const taskLabel = `[${taskToDelete.task_code}] "${taskToDelete.title}"`;

    setConfirmDialog({
      isOpen: true,
      title: 'Hapus Kartu Tugas',
      description: `Apakah Anda yakin ingin menghapus ${taskLabel}? Tindakan ini tidak dapat dibatalkan.`,
      confirmText: 'Ya, Hapus',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        try {
          await axios.delete(`/api/tasks/${id}`, {
            headers: { 'x-actor-user': currentUser },
          });
          await refreshData();
          showToast(`Tugas #${taskToDelete.task_code} dihapus`);
        } catch (err: any) {
          console.error('Delete task error:', err);
          showToast('Gagal menghapus tugas', err.response?.data?.error || err.message, 'error');
        }
      },
    });
  };

  // Create real team member (Tech Lead only)
  const handleCreateMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!isTechLead) {
      showToast('Akses ditolak', 'Hanya Tech Lead (@denoyey) yang bisa menambah anggota.', 'error');
      return;
    }
    if (!newMemberName || !newMemberUsername) return;

    try {
      await axios.post('/api/members', {
        name: newMemberName,
        username: newMemberUsername,
        role: newMemberRole,
        password: newMemberPassword.trim() || undefined,
        projectId: activeProject?.id || 1,
      }, {
        headers: { 'x-actor-user': currentUser },
      });
      setShowAddMemberModal(false);
      setNewMemberName('');
      setNewMemberUsername('');
      setNewMemberRole('member');
      setNewMemberPassword('');
      await refreshData();
      showToast(`@${newMemberUsername} ditambahkan`, 'Anggota baru terdaftar dan siap login.');
    } catch (err: any) {
      showToast('Gagal menambah anggota', err.response?.data?.error || 'Terjadi kesalahan saat menyimpan anggota.', 'error');
    }
  };

  const handleChangeMemberRole = async (username: string, nextRole: 'lead' | 'member') => {
    try {
      const res = await axios.patch(`/api/v1/members/${encodeURIComponent(username)}/role`, {
        role: nextRole,
      });
      showToast('Role diperbarui', res.data?.message || `Role @${username} diubah.`);
      await refreshData();
    } catch (err: any) {
      showToast('Gagal mengubah role', err.response?.data?.error || err.message, 'error');
    }
  };

  const handleOpenEditMember = (member: Member) => {
    setEditingMember(member);
    setEditMemberName(member.name);
    setEditMemberUsername(member.github_username);
    setEditMemberRole(member.role || 'member');
    setEditMemberPassword('');
  };

  const handleSaveEditMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingMember || !isTechLead) return;
    if (!editMemberName.trim() || !editMemberUsername.trim()) return;

    try {
      const res = await axios.patch(`/api/v1/members/${editingMember.id}`, {
        name: editMemberName.trim(),
        username: editMemberUsername.trim(),
        role: editMemberRole,
        password: editMemberPassword.trim() || undefined,
      });
      setEditingMember(null);
      setEditMemberPassword('');
      await refreshData();
      showToast('Anggota diperbarui', res.data?.message || 'Perubahan anggota disimpan.');
    } catch (err: any) {
      showToast('Gagal memperbarui anggota', err.response?.data?.error || err.message, 'error');
    }
  };

  const handleDeleteMember = (member: Member) => {
    if (!isTechLead) return;
    setConfirmDialog({
      isOpen: true,
      title: `Hapus @${member.github_username}?`,
      description: `Anggota ${member.name} (@${member.github_username}) akan dihapus dari daftar kontribusi proyek ini.`,
      confirmText: 'Hapus',
      cancelText: 'Batal',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, isLoading: true }));
        try {
          const res = await axios.delete(`/api/v1/members/${member.id}`);
          setConfirmDialog((prev) => ({ ...prev, isOpen: false, isLoading: false }));
          if (selectedAssignee?.toLowerCase() === member.github_username.toLowerCase()) {
            setSelectedAssignee(null);
          }
          await refreshData();
          showToast('Anggota dihapus', res.data?.message || `@${member.github_username} telah dihapus.`);
        } catch (err: any) {
          setConfirmDialog((prev) => ({ ...prev, isOpen: false, isLoading: false }));
          showToast('Gagal menghapus anggota', err.response?.data?.error || err.message, 'error');
        }
      },
    });
  };

  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center p-4">
        <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>Memverifikasi sesi...</span>
        </div>
      </div>
    );
  }

  if (!authToken || !authUser) {
    return (
      <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col justify-between p-4 sm:p-6">
        <div className="flex items-center justify-between max-w-5xl w-full mx-auto">
          <Link
            to="/"
            className="text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white inline-flex items-center gap-1 transition"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Beranda</span>
          </Link>
          <ThemeSwitcher />
        </div>

        <div className="w-full max-w-sm mx-auto my-auto bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-6 shadow-sm">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="p-2 rounded-md bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-zinc-950 dark:text-white">Masuk ke SI-PATIR</h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Autentikasi akun tim Anda</p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 px-3 py-2 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-3.5 text-xs">
            <div>
              <label htmlFor="login-username" className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Username GitHub
              </label>
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                placeholder="Contoh: denoyey"
                className="w-full h-9 px-3 rounded-md bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono focus:outline-hidden focus:border-zinc-400 dark:focus:border-zinc-600"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-9 pl-3 pr-9 rounded-md bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-zinc-400 dark:focus:border-zinc-600"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                  aria-label="Tampilkan atau sembunyikan password"
                >
                  {showLoginPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full h-9 rounded-md bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-medium transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {isLoggingIn && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{isLoggingIn ? 'Memverifikasi...' : 'Masuk'}</span>
            </button>
          </form>

          <div className="mt-4 pt-3.5 border-t border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1">
            <p className="font-medium text-zinc-600 dark:text-zinc-300">Akun tim terdaftar:</p>
            <p className="font-mono leading-relaxed">
              denoyey (Lead), Patirparkerr, muhamadrafli16, AATTTRAWRRR
            </p>
          </div>
        </div>

        <div className="text-center text-[11px] text-zinc-400 dark:text-zinc-600 font-mono">
          SI-PATIR • Scrypt + HS256 Auth
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-sans selection:bg-zinc-800 selection:text-white flex flex-col antialiased transition-colors duration-150"
    >
      {/* Top Floating Notification Toast */}
      {activeToast && (
        <aside
          ref={toastRef}
          aria-live="polite"
          className={`fixed top-4 left-3 right-3 sm:left-auto sm:right-6 z-50 bg-white dark:bg-zinc-900 border text-zinc-900 dark:text-zinc-100 px-3.5 py-2.5 rounded-lg shadow-lg flex items-start gap-2.5 sm:max-w-sm ${
            activeToast.variant === 'error'
              ? 'border-red-300 dark:border-red-800/70'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          {activeToast.variant === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
              {activeToast.title}
            </p>
            {activeToast.desc && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug line-clamp-2">
                {activeToast.desc}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActiveToast(null)}
            className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-0.5 cursor-pointer shrink-0"
            aria-label="Tutup notifikasi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </aside>
      )}

      {/* TOP NAVBAR */}
      <header
        className={`fixed top-0 left-0 right-0 z-40 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm pt-[env(safe-area-inset-top,0px)] transition-transform duration-300 ease-in-out will-change-transform ${isNavbarVisible
            ? 'translate-y-0 pointer-events-auto'
            : '-translate-y-full pointer-events-none'
          }`}
      >
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 min-h-13 sm:min-h-14 py-1.5 sm:py-0 flex items-center justify-between gap-1.5 sm:gap-4">
          {/* Brand Logo & Back to Landing */}
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
            <Link
              to="/"
              className="p-1 sm:p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition flex items-center gap-1 text-xs shrink-0"
              title="Kembali ke Landing Page"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Beranda</span>
            </Link>

            <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-800 hidden sm:block"></div>

            <span className="font-bold text-sm tracking-tight text-zinc-950 dark:text-white whitespace-nowrap">
              SI-PATIR
            </span>
          </div>

          {/* Action Buttons & Navigation Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Active Developer Session / Profile Selector */}
            <button
              type="button"
              onClick={() => setShowSwitchUserModal(true)}
              className="h-8 sm:h-8.5 px-2.5 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 hover:text-zinc-950 dark:text-zinc-200 dark:hover:text-white border border-zinc-200 dark:border-zinc-800 active:scale-95 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer touch-manipulation shrink-0"
              title="Ganti Sesi Pengembang Aktif"
            >
              <AvatarWithFallback username={currentUser} name={currentUser} className="w-4 h-4 rounded-full border border-zinc-300 dark:border-zinc-700 shrink-0" />
              <span className="font-mono text-xs font-medium max-w-24 sm:max-w-28 truncate">
                @{currentUser}
              </span>
              <ChevronDown className="w-3 h-3 text-zinc-400" />
            </button>

            {/* Project Switcher & Config Button */}
            <button
              type="button"
              onClick={() => setShowProjectModal(true)}
              className="h-8 sm:h-8.5 px-2.5 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 hover:text-zinc-950 dark:text-zinc-200 dark:hover:text-white border border-zinc-200 dark:border-zinc-800 active:scale-95 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer touch-manipulation shrink-0"
              title={isTechLead ? 'Manajemen Profil Proyek & Repositori' : 'Pilih Proyek yang Dipantau'}
            >
              <FolderGit2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
              <span className="hidden md:inline text-xs font-medium max-w-32 truncate">
                {activeProject?.name || 'SI-PATIR'}
              </span>
              <span className="md:hidden text-xs font-medium">Proyek</span>
            </button>

            {/* Desktop & Tablet: Theme Switcher */}
            <div className="hidden sm:block">
              <ThemeSwitcher />
            </div>

            {/* Unified Sync Dropdown Menu (Tech Lead Only) */}
            {isTechLead && (
            <div ref={syncMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  engine.animateButtonPress(e.currentTarget);
                  setIsSyncMenuOpen((prev) => !prev);
                  setIsMobileMenuOpen(false);
                }}
                aria-haspopup="menu"
                aria-expanded={isSyncMenuOpen}
                aria-label="Menu Sinkronisasi Data"
                className="h-8 sm:h-8.5 px-2.5 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 hover:text-zinc-950 dark:text-zinc-200 dark:hover:text-white border border-zinc-200 dark:border-zinc-800 active:scale-95 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer touch-manipulation shrink-0"
                title="Pilihan sinkronisasi GitHub"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingGitHub
                      ? 'animate-spin text-emerald-500'
                      : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                />
                <span className="hidden sm:inline text-xs font-medium">Sync</span>
                <ChevronDown
                  className={`w-3 h-3 text-zinc-400 dark:text-zinc-500 transition-transform duration-150 ${isSyncMenuOpen ? 'rotate-180' : ''
                    }`}
                />
              </button>

              {isSyncMenuOpen && (
                <div
                  role="menu"
                  aria-label="Pilihan sinkronisasi data"
                  className="absolute right-0 mt-1.5 w-52 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg p-1.5 z-50"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isSyncingGitHub}
                    onClick={() => {
                      setIsSyncMenuOpen(false);
                      handleSyncGitHub();
                    }}
                    className="w-full p-2 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left flex items-center gap-2.5 transition cursor-pointer disabled:opacity-50 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0 ${isSyncingGitHub ? 'animate-spin' : ''}`} />
                    <span className="truncate">Sync Kontributor</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={isSyncingGitHub}
                    onClick={() => {
                      setIsSyncMenuOpen(false);
                      handleSyncGitHubIssues();
                    }}
                    className="w-full p-2 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left flex items-center gap-2.5 transition cursor-pointer disabled:opacity-50 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span className="truncate">Sync GitHub Issues</span>
                  </button>
                </div>
              )}
            </div>
            )}

            {/* More Actions Menu (...) - Desktop & Mobile */}
            <div ref={mobileMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  engine.animateButtonPress(e.currentTarget);
                  setIsMobileMenuOpen((prev) => !prev);
                  setIsSyncMenuOpen(false);
                }}
                aria-haspopup="menu"
                aria-expanded={isMobileMenuOpen}
                aria-label="Menu Opsi Lainnya"
                className="h-8 w-8 sm:h-8.5 sm:w-8.5 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-600 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white border border-zinc-200 dark:border-zinc-800 active:scale-95 flex items-center justify-center transition cursor-pointer touch-manipulation shrink-0"
                title="Dokumentasi & Opsi Lainnya"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isMobileMenuOpen && (
                <div
                  role="menu"
                  aria-label="Menu Aksi Lainnya"
                  className="absolute right-0 mt-1.5 w-52 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg p-1.5 z-50"
                >
                  <Link
                    to="/docs"
                    role="menuitem"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="w-full p-2 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left flex items-center gap-2.5 transition cursor-pointer text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    <ShieldCheck className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>Docs &amp; Security</span>
                  </Link>
                  <Link
                    to="/docs?tab=uml"
                    role="menuitem"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="w-full p-2 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left flex items-center gap-2.5 transition cursor-pointer text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    <Workflow className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>Diagram UML</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setShowApiModal(true);
                    }}
                    className="w-full p-2 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left flex items-center gap-2.5 transition cursor-pointer text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    <Code2 className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>API Explorer</span>
                  </button>

                  {/* Mobile Theme Toggle in Menu */}
                  <div className="sm:hidden">
                    <div className="h-px bg-zinc-200 dark:bg-zinc-800 my-1" />
                    <div className="px-2 py-1.5 flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
                      <span className="font-medium">Tema</span>
                      <ThemeSwitcher />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Spacer to reserve layout height under fixed top navbar */}
      <div className="h-13 sm:h-14 pt-[env(safe-area-inset-top,0px)] shrink-0" aria-hidden="true" />

      {/* CORE DASHBOARD CONTENT */}
      <main className="max-w-7xl mx-auto w-full px-3 sm:px-6 lg:px-8 py-5 pb-24 sm:pb-12 space-y-5 flex-1 safe-bottom">
        {/* COMPACT PAGE HEADER & SYSTEM STATUS */}
        <div
          data-anim="header"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-1"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-950 dark:text-white">
              Dashboard
            </h1>
            <a
              href={`https://github.com/${status.repository || 'denoyey/si-patir'}`}
              target="_blank"
              rel="noreferrer"
              className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white bg-white dark:bg-zinc-900 px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 truncate text-[11px] font-mono flex items-center gap-1.5 transition"
              title="Buka repositori GitHub di tab baru"
            >
              <GitBranch className="w-3 h-3 text-zinc-400 shrink-0" />
              <span className="truncate">{status.repository || 'denoyey/si-patir'}:main</span>
              <ExternalLink className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              GitHub
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Discord
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${status.mysql ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              MySQL
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
        </div>

        {/* SUMMARY METRICS CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <div
            data-anim="stat-card"
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 sm:p-4 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-medium">Total Commit</span>
              <GitCommit className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />
            </div>
            <div ref={totalCommitsRef} className="text-2xl sm:text-3xl font-semibold font-mono text-zinc-950 dark:text-white tracking-tight mt-2">
              {metrics.totalCommits}
            </div>
          </div>

          <div
            data-anim="stat-card"
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 sm:p-4 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-medium">Tugas Selesai</span>
              <CheckSquare className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />
            </div>
            <div className="text-2xl sm:text-3xl font-semibold font-mono text-zinc-950 dark:text-white tracking-tight mt-2 flex items-baseline gap-1.5">
              <span ref={totalDoneRef}>{metrics.totalDone}</span>
              <span className="text-zinc-400 text-sm font-normal">/ {tasks.length}</span>
            </div>
          </div>

          <div
            data-anim="stat-card"
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 sm:p-4 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span className="font-medium">Progress Sprint</span>
              <Activity className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />
            </div>
            <div ref={completionRateRef} className="text-2xl sm:text-3xl font-semibold font-mono text-zinc-950 dark:text-white tracking-tight mt-2 mb-2">
              {metrics.completionRate}%
            </div>
            <div className="w-full bg-zinc-200 dark:bg-zinc-800 h-1.5 rounded-full overflow-hidden">
              <div
                ref={progressBarRef}
                className="bg-zinc-900 dark:bg-zinc-100 h-full rounded-full transition-all duration-300"
                style={{ width: `${metrics.completionRate}%` }}
              ></div>
            </div>
          </div>
        </div>

        {/* WORKSPACE LAYOUT */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* LEFT 2 COLUMNS: Team Contribution & Task Management */}
          <div data-anim="content-grid" className="lg:col-span-2 space-y-5">
            {/* 1. KONTRIBUSI TIM (TABEL / GRAFIK) */}
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                    Kontribusi Tim
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-md border border-zinc-200 dark:border-zinc-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setTeamViewMode('table')}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                        teamViewMode === 'table'
                          ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      Tabel
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeamViewMode('chart')}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                        teamViewMode === 'chart'
                          ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      Grafik
                    </button>
                  </div>

                  {isTechLead && (
                    <button
                      onClick={(e) => {
                        engine.animateButtonPress(e.currentTarget);
                        setShowAddMemberModal(true);
                      }}
                      className="h-8 px-2.5 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 text-xs font-medium flex items-center gap-1 transition cursor-pointer touch-manipulation"
                      title="Tambah anggota kelompok (Khusus Tech Lead)"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Tambah</span>
                    </button>
                  )}
                </div>
              </div>

              {teamViewMode === 'chart' ? (
                <div className="p-3 sm:p-4">
                  <ContributionChart members={members} tasks={tasks} />
                </div>
              ) : (
              /* Table with Safe Horizontal Scroll & Clean Fit on Mobile */
              <div className="overflow-x-auto touch-scroll no-scrollbar" data-lenis-prevent>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 text-zinc-500 dark:text-zinc-400 text-[11px]">
                      <th className="py-2.5 px-2 sm:px-4 w-10 sm:w-14 text-center font-medium">#</th>
                      <th className="py-2.5 px-2 sm:px-4 font-medium">Developer</th>
                      <th className="py-2.5 px-2 sm:px-4 text-center font-medium">Commit</th>
                      <th className="py-2.5 px-2 sm:px-4 text-center font-medium">Tugas</th>
                      <th className="hidden md:table-cell py-2.5 px-4 text-right font-medium">
                        Status
                      </th>
                      {isTechLead && (
                        <th className="py-2.5 px-2 sm:px-4 text-right font-medium">
                          Aksi
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/60">
                    {members.map((member, index) => {
                      const isActive = member.total_commits > 0;
                      const isSelected = selectedAssignee?.toLowerCase() === member.github_username.toLowerCase();

                      return (
                        <tr
                          key={member.id}
                          onClick={() => {
                            setSelectedAssignee((prev) => (prev?.toLowerCase() === member.github_username.toLowerCase() ? null : member.github_username));
                            setCurrentPage(1);
                          }}
                          className={`hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition cursor-pointer ${isSelected
                              ? 'bg-blue-50/80 dark:bg-blue-950/30'
                              : ''
                            }`}
                          title={`Klik untuk memfilter kartu tugas @${member.github_username}`}
                        >
                          <td className="py-2.5 px-2 sm:px-4 text-center font-mono text-zinc-500 dark:text-zinc-400">
                            {index + 1}
                          </td>
                          <td className="py-2.5 px-2 sm:px-4">
                            <div className="flex items-center gap-2.5">
                              <AvatarWithFallback username={member.github_username} name={member.name} />
                              <div className="min-w-0">
                                <div className="font-medium text-zinc-950 dark:text-white flex items-center gap-1.5 flex-wrap">
                                  <span>{member.name}</span>
                                  {isTechLead ? (
                                    <select
                                      aria-label={`Ubah role ${member.github_username}`}
                                      value={member.role || 'member'}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => {
                                        e.stopPropagation();
                                        handleChangeMemberRole(
                                          member.github_username,
                                          e.target.value as 'lead' | 'member'
                                        );
                                      }}
                                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                                    >
                                      <option value="member">Member</option>
                                      <option value="lead">Tech Lead</option>
                                    </select>
                                  ) : member.role === 'lead' ? (
                                    <span className="text-[10px] bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 px-1.5 py-0.2 rounded font-mono font-medium">
                                      Lead
                                    </span>
                                  ) : null}
                                  {isSelected && (
                                    <span className="text-[10px] bg-blue-600 text-white px-1.5 py-0.2 rounded font-mono font-medium">
                                      Difilter
                                    </span>
                                  )}
                                </div>
                                <a
                                  href={`https://github.com/${member.github_username}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-[11px] font-mono text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white inline-flex items-center gap-1 transition"
                                >
                                  <span>@{member.github_username}</span>
                                  <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" />
                                </a>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 sm:px-4 text-center font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {member.total_commits}
                          </td>
                          <td className="py-2.5 px-2 sm:px-4 text-center font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                            {member.tasks_done}
                          </td>
                          <td className="hidden md:table-cell py-2.5 px-4 text-right">
                            {isActive ? (
                              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 text-xs font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                Aktif
                              </span>
                            ) : (
                              <span className="text-zinc-500 dark:text-zinc-400 text-xs">
                                Standby
                              </span>
                            )}
                          </td>
                          {isTechLead && (
                            <td className="py-2.5 px-2 sm:px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-0.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    engine.animateButtonPress(e.currentTarget);
                                    handleOpenEditMember(member);
                                  }}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                  title={`Edit anggota @${member.github_username}`}
                                  aria-label={`Edit anggota ${member.github_username}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={member.github_username.toLowerCase() === currentUser.toLowerCase()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    engine.animateButtonPress(e.currentTarget);
                                    handleDeleteMember(member);
                                  }}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                  title={
                                    member.github_username.toLowerCase() === currentUser.toLowerCase()
                                      ? 'Tidak dapat menghapus akun yang sedang aktif'
                                      : `Hapus anggota @${member.github_username}`
                                  }
                                  aria-label={`Hapus anggota ${member.github_username}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
            </section>

            {/* 2. DAFTAR TUGAS PROYEK */}
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {/* Table Top Toolbar */}
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                    Daftar Tugas
                  </h2>
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                    {totalResults}
                  </span>
                </div>

                {isTechLead && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        engine.animateButtonPress(e.currentTarget);
                        setShowAddTaskModal(true);
                      }}
                      className="h-8 px-3 rounded-md bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 active:scale-95 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer touch-manipulation"
                      title="Tambah tugas baru (Khusus Tech Lead)"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Table Controls: Search & Segmented Status Filters */}
              <div className="p-3.5 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                {/* Search Bar */}
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-zinc-400 dark:text-zinc-500 pointer-events-none" />
                  <input
                    id="task-search-input"
                    name="task_search_query"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Cari tugas..."
                    autoComplete="off"
                    aria-label="Cari tugas"
                    className="w-full h-9 pl-9 pr-8 rounded-md bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-200 placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-hidden focus:border-zinc-400 dark:focus:border-zinc-600 transition"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setCurrentPage(1);
                      }}
                      className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                      title="Hapus pencarian"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Status Filter Tabs */}
                <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-zinc-100 dark:bg-zinc-950 p-1 rounded-md border border-zinc-200 dark:border-zinc-800 text-xs shrink-0">
                  {(['ALL', 'In Progress', 'Done', 'To Do'] as const).map((tab) => {
                    const count = tab === 'ALL'
                      ? tasks.length
                      : tasks.filter((t) => t.status === tab).length;

                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={(e) => {
                          engine.animateButtonPress(e.currentTarget);
                          setStatusFilter(tab);
                          setCurrentPage(1);
                        }}
                        className={`px-2.5 py-1 rounded text-[11px] sm:text-xs font-medium transition cursor-pointer text-center truncate flex items-center justify-center gap-1 ${statusFilter === tab
                            ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-2xs font-semibold'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                          }`}
                      >
                        <span className="hidden sm:inline">{tab === 'ALL' ? 'Semua' : tab}</span>
                        <span className="sm:hidden">{tab === 'ALL' ? 'Semua' : tab === 'In Progress' ? 'Progress' : tab}</span>
                        <span className="text-[10px] font-mono opacity-70">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Developer Filter Notice */}
              {selectedAssignee && (
                <div className="px-3.5 sm:px-4 py-2 bg-blue-50/80 dark:bg-blue-950/25 border-b border-blue-200 dark:border-blue-900/40 flex items-center justify-between text-xs text-blue-900 dark:text-blue-300">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span>Menyaring tugas:</span>
                    <span className="font-mono font-bold bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800">
                      @{selectedAssignee}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAssignee(null);
                      setCurrentPage(1);
                    }}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-200 flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              )}

              {/* Table Data View */}
              <div className="overflow-x-auto touch-scroll no-scrollbar" data-lenis-prevent>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 text-zinc-500 dark:text-zinc-400 text-[11px]">
                      <th className="py-2.5 px-4 font-medium whitespace-nowrap">Kode</th>
                      <th className="py-2.5 px-3 font-medium">Judul</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Assignee</th>
                      <th className="py-2.5 px-3 text-center font-medium whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-4 text-right font-medium whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/60">
                    {paginatedTasks.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                          <div className="flex flex-col items-center justify-center gap-1.5">
                            <CheckSquare className="w-6 h-6 text-zinc-300 dark:text-zinc-600" />
                            <p className="font-medium text-zinc-700 dark:text-zinc-300">
                              Tidak ada tugas
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      paginatedTasks.map((task) => {
                        const isDone = task.status === 'Done';
                        const isInProgress = task.status === 'In Progress';
                        const isOwner = task.assignee.toLowerCase() === currentUser.toLowerCase();
                        const canManageTask = isOwner || isTechLead;

                        return (
                          <tr
                            key={task.id}
                            className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/30 transition group"
                          >
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="font-mono text-xs font-medium text-zinc-500 dark:text-zinc-400">
                                #{task.task_code}
                              </span>
                            </td>
                            <td className="py-3 px-3 min-w-40">
                              <div className="font-medium text-zinc-950 dark:text-white leading-snug">
                                {task.title}
                              </div>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <AvatarWithFallback
                                  username={task.assignee}
                                  name={task.assignee}
                                  className="w-5 h-5 rounded-full border border-zinc-200 dark:border-zinc-700 shrink-0"
                                />
                                <span className={`font-mono text-xs ${isOwner ? 'font-semibold text-zinc-900 dark:text-white' : 'text-zinc-600 dark:text-zinc-400'}`}>
                                  @{task.assignee}
                                </span>
                                {isOwner && (
                                  <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                                    • Anda
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              {canManageTask ? (
                                <div className="inline-flex items-center relative">
                                  <select
                                    id={`task-status-select-${task.id}`}
                                    name={`task_status_${task.id}`}
                                    value={task.status}
                                    disabled={updatingTaskId === task.id}
                                    onChange={(e) => {
                                      const newStatus = e.target.value as 'To Do' | 'In Progress' | 'Done';
                                      handleUpdateTaskStatus(task.id, newStatus);
                                    }}
                                    aria-label={`Ubah status tugas #${task.task_code}`}
                                    className={`appearance-none cursor-pointer text-[11px] font-medium pl-5 pr-6 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 transition focus:outline-hidden focus:border-zinc-400 disabled:opacity-60 ${isDone
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : isInProgress
                                          ? 'text-amber-700 dark:text-amber-400'
                                          : 'text-zinc-700 dark:text-zinc-300'
                                      }`}
                                  >
                                    <option value="To Do" className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">To Do</option>
                                    <option value="In Progress" className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">In Progress</option>
                                    <option value="Done" className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">Done</option>
                                  </select>
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full absolute left-2 pointer-events-none ${isDone
                                        ? 'bg-emerald-500'
                                        : isInProgress
                                          ? 'bg-amber-500'
                                          : 'bg-zinc-400'
                                      }`}
                                  />
                                  <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none text-zinc-400" />
                                </div>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${isDone
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : isInProgress
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-zinc-500 dark:text-zinc-400'
                                    }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${isDone ? 'bg-emerald-500' : isInProgress ? 'bg-amber-500' : 'bg-zinc-400'}`}
                                  />
                                  {task.status}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {canManageTask ? (
                                <div className="inline-flex items-center justify-end gap-0.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      engine.animateButtonPress(e.currentTarget);
                                      setEditingTask(task);
                                    }}
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                    title={`Edit tugas #${task.task_code}`}
                                    aria-label={`Edit tugas ${task.task_code}`}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      engine.animateButtonPress(e.currentTarget);
                                      handleDeleteTask(task.id);
                                    }}
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
                                    title={`Hapus tugas #${task.task_code}`}
                                    aria-label={`Hapus tugas ${task.task_code}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-zinc-300 dark:text-zinc-700 font-mono text-xs select-none">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              <div className="border-t border-zinc-200 dark:border-zinc-800 px-4 py-2.5 bg-zinc-50/50 dark:bg-zinc-900/50 flex items-center justify-between text-xs font-mono">
                {/* Result count */}
                <div className="text-zinc-500 dark:text-zinc-400 text-[11px]">
                  {totalResults === 0 ? (
                    <span>0 tugas</span>
                  ) : (
                    <span>
                      <strong className="text-zinc-900 dark:text-white font-semibold">{startIndex + 1}–{endIndex}</strong> dari <strong className="text-zinc-900 dark:text-white font-semibold">{totalResults}</strong> tugas
                    </span>
                  )}
                </div>

                {/* Per Page & Page Navigation Controls */}
                <div className="flex items-center gap-2">
                  <select
                    id="tasks-per-page"
                    name="tasks_per_page"
                    value={perPage}
                    onChange={(e) => {
                      setPerPage(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    aria-label="Tugas per halaman"
                    className="h-7 px-2 rounded-md bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 text-xs font-mono focus:outline-hidden cursor-pointer shadow-2xs"
                  >
                    <option value={5}>5 / hal</option>
                    <option value={10}>10 / hal</option>
                    <option value={25}>25 / hal</option>
                  </select>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={activePage <= 1}
                      onClick={() => setCurrentPage(Math.max(1, activePage - 1))}
                      className="h-7 w-7 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition active:scale-95 cursor-pointer shadow-2xs"
                      aria-label="Halaman sebelumnya"
                      title="Sebelumnya"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>

                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setCurrentPage(pageNum)}
                        className={`h-7 w-7 rounded-md text-xs font-mono font-medium flex items-center justify-center transition active:scale-95 cursor-pointer ${
                          activePage === pageNum
                            ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-bold shadow-2xs'
                            : 'bg-white hover:bg-zinc-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-400 border border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}

                    <button
                      type="button"
                      disabled={activePage >= totalPages}
                      onClick={() => setCurrentPage(Math.min(totalPages, activePage + 1))}
                      className="h-7 w-7 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition active:scale-95 cursor-pointer shadow-2xs"
                      aria-label="Halaman selanjutnya"
                      title="Selanjutnya"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* RIGHT 1 COLUMN: WEBHOOK STREAM & TERMINAL GIT */}
          <aside data-anim="content-grid" className="space-y-5 lg:self-start">
            {/* CARD 1: AKTIVITAS WEBHOOK */}
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden flex flex-col">
              {/* Header */}
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-zinc-50/70 dark:bg-zinc-900/50 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Activity className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                    Aktivitas Webhook
                  </h3>
                  <span className="text-[11px] font-mono px-1.5 py-0.2 rounded bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 shrink-0">
                    {filteredLogs.length}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span>Live</span>
                  </div>
                  {sessionLogs.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllLogsModal(true)}
                      className="p-1 rounded-md text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition cursor-pointer"
                      title="Buka riwayat log sesi lengkap"
                      aria-label="Buka riwayat log sesi lengkap"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Stream Search Bar (Scoped to Active Session) */}
              <div className="p-2.5 bg-zinc-50/50 dark:bg-zinc-900/40 border-b border-zinc-200 dark:border-zinc-800 space-y-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                  <input
                    id="stream-log-search"
                    name="stream_log_search"
                    type="text"
                    value={logSearchQuery}
                    onChange={(e) => {
                      setLogSearchQuery(e.target.value);
                      setVisibleLogCount(5);
                    }}
                    placeholder={`Cari log @${currentUser}...`}
                    autoComplete="off"
                    aria-label="Cari log stream"
                    className="w-full pl-8 pr-7 py-1.5 rounded-md bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 text-xs font-mono focus:outline-hidden focus:border-zinc-400 dark:focus:border-zinc-600 transition"
                  />
                  {logSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogSearchQuery('');
                        setVisibleLogCount(5);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-0.5 cursor-pointer"
                      title="Hapus pencarian stream"
                      aria-label="Hapus pencarian stream"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Streaming Output Body - Bounded only after expanding beyond 5 items */}
              <div
                ref={streamContainerRef}
                data-lenis-prevent
                className={`bg-white dark:bg-zinc-900 divide-y divide-zinc-100 dark:divide-zinc-800/60 ${
                  visibleLogCount > 5
                    ? 'max-h-115 overflow-y-auto touch-scroll overscroll-contain'
                    : ''
                }`}
              >
                {displayedLogs.length === 0 ? (
                  <div className="text-center py-10 px-4 text-zinc-400 dark:text-zinc-600 text-xs space-y-2">
                    <p>Belum ada aktivitas webhook untuk @{currentUser}.</p>
                    {logSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setLogSearchQuery('');
                          setVisibleLogCount(5);
                        }}
                        className="text-blue-600 dark:text-blue-400 underline cursor-pointer text-[11px]"
                      >
                        Reset filter
                      </button>
                    )}
                  </div>
                ) : (
                  displayedLogs.map((log, index) => (
                    <ActivityLogItem
                      key={log.id}
                      log={log}
                      compact
                      isExpanded={Boolean(expandedLogIds[log.id])}
                      onToggleExpand={() => toggleLogExpanded(log.id)}
                      itemRef={index === 0 ? topLogRef : undefined}
                    />
                  ))
                )}
              </div>

              {/* Progressive Disclosure Footer */}
              {(filteredLogs.length > 5 || visibleLogCount > 5) && (
                <div className="px-3 py-2 bg-zinc-50/80 dark:bg-[#0e121b] border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px] font-mono shrink-0">
                  <div className="flex items-center gap-1.5">
                    {remainingLogsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setVisibleLogCount((prev) => prev + 10)}
                        className="px-2.5 py-1 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 transition active:scale-95 cursor-pointer shadow-2xs"
                      >
                        Muat {Math.min(10, remainingLogsCount)} lagi
                      </button>
                    )}
                    {visibleLogCount > 5 && (
                      <button
                        type="button"
                        onClick={() => setVisibleLogCount(5)}
                        className="px-2 py-1 rounded-md text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 flex items-center gap-1 transition cursor-pointer"
                        title="Kembalikan ke 5 log terbaru"
                      >
                        <ChevronUp className="w-3 h-3" />
                        <span>Ringkas</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAllLogsModal(true)}
                    className="px-2 py-1 rounded-md text-zinc-600 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white hover:bg-zinc-200/60 dark:hover:bg-zinc-800 flex items-center gap-1 transition cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Semua ({filteredLogs.length})</span>
                  </button>
                </div>
              )}
            </section>
          </aside>
        </div>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-zinc-200 dark:border-zinc-800 py-5 px-4 sm:px-6 lg:px-8 text-center text-xs text-zinc-500 dark:text-zinc-400 bg-white dark:bg-zinc-950 shrink-0">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 font-mono text-[11px]">
          <div>
            SI-PATIR v2.0.0 • Monitoring Tugas Real-Time
          </div>
          <div className="text-zinc-400 dark:text-zinc-500">
            Deni • Rafli • Fatir • Fajri
          </div>
        </div>
      </footer>

      {/* MODAL TAMBAH TUGAS NYATA */}
      {showAddTaskModal && (
        <div
          ref={modalTaskBackdropRef}
          data-lenis-prevent
          onWheel={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-none flex items-center justify-center p-3 sm:p-4 overscroll-contain"
        >
          <div
            ref={modalTaskRef}
            data-lenis-prevent
            className="bg-white dark:bg-[#11141e] border border-zinc-200 dark:border-zinc-800 rounded-lg p-5 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto touch-scroll overscroll-contain"
          >
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">Tambah Tugas</h3>
              <button
                onClick={() => setShowAddTaskModal(false)}
                className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-white active:scale-95 transition cursor-pointer touch-manipulation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="space-y-3.5 mt-4 text-xs">
              <div>
                <label htmlFor="new-task-code" className="block text-zinc-600 dark:text-zinc-400 mb-1">
                  Kode Tugas (contoh: TASK-01)
                </label>
                <input
                  id="new-task-code"
                  name="new_task_code"
                  type="text"
                  required
                  placeholder="TASK-01"
                  value={newTaskCode}
                  onChange={(e) => setNewTaskCode(e.target.value)}
                  autoComplete="off"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white font-mono text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
              <div>
                <label htmlFor="new-task-title" className="block text-zinc-600 dark:text-zinc-400 mb-1">Judul</label>
                <input
                  id="new-task-title"
                  name="new_task_title"
                  type="text"
                  required
                  placeholder="Judul tugas..."
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  autoComplete="off"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
              <div>
                <label htmlFor="new-task-assignee" className="block text-zinc-600 dark:text-zinc-400 mb-1">Assignee</label>
                <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                  {members.map((m) => (
                    <button
                      key={m.github_username}
                      type="button"
                      onClick={() => setNewTaskAssignee(m.github_username)}
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-md border transition cursor-pointer active:scale-95 touch-manipulation ${newTaskAssignee === m.github_username
                          ? 'bg-blue-600 text-white border-blue-600 font-bold'
                          : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400'
                        }`}
                    >
                      @{m.github_username}
                    </button>
                  ))}
                </div>
                <input
                  id="new-task-assignee"
                  name="new_task_assignee"
                  type="text"
                  placeholder="denoyey"
                  value={newTaskAssignee}
                  onChange={(e) => setNewTaskAssignee(e.target.value)}
                  autoComplete="username"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white font-mono text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
              <div>
                <label htmlFor="new-task-status" className="block text-zinc-600 dark:text-zinc-400 mb-1">Status</label>
                <select
                  id="new-task-status"
                  name="new_task_status"
                  value={newTaskStatus}
                  onChange={(e: any) => setNewTaskStatus(e.target.value)}
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                >
                  <option value="In Progress">In Progress</option>
                  <option value="To Do">To Do</option>
                  <option value="Done">Done</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddTaskModal(false)}
                  className="h-9 px-3.5 rounded-md bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white active:scale-95 transition cursor-pointer touch-manipulation text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-md bg-emerald-600 text-white font-semibold hover:bg-emerald-500 active:bg-emerald-700 active:scale-95 transition cursor-pointer touch-manipulation text-xs shadow-xs"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH ANGGOTA KELOMPOK NYATA */}
      {showAddMemberModal && (
        <div
          ref={modalMemberBackdropRef}
          data-lenis-prevent
          onWheel={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-none flex items-center justify-center p-3 sm:p-4 overscroll-contain"
        >
          <div
            ref={modalMemberRef}
            data-lenis-prevent
            className="bg-white dark:bg-[#11141e] border border-zinc-200 dark:border-zinc-800 rounded-lg p-5 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto touch-scroll overscroll-contain"
          >
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">Tambah Anggota</h3>
              <button
                onClick={() => setShowAddMemberModal(false)}
                className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-white active:scale-95 transition cursor-pointer touch-manipulation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateMember} className="space-y-3.5 mt-4 text-xs">
              <div>
                <label htmlFor="new-member-name" className="block text-zinc-600 dark:text-zinc-400 mb-1">Nama</label>
                <input
                  id="new-member-name"
                  name="member_name"
                  type="text"
                  required
                  placeholder="Dennis Pratama"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  autoComplete="name"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
              <div>
                <label htmlFor="new-member-username" className="block text-zinc-600 dark:text-zinc-400 mb-1">Username GitHub</label>
                <input
                  id="new-member-username"
                  name="member_github_username"
                  type="text"
                  required
                  placeholder="denoyey"
                  value={newMemberUsername}
                  onChange={(e) => setNewMemberUsername(e.target.value)}
                  autoComplete="username"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white font-mono text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-member-role" className="block text-zinc-600 dark:text-zinc-400 mb-1">Role</label>
                  <select
                    id="new-member-role"
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value as 'lead' | 'member')}
                    className="w-full h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition cursor-pointer"
                  >
                    <option value="member">Member</option>
                    <option value="lead">Tech Lead</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="new-member-password" className="block text-zinc-600 dark:text-zinc-400 mb-1">Password Login</label>
                  <input
                    id="new-member-password"
                    type="password"
                    placeholder="Default: sipatir123"
                    value={newMemberPassword}
                    onChange={(e) => setNewMemberPassword(e.target.value)}
                    autoComplete="new-password"
                    className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddMemberModal(false)}
                  className="h-9 px-3.5 rounded-md bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white active:scale-95 transition cursor-pointer touch-manipulation text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-md bg-blue-600 text-white font-semibold hover:bg-blue-500 active:bg-blue-700 active:scale-95 transition cursor-pointer touch-manipulation text-xs shadow-xs"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT ANGGOTA TIM (KHUSUS TECH LEAD) */}
      {editingMember && (
        <div
          data-lenis-prevent
          onWheel={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-none flex items-center justify-center p-3 sm:p-4 overscroll-contain animate-in fade-in duration-150"
        >
          <div
            data-lenis-prevent
            className="bg-white dark:bg-[#111521] border border-zinc-200 dark:border-zinc-800 rounded-lg p-5 w-full max-w-md shadow-2xl overflow-y-auto max-h-[90vh] touch-scroll overscroll-contain"
          >
            <div className="flex items-start justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                  Edit Anggota Tim
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 font-mono">
                  @{editingMember.github_username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-white p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                aria-label="Tutup modal edit anggota"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditMember} className="space-y-3.5 mt-4 text-xs">
              <div>
                <label htmlFor="edit-member-name" className="block text-zinc-600 dark:text-zinc-400 mb-1">
                  Nama
                </label>
                <input
                  id="edit-member-name"
                  type="text"
                  required
                  value={editMemberName}
                  onChange={(e) => setEditMemberName(e.target.value)}
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
              <div>
                <label htmlFor="edit-member-username" className="block text-zinc-600 dark:text-zinc-400 mb-1">
                  Username GitHub
                </label>
                <input
                  id="edit-member-username"
                  type="text"
                  required
                  value={editMemberUsername}
                  onChange={(e) => setEditMemberUsername(e.target.value)}
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white font-mono text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-member-role" className="block text-zinc-600 dark:text-zinc-400 mb-1">
                    Role
                  </label>
                  <select
                    id="edit-member-role"
                    value={editMemberRole}
                    onChange={(e) => setEditMemberRole(e.target.value as 'lead' | 'member')}
                    className="w-full h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition cursor-pointer"
                  >
                    <option value="member">Member</option>
                    <option value="lead">Tech Lead</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-member-password" className="block text-zinc-600 dark:text-zinc-400 mb-1">
                    Password Baru (Opsional)
                  </label>
                  <input
                    id="edit-member-password"
                    type="password"
                    placeholder="Kosongkan jika tetap"
                    value={editMemberPassword}
                    onChange={(e) => setEditMemberPassword(e.target.value)}
                    autoComplete="new-password"
                    className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-md text-zinc-900 dark:text-white text-base sm:text-xs focus:outline-hidden focus:border-blue-500 transition"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="h-9 px-3.5 rounded-md bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white active:scale-95 transition cursor-pointer touch-manipulation text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-md bg-blue-600 text-white font-semibold hover:bg-blue-500 active:bg-blue-700 active:scale-95 transition cursor-pointer touch-manipulation text-xs shadow-xs"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REUSABLE CUSTOM CONFIRM DIALOG */}
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        description={confirmDialog.description}
        confirmText={confirmDialog.confirmText}
        cancelText={confirmDialog.cancelText}
        variant={confirmDialog.variant}
        isLoading={confirmDialog.isLoading}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* INTERACTIVE REST API EXPLORER & WEBHOOK MODAL */}
      <ApiExplorerModal
        isOpen={showApiModal}
        onClose={() => setShowApiModal(false)}
      />

      {/* INTERACTIVE EDIT TASK MODAL (Point 2.7) */}
      <EditTaskModal
        isOpen={!!editingTask}
        task={editingTask}
        members={members}
        onClose={() => setEditingTask(null)}
        onSave={handleSaveEditTask}
      />

      {/* DYNAMIC PROJECT CONFIG & MULTI-REPO MODAL */}
      <ProjectConfigModal
        isOpen={showProjectModal}
        projects={projects}
        activeProject={activeProject}
        onClose={() => setShowProjectModal(false)}
        onRefresh={refreshData}
        onShowToast={handleShowToast}
      />

      {/* FULL WEBHOOK ACTIVITY HISTORY MODAL */}
      <ActivityLogsModal
        isOpen={showAllLogsModal}
        logs={sessionLogs}
        authors={[currentUser]}
        initialSearchQuery={logSearchQuery}
        initialAuthorFilter="ALL"
        onClose={() => setShowAllLogsModal(false)}
      />

      {/* MODAL AKUN & LOGOUT */}
      {showSwitchUserModal && (
        <div
          data-lenis-prevent
          onWheel={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-none flex items-center justify-center p-3 sm:p-4 overscroll-contain animate-in fade-in duration-150"
        >
          <div
            data-lenis-prevent
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-5 w-full max-w-sm shadow-xl"
          >
            <div className="flex items-start justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Akun Terautentikasi
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Sesi aktif dilindungi token HS256
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSwitchUserModal(false)}
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer touch-manipulation"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 p-3 rounded-md bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex items-center gap-3">
              <AvatarWithFallback
                username={currentUser}
                name={authUser.name}
                className="w-10 h-10 rounded-full border border-zinc-200 dark:border-zinc-700 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                  <span>{authUser.name}</span>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                    {isTechLead ? 'Tech Lead' : 'Anggota'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                  @{currentUser}
                </div>
              </div>
            </div>

            <p className="mt-3 text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {isTechLead
                ? 'Anda memiliki akses penuh untuk mengelola anggota tim, tugas, dan konfigurasi proyek.'
                : 'Anda hanya dapat mengirim commit dan mengubah status tugas milik Anda sendiri.'}
            </p>

            <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSwitchUserModal(false)}
                className="h-8 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="h-8 px-3 rounded-md bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout / Ganti Akun</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

