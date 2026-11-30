import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { candidateOf, search } from '../lib/graph';

interface Props {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  onFocus?: () => void;
  placeholder?: string;
}

export default function Combobox({ label, value, onChange, onFocus, placeholder }: Props) {
  const uid = useId();
  const inputId = `${uid}-input`;
  const listId = `${uid}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = value ? candidateOf(value) : null;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false); // 사용자가 타이핑했는가
  const [active, setActive] = useState(0);

  const options = useMemo(() => search(dirty ? query : ''), [dirty, query]);

  // 선택이 바뀌면(외부에서 포함) 입력창 표시를 맞춘다
  useEffect(() => {
    if (!open) {
      setQuery(selected?.text ?? '');
      setDirty(false);
    }
  }, [selected?.text, open]);

  // 키보드로 이동한 항목이 보이게
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const openList = () => {
    setOpen(true);
    if (!dirty) {
      const i = value ? options.findIndex((o) => o.id === value) : 0;
      setActive(Math.max(0, i));
    }
  };

  const close = () => {
    setOpen(false);
    setDirty(false);
    setQuery(selected?.text ?? '');
  };

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setDirty(false);
    setQuery(candidateOf(id)?.text ?? '');
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) openList();
        else setActive((a) => Math.min(options.length - 1, a + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) openList();
        else setActive((a) => Math.max(0, a - 1));
        break;
      case 'Enter':
        if (open && options[active]) {
          e.preventDefault();
          choose(options[active].id);
        }
        break;
      case 'Escape':
        if (open) {
          e.preventDefault();
          close();
        }
        break;
      case 'Tab':
        if (open) close();
        break;
    }
  };

  const showClear = !!value || (dirty && query.length > 0);

  return (
    <div className="combo">
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      <div className="combo-box">
        <input
          ref={inputRef}
          id={inputId}
          className="combo-input"
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder={placeholder}
          value={query}
          onFocus={(e) => {
            onFocus?.();
            e.currentTarget.select();
            openList();
          }}
          onClick={() => {
            if (!open) openList();
          }}
          onBlur={close}
          onChange={(e) => {
            setQuery(e.target.value);
            setDirty(true);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        {showClear && (
          <button
            type="button"
            className="combo-clear"
            aria-label={`${label} 지우기`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange(null);
              setQuery('');
              setDirty(true);
              setActive(0);
              inputRef.current?.focus();
              setOpen(true);
            }}
          >
            ×
          </button>
        )}
        {open && (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={`${label} 후보`}
            className="combo-list"
            // 목록을 누를 때 입력창 포커스가 빠져 목록이 닫히지 않도록
            onMouseDown={(e) => e.preventDefault()}
          >
            {options.length === 0 && <li className="combo-empty">찾는 장소가 없어요</li>}
            {options.map((o, i) => (
              <li
                key={o.id}
                id={`${listId}-${i}`}
                data-index={i}
                role="option"
                aria-selected={i === active}
                className={'combo-option' + (i === active ? ' is-active' : '') + (o.id === value ? ' is-selected' : '')}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(o.id)}
              >
                <span className="opt-title">{o.title}</span>
                <span className="opt-where"> · {o.where}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
