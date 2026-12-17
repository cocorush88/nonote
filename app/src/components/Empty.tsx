import { Icon, type IconName } from './Icons';

export function Empty({
  icon,
  title,
  hint,
  small = false,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  small?: boolean;
}) {
  return (
    <div className={`empty ${small ? 'small' : ''}`}>
      <div className="empty-icon">
        <Icon name={icon} size={20} />
      </div>
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
    </div>
  );
}
