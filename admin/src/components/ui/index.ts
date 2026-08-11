/**
 * Barrel for the shared UI kit. Additive — the existing deep imports
 * (`from '../components/ui/Button'`) keep working unchanged.
 */
export { Button } from './Button';
export { Badge } from './Badge';
export { Spinner } from './Spinner';
export { EmptyState, Empty } from './EmptyState';
export { ConfirmDialog } from './ConfirmDialog';
export { ToastContainer } from './Toast';
export { ErrorBoundary } from './ErrorBoundary';
export { Card, KPI } from './Card';
export { SaveBar } from './SaveBar';
export { Drawer, Modal } from './Overlay';
export { Switch, Chip, SearchInput, Field, Tabs, Breadcrumbs, TableCard } from './Controls';
export { StatusDot, StatusBadge, Bar } from './Status';
export { STATUS_LABEL, STATUS_BADGE, statusLabel, statusBadge } from '../../lib/status';
