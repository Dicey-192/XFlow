import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useXFlow } from '../../context/XFlowContext';
import { BillingMode, Project } from '../../types/xflow';
import { convertFromGbp, convertToGbp, CURRENCY_META } from '../../utils/formatters';

interface ProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingProject: Project | null;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  isOpen,
  onClose,
  editingProject,
}) => {
  const { settings, addProject, updateProject } = useXFlow();
  const currency = settings.rates.currency;
  const currencyMeta = CURRENCY_META[currency];

  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [billingMode, setBillingMode] = useState<BillingMode>('hourly');
  const [hourlyRateDisplay, setHourlyRateDisplay] = useState(110);
  const [fixedPriceDisplay, setFixedPriceDisplay] = useState(450);
  const [billable, setBillable] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    if (editingProject) {
      setName(editingProject.name);
      setClient(editingProject.client);
      setBillingMode(editingProject.billingMode);
      setHourlyRateDisplay(Math.round(convertFromGbp(editingProject.hourlyRate, currency)));
      setFixedPriceDisplay(Math.round(convertFromGbp(editingProject.fixedPrice, currency)));
      setBillable(editingProject.billable);
    } else {
      setName('');
      setClient('');
      setBillingMode('hourly');
      setHourlyRateDisplay(
        Math.round(convertFromGbp(settings.rates.defaultHourlyRate, currency))
      );
      setFixedPriceDisplay(
        Math.round(convertFromGbp(settings.rates.defaultFixedPrice, currency))
      );
      setBillable(settings.earnings.billableByDefault);
    }
  }, [isOpen, editingProject, currency, settings.rates, settings.earnings.billableByDefault]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const cleanHourlyGbp = billable
      ? Math.max(0, convertToGbp(Number(hourlyRateDisplay) || 0, currency))
      : 0;
    const cleanFixedGbp = billable
      ? Math.max(0, convertToGbp(Number(fixedPriceDisplay) || 0, currency))
      : 0;

    if (editingProject) {
      updateProject(editingProject.id, {
        name: name.trim(),
        client: client.trim() || 'Personal',
        billingMode,
        hourlyRate: Math.round(cleanHourlyGbp * 100) / 100,
        fixedPrice: Math.round(cleanFixedGbp * 100) / 100,
        billable,
      });
    } else {
      addProject({
        name: name.trim(),
        client: client.trim() || 'Personal',
        billingMode,
        hourlyRate: Math.round(cleanHourlyGbp * 100) / 100,
        fixedPrice: Math.round(cleanFixedGbp * 100) / 100,
        billable,
      });
    }
    onClose();
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-modal-title"
    >
      <div className="animate-modal-in glass-panel w-full max-w-md rounded-t-3xl sm:rounded-3xl p-6 sm:p-7">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <h2 id="project-modal-title" className="text-xl font-semibold text-white">
            {editingProject ? 'Edit Client / Project' : 'New Client / Project'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#A1A1AA] transition-all duration-150 hover:bg-white/10 hover:text-white active:scale-[0.94]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="proj-name" className="block text-sm font-medium text-white">
              Project Name
            </label>
            <input
              id="proj-name"
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Brand Redesign"
              className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white placeholder-[#71717A] outline-none focus:border-white"
            />
          </div>

          <div>
            <label htmlFor="proj-client" className="block text-sm font-medium text-white">
              Client
            </label>
            <input
              id="proj-client"
              type="text"
              value={client}
              onChange={(e) => setClient(e.target.value)}
              placeholder="e.g. Acme Ltd"
              className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white placeholder-[#71717A] outline-none focus:border-white"
            />
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3.5">
            <div>
              <p className="text-sm font-medium text-white">Paid Work</p>
              <p className="text-xs text-[#A1A1AA]">Track earnings for this project</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={billable}
              onClick={() => setBillable((v) => !v)}
              className={`relative h-7 w-12 rounded-full transition-colors duration-200 ${
                billable ? 'bg-white' : 'bg-[#27272A]'
              }`}
            >
              <span
                className={`block h-5 w-5 rounded-full transition-transform duration-200 ${
                  billable ? 'translate-x-6 bg-[#09090B]' : 'translate-x-1 bg-white'
                }`}
              />
            </button>
          </div>

          {billable && (
            <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4">
              <div>
                <span className="block text-xs font-medium text-[#A1A1AA]">
                  Default Billing Mode
                </span>
                <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#09090B]/80 p-1">
                  {(['hourly', 'fixed'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setBillingMode(mode)}
                      className={`min-h-[38px] rounded-lg text-sm font-medium transition-all duration-150 ${
                        billingMode === mode
                          ? 'bg-white text-[#09090B]'
                          : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {mode === 'hourly' ? 'Hourly Rate' : 'Fixed Price'}
                    </button>
                  ))}
                </div>
              </div>

              {billingMode === 'hourly' ? (
                <div>
                  <label htmlFor="proj-rate" className="block text-sm font-medium text-white">
                    Hourly Rate ({currencyMeta.code} {currencyMeta.symbol})
                  </label>
                  <input
                    id="proj-rate"
                    type="number"
                    min={0}
                    step={5}
                    value={hourlyRateDisplay}
                    onChange={(e) => setHourlyRateDisplay(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-4 py-2.5 font-mono text-base text-white outline-none focus:border-white"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="proj-fixed" className="block text-sm font-medium text-white">
                    Default Fixed Price ({currencyMeta.code} {currencyMeta.symbol})
                  </label>
                  <input
                    id="proj-fixed"
                    type="number"
                    min={0}
                    step={10}
                    value={fixedPriceDisplay}
                    onChange={(e) => setFixedPriceDisplay(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-4 py-2.5 font-mono text-base text-white outline-none focus:border-white"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-white/10 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-2xl border border-white/15 px-5 py-2 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-white active:scale-[0.97]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-2xl bg-white px-5 py-2 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 active:scale-[0.97]"
            >
              {editingProject ? 'Save Project' : 'Add Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
