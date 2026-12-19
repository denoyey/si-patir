import { useLayoutEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ExternalLink,
  GitBranch,
  ShieldCheck,
} from 'lucide-react';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { useLenisScroll } from '../services/scroll/hooks/useLenisScroll';

const TEAM_MEMBERS = [
  {
    name: 'Deni',
    role: 'Lead & Backend API',
    username: 'denoyey',
    avatar: 'https://github.com/denoyey.png?size=160',
    description: 'Arsitektur REST API v1, verifikasi HMAC SHA-256, dan isolasi multi-proyek.',
  },
  {
    name: 'Rafli',
    role: 'Frontend & UI',
    username: 'muhamadrafli16',
    avatar: 'https://github.com/muhamadrafli16.png?size=160',
    description: 'Antarmuka dashboard React, tabel tugas, dan tampilan analitik kontribusi.',
  },
  {
    name: 'Fatir',
    role: 'Database & Integrations',
    username: 'Patirparkerr',
    avatar: 'https://github.com/Patirparkerr.png?size=160',
    description: 'Skema MySQL, Task State Engine, serta integrasi notifikasi Discord Webhook.',
  },
  {
    name: 'Fajri',
    role: 'QA & Security Testing',
    username: 'AATTTRAWRRR',
    avatar: 'https://github.com/AATTTRAWRRR.png?size=160',
    description: 'Pengujian Vitest, rate limiting, dan dokumentasi lab keamanan.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Push Commit dari Terminal',
    description: 'Developer melakukan commit dan push ke repositori GitHub dengan kode tugas seperti [done #TASK-02].',
  },
  {
    step: '02',
    title: 'Verifikasi Webhook & Update MySQL',
    description: 'Backend memvalidasi signature HMAC SHA-256, mencatat aktivitas, dan memperbarui status tugas di database.',
  },
  {
    step: '03',
    title: 'Update Dashboard & Discord',
    description: 'Dashboard diperbarui secara real-time via WebSocket dan notifikasi ringkas dikirim ke kanal Discord tim.',
  },
];

const CURRENT_YEAR = new Date().getFullYear();

export function LandingPage() {
  const { scrollTo, engine } = useLenisScroll();

  useLayoutEffect(() => {
    if (!window.location.hash) {
      engine.resetToTop();
    }
  }, [engine]);

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, targetId: string) => {
    e.preventDefault();
    scrollTo(targetId, { offset: -72, duration: 1.0 });
    window.history.pushState(null, '', targetId);
  };

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-sans">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm pt-[env(safe-area-inset-top,0px)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2 shrink-0">
            <span className="font-bold text-base tracking-tight text-zinc-950 dark:text-white">
              SI-PATIR
            </span>
            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800">
              v2.0
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-zinc-600 dark:text-zinc-400">
            <a
              href="#alur"
              onClick={(e) => handleNavClick(e, '#alur')}
              className="hover:text-zinc-950 dark:hover:text-white transition"
            >
              Alur Kerja
            </a>
            <a
              href="#tim"
              onClick={(e) => handleNavClick(e, '#tim')}
              className="hover:text-zinc-950 dark:hover:text-white transition"
            >
              Tim
            </a>
            <Link
              to="/docs"
              className="hover:text-zinc-950 dark:hover:text-white transition"
            >
              Docs
            </Link>
            <a
              href="https://github.com/denoyey/si-patir"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-zinc-950 dark:hover:text-white transition"
            >
              <span>GitHub</span>
              <ExternalLink className="w-3 h-3 opacity-60" />
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeSwitcher />
            <Link
              to="/dashboard"
              className="h-8.5 px-3.5 rounded-md bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <span>Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-6">
            <div className="max-w-2xl space-y-4">
              <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                Monitoring Tugas &amp; Aktivitas GitHub
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-950 dark:text-white leading-tight">
                Pantau commit GitHub dan progres tugas tim dalam satu dashboard.
              </h1>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                SI-PATIR menghubungkan webhook GitHub, basis data MySQL, dan notifikasi Discord
                untuk mencatat aktivitas commit dan memperbarui status tugas secara otomatis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/dashboard"
                className="h-10 px-5 rounded-md bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-2 transition"
              >
                <span>Buka Dashboard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>

              <Link
                to="/docs"
                className="h-10 px-4 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-2 transition"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                <span>Dokumentasi API</span>
              </Link>

              <a
                href="https://github.com/denoyey/si-patir"
                target="_blank"
                rel="noreferrer"
                className="h-10 px-4 rounded-md bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-2 transition"
              >
                <GitBranch className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                <span>GitHub</span>
              </a>
            </div>

            <div className="pt-2">
              <div className="inline-block max-w-full px-3.5 py-2 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono text-xs text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                $ git commit -m &quot;Fix auth endpoint [done #TASK-02]&quot;
              </div>
            </div>
          </div>
        </section>

        {/* Workflow */}
        <section id="alur" className="border-b border-zinc-200 dark:border-zinc-800 py-12 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-zinc-950 dark:text-white">
                Alur Kerja Sistem
              </h2>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Ringkasan proses dari push repositori hingga pembaruan status tugas.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {WORKFLOW_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-5 space-y-2"
                >
                  <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                    {item.step}
                  </span>
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Team */}
        <section id="tim" className="py-12 sm:py-16">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-zinc-950 dark:text-white">
                Tim Pengembang
              </h2>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Kontributor utama pengembangan dan pemeliharaan SI-PATIR.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {TEAM_MEMBERS.map((member) => (
                <div
                  key={member.username}
                  className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-4 space-y-3"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={member.avatar}
                      alt={member.name}
                      className="w-10 h-10 rounded-md object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
                      loading="lazy"
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                        {member.name}
                      </h3>
                      <a
                        href={`https://github.com/${member.username}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-mono text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white inline-flex items-center gap-1 transition"
                      >
                        <span className="truncate">@{member.username}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
                      </a>
                    </div>
                  </div>

                  <div className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                    {member.role}
                  </div>

                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {member.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 py-6 pb-20 sm:pb-6 text-xs text-zinc-500 dark:text-zinc-400 safe-bottom">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <span>&copy; {CURRENT_YEAR} SI-PATIR — Deni, Rafli, Fatir, Fajri</span>
          <div className="flex items-center gap-4">
            <Link to="/dashboard" className="hover:text-zinc-950 dark:hover:text-white transition">
              Dashboard
            </Link>
            <Link to="/docs" className="hover:text-zinc-950 dark:hover:text-white transition">
              Docs
            </Link>
            <a
              href="https://github.com/denoyey/si-patir"
              target="_blank"
              rel="noreferrer"
              className="hover:text-zinc-950 dark:hover:text-white transition"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
