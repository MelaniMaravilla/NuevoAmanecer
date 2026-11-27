import { useMemo, useState } from 'react';

/**
 * Lista desplegable con búsqueda. No elige nada solo: el usuario debe seleccionar.
 */
export default function SearchableSelect({
  label,
  value,
  options = [],
  getOptionValue,
  getOptionLabel,
  onChange,
  emptyLabel = 'Elija una opción',
  loadLabel = 'Cargue la lista para elegir',
  searchPlaceholder = 'Buscar…',
  hint,
  disabled = false,
  className = 'full'
}) {
  const [q, setQ] = useState('');
  const hasOptions = options.length > 0;
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return options;
    return options.filter((o) => String(getOptionLabel(o) || '').toLowerCase().includes(term));
  }, [options, q, getOptionLabel]);

  return (
    <label className={className}>
      {label}
      {hasOptions ? (
        <input
          type="search"
          placeholder={searchPlaceholder}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          disabled={disabled}
          style={{ marginBottom: '0.4rem' }}
        />
      ) : null}
      <select
        value={value || ''}
        disabled={disabled || !hasOptions}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{hasOptions ? emptyLabel : loadLabel}</option>
        {filtered.map((o) => {
          const v = String(getOptionValue(o));
          return (
            <option key={v} value={v}>
              {getOptionLabel(o)}
            </option>
          );
        })}
      </select>
      {hint ? <span className="muted" style={{ display: 'block', marginTop: '0.35rem', fontWeight: 500 }}>{hint}</span> : null}
    </label>
  );
}
