import { useState } from 'react';
import { useToastStore } from '../../stores/toast';
import { useAgentHealth } from '../../hooks/useAgentHealth';
import { sendAgentCommand } from '../../lib/agentApi';
import { HealthGauges } from './HealthGauges';
import { ScreenshotViewer } from './ScreenshotViewer';
import { Spinner } from '../ui/Spinner';
import {
  RotateCcw,
  Power,
  PowerOff,
  RefreshCw,
  Terminal,
  Cpu,
} from 'lucide-react';

interface AgentTabProps {
  deviceId: string;
  onOpenCommandDialog?: () => void;
}

interface QuickAction {
  label: string;
  command: string;
  icon: React.ComponentType<{ className?: string }>;
  variant: 'default' | 'danger';
  confirm?: string;
}

const QUICK_ACTIONS: QuickAction[] = [
  { label: 'Restart Browser', command: 'kiosk:restart', icon: RotateCcw, variant: 'default' },
  { label: 'Restart Agent', command: 'restart-agent', icon: RefreshCw, variant: 'default' },
  { label: 'Reboot', command: 'system:reboot', icon: Power, variant: 'danger', confirm: 'Reboot this device?' },
  { label: 'Shutdown', command: 'system:shutdown', icon: PowerOff, variant: 'danger', confirm: 'Shut down this device?' },
];

export function AgentTab({ deviceId, onOpenCommandDialog }: AgentTabProps) {
  const { agentInfo, isLoading } = useAgentHealth(deviceId);
  const addToast = useToastStore((s) => s.addToast);
  const [runningCmd, setRunningCmd] = useState<string | null>(null);

  const handleQuickAction = async (action: QuickAction) => {
    if (action.confirm && !window.confirm(action.confirm)) return;

    setRunningCmd(action.command);
    try {
      await sendAgentCommand(deviceId, action.command);
      addToast('success', `${action.label} command sent`);
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : `${action.label} failed`);
    } finally {
      setRunningCmd(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner size="lg" className="text-surface-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Agent status bar */}
      <div className="border border-surface-200 rounded-lg bg-white px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Cpu className="h-4 w-4 text-surface-400" />
          <div>
            <div className="text-[13px] font-medium text-surface-900 flex items-center gap-2">
              Agent
              {agentInfo?.agent_connected ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-surface-500 bg-surface-100 px-1.5 py-0.5 rounded font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-surface-300" />
                  Disconnected
                </span>
              )}
            </div>
            {agentInfo?.agent_version && (
              <div className="text-[11px] text-surface-400 mt-0.5">
                v{agentInfo.agent_version}
              </div>
            )}
          </div>
        </div>

        {onOpenCommandDialog && (
          <button
            onClick={onOpenCommandDialog}
            className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-surface-300 bg-white text-[12px] font-medium text-surface-700 hover:bg-surface-50 transition-colors"
          >
            <Terminal className="h-3.5 w-3.5" />
            Send Command
          </button>
        )}
      </div>

      {/* Health gauges */}
      <div className="border border-surface-200 rounded-lg bg-white p-4">
        <h3 className="text-xs font-medium text-surface-500 uppercase tracking-wider mb-3">
          System Health
        </h3>
        <HealthGauges health={agentInfo?.last_health || null} />
      </div>

      {/* Quick actions */}
      <div className="border border-surface-200 rounded-lg bg-white p-4">
        <h3 className="text-xs font-medium text-surface-500 uppercase tracking-wider mb-3">
          Quick Actions
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            const isRunning = runningCmd === action.command;
            return (
              <button
                key={action.command}
                onClick={() => handleQuickAction(action)}
                disabled={isRunning || !agentInfo?.agent_connected}
                className={`h-9 px-3 inline-flex items-center justify-center gap-2 rounded-md text-[12px] font-medium transition-colors disabled:opacity-50 ${
                  action.variant === 'danger'
                    ? 'border border-red-200 text-red-700 hover:bg-red-50'
                    : 'border border-surface-200 text-surface-700 hover:bg-surface-50'
                }`}
              >
                {isRunning ? (
                  <Spinner size="sm" />
                ) : (
                  <Icon className="h-3.5 w-3.5" />
                )}
                {action.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Screenshots */}
      <div className="border border-surface-200 rounded-lg bg-white p-4">
        <ScreenshotViewer deviceId={deviceId} />
      </div>
    </div>
  );
}
