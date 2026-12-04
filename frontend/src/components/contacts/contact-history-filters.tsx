'use client';

import { useEffect, useState } from 'react';
import { Button, FormField, Input } from '@/components/ui';
import { ChevronDownIcon } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatDate, formatDateRange, todayIso } from '@/lib/format';
import type { DateRange, IsoDate } from '@/types';

export type RangePreset = 'thisMonth' | 'lastMonth' | 'last3Months' | 'all';

const PRESET_LABELS: Record<RangePreset, string> = {
  thisMonth: 'This month',
  lastMonth: 'Last month',
  last3Months: 'Last 3 months',
  all: 'All time',
};

// First and last day of the month `offset` months from now's, in local time.
const monthStart = (now: Date, offset: number): IsoDate => todayIso(new Date(now.getFullYear(), now.getMonth() + offset, 1));
const monthEnd = (now: Date, offset: number): IsoDate => todayIso(new Date(now.getFullYear(), now.getMonth() + offset + 1, 0));

/**
 * Whole calendar months, so a filtered list lines up with "1 Oct – 31 Oct".
 * "This month" runs to the month's last day, so future-dated expenses in it
 * are included. "Last 3 months" is this month and the two before it.
 */
export function presetRange(preset: RangePreset, now = new Date()): DateRange {
  switch (preset) {
    case 'thisMonth':
      return { from: monthStart(now, 0), to: monthEnd(now, 0) };
    case 'lastMonth':
      return { from: monthStart(now, -1), to: monthEnd(now, -1) };
    case 'last3Months':
      return { from: monthStart(now, -2), to: monthEnd(now, 0) };
    case 'all':
      return {};
  }
}

export const isFiltered = (range: DateRange) => Boolean(range.from || range.to);

/** "1–31 Oct 2026", "From 1 Oct 2026", "Up to 31 Oct 2026", or "All time". */
export function periodLabel(range: DateRange): string {
  if (range.from && range.to) return formatDateRange(range.from, range.to);
  if (range.from) return `From ${formatDate(range.from)}`;
  if (range.to) return `Up to ${formatDate(range.to)}`;
  return 'All time';
}

// While a year is being typed, date inputs report values like "0002-08-10".
// Only apply empty values or dates with a realistic year (same rule as the
// expense filters).
const isUsableDate = (value: string) => value === '' || Number(value.slice(0, 4)) >= 1900;

type Draft = { from: string; to: string };

const isInverted = ({ from, to }: Draft) =>
  from !== '' && to !== '' && isUsableDate(from) && isUsableDate(to) && from > to;

type ContactHistoryFiltersProps = {
  range: DateRange;
  onChange: (range: DateRange) => void;
  /** Prefix for input ids, unique per dialog. */
  idPrefix: string;
};

/**
 * From / To (expense date, inclusive) plus quick presets. Presets apply at
 * once; typed dates apply after a short pause, and only once From <= To.
 */
export function ContactHistoryFilters({ range, onChange, idPrefix }: ContactHistoryFiltersProps) {
  const [draft, setDraft] = useState<Draft>({ from: range.from ?? '', to: range.to ?? '' });
  const applied: Draft = { from: range.from ?? '', to: range.to ?? '' };

  // Apply typed dates after a pause, unless the range is inverted or a year is half typed.
  useEffect(() => {
    if (isInverted(draft) || !isUsableDate(draft.from) || !isUsableDate(draft.to)) return;
    if (draft.from === (range.from ?? '') && draft.to === (range.to ?? '')) return;
    const timer = setTimeout(() => onChange({ from: draft.from || undefined, to: draft.to || undefined }), 350);
    return () => clearTimeout(timer);
  }, [draft, range.from, range.to, onChange]);

  // Every change of range starts here, so the inputs are updated together with it.
  function apply(next: DateRange) {
    setDraft({ from: next.from ?? '', to: next.to ?? '' });
    onChange(next);
  }

  const rangeInvalid = isInverted(draft);
  const active = (Object.keys(PRESET_LABELS) as RangePreset[]).find((p) => {
    const r = presetRange(p);
    return (r.from ?? '') === applied.from && (r.to ?? '') === applied.to;
  });
  const fromId = `${idPrefix}-from`;
  const toId = `${idPrefix}-to`;
  const customId = `${idPrefix}-custom`;

  // Phones only (< 640px): From / To sit behind "Custom range". It opens by
  // itself while a custom range is active or being typed (so an error is never
  // hidden); once toggled, the user's choice wins. From 640px up the inputs
  // are always shown and the toggle is hidden.
  const [customOpen, setCustomOpen] = useState<boolean | null>(null);
  const customActive = active === undefined || draft.from !== applied.from || draft.to !== applied.to;
  const showCustom = customOpen ?? customActive;

  return (
    <div className="flex flex-col gap-3">
      {/* Clear sits in the presets row (not a row of its own) to keep the fixed
          top of the dialog short on phones, leaving room for the list. */}
      <div className="flex flex-wrap items-center gap-1">
        <div role="group" aria-label="Date presets" className="contents">
          {(Object.keys(PRESET_LABELS) as RangePreset[]).map((preset) => (
            <Button
              key={preset}
              variant={active === preset ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={active === preset}
              onClick={() => apply(presetRange(preset))}
            >
              {PRESET_LABELS[preset]}
            </Button>
          ))}
        </div>
        <Button
          variant={showCustom ? 'secondary' : 'ghost'}
          size="sm"
          aria-expanded={showCustom}
          aria-controls={customId}
          onClick={() => setCustomOpen(!showCustom)}
          className="sm:hidden"
        >
          Custom range
          <ChevronDownIcon className={cn('size-4 transition-transform duration-150', showCustom && 'rotate-180')} />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => apply({})}
          disabled={!isFiltered(range) && !draft.from && !draft.to}
          className="ml-auto"
        >
          Clear filter
        </Button>
      </div>
      <div id={customId} className={cn('grid-cols-2 gap-3 sm:grid', showCustom ? 'grid' : 'hidden')}>
        <FormField label="From" htmlFor={fromId} error={rangeInvalid ? 'Must be on or before “To”' : undefined}>
          <Input
            id={fromId}
            type="date"
            value={draft.from}
            max={draft.to || undefined}
            invalid={rangeInvalid}
            aria-describedby={rangeInvalid ? `${fromId}-error` : undefined}
            onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
          />
        </FormField>
        <FormField label="To" htmlFor={toId}>
          <Input
            id={toId}
            type="date"
            value={draft.to}
            min={draft.from || undefined}
            invalid={rangeInvalid}
            aria-describedby={rangeInvalid ? `${fromId}-error` : undefined}
            onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
          />
        </FormField>
      </div>
    </div>
  );
}
