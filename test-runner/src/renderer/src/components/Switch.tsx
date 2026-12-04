interface Props {
  checked: boolean;
  onChange(checked: boolean): void;
  label: string;
  description?: string;
}

/** An on/off setting row: label and description on the left, the switch on the right. */
export function Switch({ checked, onChange, label, description }: Props) {
  return (
    <label className="setting">
      <span className="setting__text">
        <span className="setting__label">{label}</span>
        {description && <span className="setting__desc">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch${checked ? ' switch--on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch__thumb" />
      </button>
    </label>
  );
}
