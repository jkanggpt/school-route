import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { candidateOf, search } from '../lib/graph';

export interface QuickPick {
  id: string;
  label: string;
}

interface Props {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  placeholder?: string;
  quick?: QuickPick[];
}

export default function Combobox({ label, value, onChange, placeholder, quick = [] }: Props) {
  const uid = useId();
  const inputId = `${uid}-input`;
  const listId = `${uid}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = value ? candidateOf(value) : null;
  const [open, setOpen] = useState(false);
  // 목록이 열려 있는 동안만 쓰는 검색어. 열 때마다 비워서 바로 새로 검색할 수 있게 한다
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const options = useMemo(() => search(query), [query]);

  // 키보드로 이동한 항목이 보이게
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const openList = () => {
    if (open) return;
    setQuery('');
    const i = value ? search('').findIndex((o) => o.id === value) : 0;
    setActive(Math.max(0, i));
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const choose = (id: string) => {
    onChange(id);
    close();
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
          inputRef.current?.blur();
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

  const shown = open ? query : selected?.text ?? '';
  const showClear = !!value || (open && query.length > 0);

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
          aria-description={selected ? `현재 ${selected.text}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={open && selected ? selected.text : placeholder}
          value={shown}
          onFocus={openList}
          onClick={openList}
          onBlur={close}
          onChange={(e) => {
            setQuery(e.target.value);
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
              setActive(0);
              setOpen(true);
              inputRef.current?.focus();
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
                onClick={() => {
                  choose(o.id);
                  inputRef.current?.blur();
                }}
              >
                <span className="opt-title">{o.title}</span>
                <span className="opt-where"> · {o.where}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {quick.length > 0 && (
        <div className="chips" role="group" aria-label={`${label} 자주 가는 곳`}>
          {quick.map((q) => {
            const on = value === q.id;
            return (
              <button
                key={q.id}
                type="button"
                className={'chip' + (on ? ' is-on' : '')}
                aria-pressed={on}
                onClick={() => onChange(q.id)}
              >
                {q.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
