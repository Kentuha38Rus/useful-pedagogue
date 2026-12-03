import React from 'react';
import PhosphorIcon from '../../components/common/PhosphorIcon';

export const STATUS_META = {
  planned: { label: 'Запланировано', icon: 'clock' },
  done: { label: 'Проведено', icon: 'checkCircle' },
  no_mark: { label: 'Без отметки', icon: 'warning' },
  cancelled: { label: 'Отменено', icon: 'xCircle' },
};

const StatusBadge = ({ status }) => {
  const meta = STATUS_META[status] || STATUS_META.planned;
  return (
    <span className={`dash-status dash-status--${status || 'planned'}`}>
      <PhosphorIcon name={meta.icon} size={14} />
      {meta.label}
    </span>
  );
};

export default StatusBadge;
