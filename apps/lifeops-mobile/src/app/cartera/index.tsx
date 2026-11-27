import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Pressable, Text, View } from 'react-native';

import {
  BUDGET_CATEGORIES,
  countPendingNotifications,
  getBudgets,
  getMainAccount,
  getMonthSpendingByCategory,
  getMonthSpending,
  getOpenDebts,
  getRecurring,
  getSetting,
} from '@/db/repo';
import { formatCop } from '@/domain/money';
import { daysUntil, formatShortDate, monthlyFixedCost, upcomingPayments } from '@/domain/schedule';
import { Btn, HpBar, Panel, Screen, SectionLabel, SlashHeader, Stat, Tag } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

async function loadDashboard(db: SQLiteDatabase) {
  const [account, debts, recurring, month, pending, trmText, incomeText, byCategory, budgets] = await Promise.all([
    getMainAccount(db),
    getOpenDebts(db),
    getRecurring(db),
    getMonthSpending(db),
    countPendingNotifications(db),
    getSetting(db, 'trm', '4000'),
    getSetting(db, 'monthly_income', '0'),
    getMonthSpendingByCategory(db),
    getBudgets(db),
  ]);
  const trm = Number(trmText) || 4000;
  const mine = debts.filter((d) => d.payer === 'me');
  const others = debts.filter((d) => d.payer !== 'me');
  const myDebt = mine.reduce((s, d) => s + d.balance, 0);
  const myOriginal = mine.reduce((s, d) => s + Math.max(d.original_amount, d.balance), 0);
  return {
    account,
    myDebt,
    myOriginal,
    othersDebt: others.reduce((s, d) => s + d.balance, 0),
    upcoming: upcomingPayments(debts, recurring, trm, new Date(), 15),
    fixed: monthlyFixedCost(recurring, trm),
    month,
    pending,
    income: Number(incomeText) || 0,
    limits: BUDGET_CATEGORIES.map((c) => ({ category: c, spent: byCategory[c] ?? 0, limit: budgets[c] ?? 0 })),
  };
}

export default function ResumenScreen() {
  const { data } = useLoader(loadDashboard);
  if (!data) return <Screen>{null}</Screen>;

  const progress = data.myOriginal > 0 ? 1 - data.myDebt / data.myOriginal : 0;

  return (
    <Screen>
      <SlashHeader
        kicker="Cartera"
        title="Resumen"
        menu
        right={
          <Pressable onPress={() => router.push('/ajustes')} hitSlop={12} accessibilityLabel="Ajustes">
            <Ionicons name="settings-outline" size={22} color={C.dim} />
          </Pressable>
        }
      />

      <Panel accent={C.acid} onPress={() => router.push('/ajustes')}>
        <Text style={T.label}>{data.account?.name ?? 'Cuenta'} · saldo</Text>
        <Text style={[T.hero, { color: C.acid }]}>{formatCop(data.account?.balance ?? 0)}</Text>
        {data.account?.balance === 0 ? (
          <Text style={T.small}>Toca para poner tu saldo real de hoy.</Text>
        ) : null}
      </Panel>

      <Panel accent={C.hot} onPress={() => router.push('/cartera/deudas')}>
        <Stat label="Deuda tuya" value={formatCop(data.myDebt)} color={C.hot} />
        {data.othersDebt > 0 ? (
          <View style={{ marginTop: 6 }}>
            <Tag label={`+${formatCop(data.othersDebt)} que pagan otros`} color={C.dim} />
          </View>
        ) : null}
        <View style={{ marginTop: 12, gap: 6 }}>
          <HpBar ratio={1 - progress} />
          <Text style={T.small}>{Math.round(progress * 100)}% pagado del total inicial</Text>
        </View>
      </Panel>

      {data.pending > 0 ? (
        <Panel accent={C.amber} onPress={() => router.push('/cartera/confirmar')}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="flash" size={20} color={C.amber} />
            <Text style={[T.h2, { color: C.amber, flex: 1 }]}>
              {data.pending} movimiento{data.pending === 1 ? '' : 's'} por confirmar
            </Text>
            <Ionicons name="chevron-forward" size={18} color={C.amber} />
          </View>
        </Panel>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="Gasto" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/movimiento', params: { kind: 'expense' } })} />
        <Btn
          label="Ingreso"
          variant="ghost"
          style={{ flex: 1 }}
          onPress={() => router.push({ pathname: '/movimiento', params: { kind: 'income' } })}
        />
      </View>

      <SectionLabel>Límites del mes</SectionLabel>
      <Panel accent={C.amber} onPress={() => router.push('/ajustes')}>
        <View style={{ gap: 14 }}>
          {data.limits.map((l) => {
            const ratio = l.limit > 0 ? l.spent / l.limit : 0;
            const color = ratio >= 1 ? C.magenta : ratio >= 0.8 ? C.amber : C.acid;
            return (
              <View key={l.category} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <Text style={[T.h2, { textTransform: 'capitalize' }]}>{l.category}</Text>
                  <Text style={[T.num, { color, fontSize: 16 }]}>
                    {formatCop(l.spent)}
                    <Text style={[T.small, { fontStyle: 'normal' }]}>{l.limit > 0 ? ` / ${formatCop(l.limit)}` : ''}</Text>
                  </Text>
                </View>
                {l.limit > 0 ? (
                  <>
                    <HpBar ratio={Math.min(ratio, 1)} color={color} />
                    <Text style={[T.small, { fontSize: 12 }]}>
                      {ratio >= 1
                        ? `Te pasaste por ${formatCop(l.spent - l.limit)}`
                        : `Te quedan ${formatCop(l.limit - l.spent)} este mes`}
                    </Text>
                  </>
                ) : (
                  <Text style={[T.small, { fontSize: 12 }]}>Toca para ponerle un límite mensual.</Text>
                )}
              </View>
            );
          })}
        </View>
      </Panel>

      <SectionLabel>Este mes</SectionLabel>
      <Panel>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
          <View style={{ width: '50%' }}>
            <Stat label="Gastado" value={formatCop(data.month.spent)} color={C.text} />
          </View>
          <View style={{ width: '50%' }}>
            <Stat label="Abonado a deudas" value={formatCop(data.month.paidDebts)} color={C.acid} />
          </View>
          <View style={{ width: '50%' }}>
            <Stat label="Ingresos" value={formatCop(data.month.income)} color={C.cyan} />
          </View>
          <View style={{ width: '50%' }}>
            <Stat label="Fijos (estimado)" value={formatCop(data.fixed)} color={C.dim} />
          </View>
        </View>
      </Panel>

      <SectionLabel>Próximos 15 días</SectionLabel>
      <Panel>
        {data.upcoming.length === 0 ? (
          <Text style={T.small}>Nada programado.</Text>
        ) : (
          data.upcoming.map((p, i) => {
            const d = daysUntil(p.date);
            return (
              <Pressable
                key={`${p.kind}-${p.refId}-${i}`}
                onPress={() => (p.kind === 'debt' ? router.push(`/deuda/${p.refId}`) : undefined)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 9,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: C.line,
                  gap: 10,
                  opacity: p.othersPay ? 0.55 : 1,
                }}>
                <View style={{ width: 46 }}>
                  <Text style={[T.num, { color: d <= 2 ? C.magenta : d <= 7 ? C.amber : C.dim, fontSize: 16 }]}>
                    {d === 0 ? 'HOY' : `${d}d`}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={T.body}>{p.label}</Text>
                  <Text style={[T.small, { fontSize: 12 }]}>
                    {formatShortDate(p.date)}
                    {p.othersPay ? ' · la paga otra persona' : ''}
                  </Text>
                </View>
                <Text style={[T.num, { color: C.text, fontSize: 15 }]}>
                  {p.estimated ? '~' : ''}
                  {formatCop(p.amount)}
                </Text>
              </Pressable>
            );
          })
        )}
      </Panel>
    </Screen>
  );
}
