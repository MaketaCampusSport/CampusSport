interface Props {
  checked: boolean;
  onChange(checked: boolean): void;
  label: string;
  description?: string;
  disabled?: boolean;
}

/** An on/off setting row: label and description on the left, the switch on the right. */
export function Switch({ checked, onChange, label, description, disabled }: Props) {
  return (
    <label className={`setting${disabled ? ' setting--disabled' : ''}`}>
      <span className="setting__text">
        <span className="setting__label">{label}</span>
        {description && <span className="setting__desc">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`switch${checked ? ' switch--on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch__thumb" />
      </button>
    </label>
  );
}
