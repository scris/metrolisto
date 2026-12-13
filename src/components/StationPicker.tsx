import { useLocale } from './LocaleProvider';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { searchStations, type Network } from '../lib/network';
import type { Station } from '../types';

interface Props {
  network: Network;
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  transferOnly?: boolean;
  label: string;
  variant?: 'search' | 'field';
}

export default function StationPicker({
  network,
  value,
  onChange,
  placeholder,
  transferOnly = false,
  label,
  variant = 'field',
}: Props) {
  const { locale, t, name } = useLocale();
  const [query, setQuery] = useState(''),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(0);
  const container = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const selected = network.stationById.get(value);
  const results = open ? searchStations(network, query, transferOnly) : [];
  const listId = useId();
  const options = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(50);
  const visible = results.slice(0, limit);
  const closePicker = () => {
    setOpen(false);
    setQuery('');
    input.current?.blur();
  };
  useLayoutEffect(() => {
    if (!open || !options.current || !container.current) return;
    const box = container.current;
    const list = options.current;
    const sidebar = box.closest('.side');
    const popup = box.closest<HTMLElement>('.journey-popup');
    const viewport = window.visualViewport;
    const place = () => {
      if (sidebar) {
        const rect = box.getBoundingClientRect();
        const bounds = sidebar.getBoundingClientRect();
        const below = bounds.bottom - rect.bottom;
        const above = rect.top - bounds.top;
        const up = below < 260 && above > below;
        list.classList.toggle('above', up);
        list.style.maxHeight = Math.min(310, Math.max(90, (up ? above : below) - 24)) + 'px';
      } else if (viewport) {
        const bottom = viewport.offsetTop + viewport.height;
        if (popup) {
          popup.style.setProperty('--keyboard', Math.max(0, window.innerHeight - bottom) + 'px');
          popup.style.setProperty('--visible-height', viewport.height + 'px');
        } else {
          list.style.maxHeight =
            Math.min(430, Math.max(90, bottom - box.getBoundingClientRect().bottom - 24)) + 'px';
        }
      }
    };
    place();
    sidebar?.addEventListener('scroll', place);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      sidebar?.removeEventListener('scroll', place);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
      popup?.style.removeProperty('--keyboard');
      popup?.style.removeProperty('--visible-height');
    };
  }, [open]);
  useLayoutEffect(() => {
    const list = options.current;
    if (!list) return;
    const item = list.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!active) list.scrollTop = 0;
    else if (item) {
      const end = item.offsetTop + item.offsetHeight;
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight;
    }
  }, [active, open, query]);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  useEffect(() => {
    setQuery('');
    setOpen(false);
  }, [network]);
  const choose = (s: Station) => {
    onChange(s.id);
    closePicker();
  };
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    // Mobile Safari can blur the input with no next focus target before a tap's click.
    // Outside taps are handled by pointerdown; only close here for focus leaving the picker.
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) {
      setOpen(false);
      setQuery('');
    }
  };
  const field = (
    <>
      {variant === 'search' && <Search size={18} />}
      <input
        ref={input}
        role="combobox"
        autoComplete="off"
        enterKeyHint="search"
        spellCheck={false}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        aria-label={label}
        value={open ? query : name(selected)}
        placeholder={name(selected) || placeholder}
        onFocus={() => {
          setOpen(true);
          setActive(0);
          setLimit(50);
          setQuery('');
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(50);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.stopPropagation();
            closePicker();
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            if (active + 1 === limit) setLimit(limit + 50);
            setActive((i) => Math.max(0, Math.min(i + 1, results.length - 1)));
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          }
          if (e.key === 'Enter' && open && results[active]) {
            e.preventDefault();
            choose(results[active]);
          }
        }}
      />
      {value && !open && (
        <button
          type="button"
          className="clear-btn"
          aria-label={t('清除{0}', label)}
          onClick={() => {
            onChange('');
            setQuery('');
          }}
        >
          <X size={13} />
        </button>
      )}
      {open && (
        <>
          <button
            type="button"
            aria-label={t('取消搜索')}
            className="clear-btn"
            onClick={closePicker}
          >
            <X size={14} />
          </button>
          <div
            className="options"
            ref={options}
            role="listbox"
            id={listId}
            aria-label={t('{0}搜索结果', label)}
            onScroll={(e) => {
              const list = e.currentTarget;
              if (
                limit < results.length &&
                list.scrollTop + list.clientHeight >= list.scrollHeight - 80
              )
                setLimit(limit + 50);
            }}
          >
            <div className="options-head">
              <span>{query ? t('搜索结果') : transferOnly ? t('可换乘站点') : t('全部站点')}</span>
              <span>
                {results.length} {locale === 'en-GB' && results.length === 1 ? 'result' : t('个')}
              </span>
            </div>
            {results.length ? (
              visible.map((s, i) => (
                <button
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={active === i}
                  id={`${listId}-${i}`}
                  className={active === i ? 'active' : ''}
                  key={s.id}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => choose(s)}
                >
                  <div>
                    <strong>{name(s)}</strong>
                    <small>
                      {network.stationLines.get(s.id)!.map((line) => (
                        <span className="result-line" key={line.id}>
                          <i style={{ background: line.color }} />
                          {name(line)}
                        </span>
                      ))}
                    </small>
                  </div>
                  <ChevronRight size={15} />
                </button>
              ))
            ) : (
              <div className="options-empty">
                {t('没有找到站点，试试英文、当地语言站名或别名。')}
                {transferOnly && <small>{t('这里只显示可换乘的站点。')}</small>}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
  if (variant === 'search')
    return (
      <div
        ref={container}
        className={`picker search-box ${open ? 'is-open' : ''}`}
        onBlur={handleBlur}
      >
        {field}
      </div>
    );
  return (
    <div ref={container} className={`picker field ${open ? 'is-open' : ''}`} onBlur={handleBlur}>
      {field}
    </div>
  );
}
