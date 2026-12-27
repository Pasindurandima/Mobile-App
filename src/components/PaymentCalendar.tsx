import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ActivityItem } from '../lib/activity';
import { DayActivity } from './DayActivity';
import { CalendarEntry, entryDueText, EntryKind, groupByDay, monthTotals, nextDueDay } from '../lib/calendar';
import { formatDate, formatMonth, todayISO } from '../lib/dates';
import { addMonths, DUE_STATUS, DueStatus, monthGrid, worstStatus } from '../lib/due';
import { formatMoney, fromCents } from '../lib/money';
import { Badge, Button, Card, IconButton, Money, Muted, Row, T, toneColors } from './ui';
import { colors, radii, space } from '../theme';

/** Solid colour for the day marks and the card edge (amber text colour is too brown for a small mark). */
export const statusColor = (s: DueStatus) => (s === 'due_soon' ? colors.warnFill : toneColors(DUE_STATUS[s].tone).fg);
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const SECTION_ORDER: DueStatus[] = ['overdue', 'due_soon', 'partial', 'unpaid', 'paid'];
export const KIND_LABEL: Record<EntryKind, string> = { pay: 'To pay', collect: 'To collect' };

/** Opens the right screen for an entry, and "Pay" for supplier purchases. */
export function useEntryActions() {
  const router = useRouter();
  return {
    open: (e: CalendarEntry) => router.push(e.kind === 'pay' ? { pathname: '/purchases/[id]', params: { id: e.id } } : { pathname: '/invoices/[id]', params: { id: e.id } }),
    pay: (e: CalendarEntry) => router.push(e.kind === 'pay'
      ? { pathname: '/payments/new', params: { shopId: e.shopId!, purchaseId: e.id } }
      : { pathname: '/invoices/[id]', params: { id: e.id } }),
  };
}

/** Month calendar with the chosen day below it. Used on the dashboard and on the Payment calendar screen. */
export function PaymentCalendar({ entries, activity, currency, canPay }: { entries: CalendarEntry[]; activity: Map<string, ActivityItem[]>; currency: string; canPay: boolean }) {
  const today = todayISO();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const byDay = useMemo(() => groupByDay(entries), [entries]);
  return (
    <View>
      <MonthCard month={month} day={day} today={today} byDay={byDay} activity={activity} entries={entries} currency={currency} onDay={setDay}
        onMonth={(n) => { const next = addMonths(month, n); setMonth(next); setDay(next === today.slice(0, 7) ? today : `${next}-01`); }}
        onToday={() => { setMonth(today.slice(0, 7)); setDay(today); }} />
      <DayList day={day} today={today} entries={byDay.get(day) ?? []} activity={activity.get(day) ?? []} all={entries} currency={currency} canPay={canPay}
        onJump={(d) => { setMonth(d.slice(0, 7)); setDay(d); }} />
    </View>
  );
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The chosen day: what is due, then everything that happened. With nothing due, a button jumps to the next day that has something. */
export function DayList({ day, today, entries, activity, all, currency, canPay, onJump }: {
  day: string; today: string; entries: CalendarEntry[]; activity: ActivityItem[]; all: CalendarEntry[]; currency: string; canPay: boolean; onJump: (d: string) => void;
}) {
  const next = entries.length ? null : nextDueDay(all, day > today ? day : today);
  const firstNext = next ? all.find((e) => e.dueDate === next && e.outstandingCents > 0) : undefined;
  const open = entries.filter((e) => e.outstandingCents > 0);
  return (
    <View>
      <View style={{ marginTop: space.md, marginBottom: space.sm }}>
        <T v="title">{day === today ? 'Today' : WEEKDAY_NAMES[new Date(`${day}T00:00:00`).getDay()]}</T>
        <Muted>{formatDate(day)}</Muted>
      </View>
      <Row style={{ marginTop: space.sm, marginBottom: space.sm }}>
        <T v="h">Due</T>
        {open.length ? <Muted>{formatMoney(fromCents(open.reduce((n, e) => n + e.outstandingCents, 0)), currency)}</Muted> : null}
      </Row>
      {entries.length ? entries.map((e) => <EntryCard key={`${e.kind}${e.id}`} e={e} today={today} currency={currency} canPay={canPay} />) : (
        <Card style={{ alignItems: 'center', paddingVertical: activity.length ? 12 : 18 }}>
          <Muted>Nothing is due on this day.</Muted>
          {next && firstNext ? (
            <Button title={`Next: ${formatDate(next)} · ${firstNext.name}`} icon="arrow-forward" kind="secondary" compact onPress={() => onJump(next)} style={{ marginTop: 10, marginBottom: 0 }} />
          ) : <Muted style={{ marginTop: 4 }}>Nothing else is due after this.</Muted>}
        </Card>
      )}
      {activity.length ? <DayActivity key={day} items={activity} currency={currency} /> : <Muted style={{ textAlign: 'center', marginTop: space.sm }}>Nothing was recorded on this day.</Muted>}
    </View>
  );
}

export function EntryCard({ e, today, currency, canPay }: { e: CalendarEntry; today: string; currency: string; canPay: boolean }) {
  const actions = useEntryActions();
  const st = DUE_STATUS[e.status];
  const paid = e.outstandingCents <= 0;
  return (
    <Card onPress={() => actions.open(e)} style={{ borderLeftWidth: 4, borderLeftColor: statusColor(e.status), borderRadius: 18 }}
      accessibilityLabel={`${KIND_LABEL[e.kind]}: ${e.name}, ${e.number}, ${entryDueText(e, today)}`}>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0, marginRight: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
            <Badge text={KIND_LABEL[e.kind]} tone={e.kind === 'pay' ? 'primary' : 'ok'} icon={e.kind === 'pay' ? 'arrow-up' : 'arrow-down'} />
          </View>
          <T v="bodyStrong" numberOfLines={1}>{e.name}</T>
          <Muted>{e.kind === 'pay' ? '#' : ''}{e.number}{e.dueDate ? ` · due ${formatDate(e.dueDate)}` : ''}</Muted>
        </View>
        <Badge text={st.label} tone={st.tone} />
      </Row>
      <Row style={{ marginTop: space.sm }}>
        <View style={{ flex: 1 }}>
          <Money>{formatMoney(fromCents(paid ? e.totalCents : e.outstandingCents), currency)}</Money>
          <T v="small" color={e.status === 'overdue' ? colors.danger : colors.muted}>{entryDueText(e, today)}{!paid && e.paidCents > 0 ? ' · partly paid' : ''}</T>
        </View>
        {canPay && !paid ? <Button title={e.kind === 'pay' ? 'Pay' : 'Receive'} compact kind="accent" onPress={() => actions.pay(e)} style={{ marginTop: 0, marginBottom: 0 }} /> : null}
      </Row>
    </Card>
  );
}

/** Month grid. Each day with something due shows how many, in the colour of the most urgent one. */
export function MonthCard({ month, day, today, byDay, activity, entries, currency, onDay, onMonth, onToday }: {
  activity: Map<string, ActivityItem[]>;
  month: string; day: string; today: string; byDay: Map<string, CalendarEntry[]>; entries: CalendarEntry[]; currency: string;
  onDay: (d: string) => void; onMonth: (n: number) => void; onToday: () => void;
}) {
  const router = useRouter();
  const totals = monthTotals(entries, month, today);
  const noDate = totals.noDatePay + totals.noDateCollect;
  return (
    <Card style={{ paddingHorizontal: space.sm, borderRadius: 22 }}>
      <Row>
        <IconButton icon="chevron-back" label="Previous month" onPress={() => onMonth(-1)} />
        <Pressable onPress={onToday} accessibilityRole="button" accessibilityLabel="Go to today">
          <T v="h">{formatMonth(month)}</T>
        </Pressable>
        <IconButton icon="chevron-forward" label="Next month" onPress={() => onMonth(1)} />
      </Row>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((w) => <T key={w} v="tiny" color={colors.muted} style={{ flex: 1, textAlign: 'center', paddingVertical: 6 }}>{w}</T>)}
      </View>
      {monthGrid(month).map((week, i) => (
        <View key={i} style={{ flexDirection: 'row' }}>
          {week.map((d, j) => {
            if (!d) return <View key={j} style={{ flex: 1 }} />;
            const due = (byDay.get(d) ?? []).filter((e) => e.outstandingCents > 0);
            const sel = d === day;
            const mark = due.length ? statusColor(worstStatus(due.map((e) => e.status))) : null;
            const done = activity.get(d)?.length ?? 0;
            return (
              <Pressable key={d} onPress={() => onDay(d)} accessibilityRole="button" accessibilityState={{ selected: sel }}
                accessibilityLabel={`${formatDate(d)}, ${due.length ? `${due.length} due` : 'nothing due'}${done ? `, ${done} recorded` : ''}`}
                style={{ flex: 1, height: 50, alignItems: 'center', justifyContent: 'center', margin: 1, borderRadius: radii.md,
                  backgroundColor: sel ? colors.primary : mark ? `${mark}1A` : d === today ? colors.primarySoft : 'transparent' }}>
                <T v={due.length || d === today ? 'smallStrong' : 'small'} color={sel ? colors.onPrimary : colors.text}>{Number(d.slice(8))}</T>
                {due.length ? (
                  <View style={{ minWidth: 18, height: 16, borderRadius: 8, paddingHorizontal: 4, marginTop: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? colors.onPrimary : mark! }}>
                    <T v="tiny" color={sel ? colors.primary : '#fff'} style={{ fontSize: 10, lineHeight: 12 }}>{due.length}</T>
                  </View>
                ) : done ? (
                  <View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 7, marginBottom: 6, backgroundColor: sel ? colors.onPrimary : colors.primary }} />
                ) : <View style={{ height: 18 }} />}
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={{ flexDirection: 'row', marginTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm }}>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Muted>To pay this month</Muted>
          <T v="bodyStrong">{formatMoney(fromCents(totals.payCents), currency)}</T>
          {totals.overduePayCents ? <T v="tiny" color={colors.danger}>incl. {formatMoney(fromCents(totals.overduePayCents), currency)} overdue</T> : null}
        </View>
        <View style={{ width: 1, backgroundColor: colors.border }} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Muted>To collect this month</Muted>
          <T v="bodyStrong" color={colors.ok}>{formatMoney(fromCents(totals.collectCents), currency)}</T>
          {totals.overdueCollectCents ? <T v="tiny" color={colors.danger}>incl. {formatMoney(fromCents(totals.overdueCollectCents), currency)} overdue</T> : null}
        </View>
      </View>
      {noDate ? (
        <Pressable onPress={() => router.push({ pathname: '/due', params: { status: 'nodate' } })} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.warnBg, borderRadius: radii.md, padding: 10, marginTop: space.sm }}>
          <T v="small" style={{ flex: 1 }}>
            {noDate} unpaid {noDate === 1 ? 'record has' : 'records have'} no due date, so {noDate === 1 ? 'it is' : 'they are'} not counted above
            {totals.noDatePayCents ? ` (to pay ${formatMoney(fromCents(totals.noDatePayCents), currency)})` : ''}
            {totals.noDateCollectCents ? ` (to collect ${formatMoney(fromCents(totals.noDateCollectCents), currency)})` : ''}. Tap to set due dates.
          </T>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: space.sm }}>
        {SECTION_ORDER.filter((s) => s !== 'paid').map((s) => (
          <View key={s} style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 6, marginVertical: 2 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, marginRight: 4, backgroundColor: statusColor(s) }} />
            <T v="tiny" color={colors.muted}>{DUE_STATUS[s].label}</T>
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 6, marginVertical: 2 }}>
          <View style={{ width: 5, height: 5, borderRadius: 3, marginRight: 4, backgroundColor: colors.primary }} />
          <T v="tiny" color={colors.muted}>Something recorded</T>
        </View>
      </View>
    </Card>
  );
}
