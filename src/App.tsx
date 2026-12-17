import React, { useCallback, useState } from 'react';
import { CalendarDays, LayoutGrid, Plus, Settings, TrendingUp, X } from 'lucide-react';
import { SignedOutGate } from './components/SignedOutGate';
import { CalendarConfirmModal } from './components/modals/CalendarConfirmModal';
import { TimeBlockModal } from './components/modals/TimeBlockModal';
import { XFlowProvider, useXFlow } from './context/XFlowContext';
import { DashboardPage } from './pages/DashboardPage';
import { DetailsPage } from './pages/DetailsPage';
import { EarningsPage } from './pages/EarningsPage';
import { SettingsPage, SettingsSectionId } from './pages/SettingsPage';
import { AppPage, TimeBlock } from './types/xflow';

const PAGE_ORDER: AppPage[] = ['details', 'dashboard', 'earnings', 'settings'];

const NAV_ITEMS: Array<{
  id: AppPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'details', label: 'Details', icon: CalendarDays },
  { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
  { id: 'earnings', label: 'Earnings', icon: TrendingUp },
  { id: 'settings', label: 'Settings', icon: Settings },
];

type BlockModalDefaults = {
  date?: string;
  startHour?: number;
  endHour?: number;
  projectId?: string;
  recurring?: boolean;
};

const AppShell: React.FC = () => {
  const { isCheckingAuth, needsAuthGate, toastMessage, dismissToast } = useXFlow();

  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [slideDir, setSlideDir] = useState<'left' | 'right' | 'none'>('none');
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId | undefined>(undefined);

  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<TimeBlock | null>(null);
  const [modalDefaults, setModalDefaults] = useState<BlockModalDefaults>({});

  const navigateTo = useCallback(
    (nextPage: AppPage, section?: SettingsSectionId) => {
      if (section) setSettingsSection(section);
      if (nextPage === activePage) return;
      const currentIdx = PAGE_ORDER.indexOf(activePage);
      const nextIdx = PAGE_ORDER.indexOf(nextPage);
      setSlideDir(nextIdx > currentIdx ? 'right' : 'left');
      setActivePage(nextPage);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activePage]
  );

  const openNewBlock = useCallback((defaults?: BlockModalDefaults) => {
    setEditingBlock(null);
    setModalDefaults(defaults ?? {});
    setBlockModalOpen(true);
  }, []);

  const openEditBlock = useCallback((block: TimeBlock) => {
    setEditingBlock(block);
    setModalDefaults({});
    setBlockModalOpen(true);
  }, []);

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] text-white">
        <span className="animate-pulse text-xl font-semibold tracking-tight text-white">
          xflow
        </span>
      </div>
    );
  }

  if (needsAuthGate) {
    return <SignedOutGate />;
  }

  const transitionClass =
    slideDir === 'right'
      ? 'animate-slide-right'
      : slideDir === 'left'
      ? 'animate-slide-left'
      : 'animate-fade-up';

  return (
    <div className="relative min-h-screen bg-[#09090B] text-white selection:bg-white/20 selection:text-white">
      {/* Subtle monochrome ambient depth for glassmorphism */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 h-[440px] w-[720px] -translate-x-1/2 rounded-full bg-white/[0.045] blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 h-[320px] w-[480px] rounded-full bg-white/[0.025] blur-[120px]" />
      </div>

      {/* Top 3-Zone Frosted Glass Header */}
      <header className="glass-bar sticky top-0 z-30 border-b border-white/10">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            className="text-xl font-semibold tracking-tight text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-80 active:scale-[0.97]"
          >
            xflow
          </button>

          {/* Desktop Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden sm:flex items-center rounded-2xl border border-white/10 bg-white/[0.04] p-1 backdrop-blur-md"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.96] ${
                    active ? 'bg-white text-[#09090B] shadow-sm' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => openNewBlock()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-[#09090B] whitespace-nowrap shrink-0 transition-all duration-150 hover:bg-white/90 active:scale-[0.96]"
          >
            <Plus className="h-4 w-4" />
            New Block
          </button>
        </div>
      </header>

      {/* Main Content with Directional Page Transitions */}
      <main className="relative z-10 mx-auto max-w-4xl px-4 pt-6 pb-28 sm:px-6 sm:pt-8 sm:pb-14">
        <div key={activePage} className={transitionClass}>
          {activePage === 'dashboard' && (
            <DashboardPage onOpenNewBlock={openNewBlock} onEditBlock={openEditBlock} />
          )}
          {activePage === 'details' && (
            <DetailsPage onOpenNewBlock={openNewBlock} onEditBlock={openEditBlock} />
          )}
          {activePage === 'earnings' && <EarningsPage />}
          {activePage === 'settings' && (
            <SettingsPage
              initialSection={settingsSection}
              onBack={() => navigateTo('dashboard')}
              onOpenRecurringForProject={(projectId) =>
                openNewBlock({ projectId, recurring: true })
              }
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom 4-Tab Frosted Glass Bar */}
      <nav
        aria-label="Mobile navigation"
        className="glass-bar fixed inset-x-0 bottom-0 z-30 border-t border-white/10 px-2 py-2 sm:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-all duration-200 active:scale-[0.95] ${
                  active ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <TimeBlockModal
        isOpen={blockModalOpen}
        onClose={() => setBlockModalOpen(false)}
        editingBlock={editingBlock}
        defaultDate={modalDefaults.date}
        defaultStartHour={modalDefaults.startHour}
        defaultEndHour={modalDefaults.endHour}
        defaultProjectId={modalDefaults.projectId}
        defaultRecurring={modalDefaults.recurring}
      />

      <CalendarConfirmModal />

      {/* Monochrome Glass Toast */}
      {toastMessage && (
        <div
          role="status"
          className="animate-fade-up glass-panel fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium text-white shadow-2xl sm:bottom-6"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss message"
            className="text-[#A1A1AA] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export function App() {
  return (
    <XFlowProvider>
      <AppShell />
    </XFlowProvider>
  );
}

export default App;
