import Ionicons from '@expo/vector-icons/Ionicons';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { currentMonth, getMonthBills, setBillPaid, shiftMonth, type MonthBill } from '@/db/bills';
import { formatMoney } from '@/domain/money';
import { emitDataChanged } from '@/notifications/bus';
import { Empty, HpBar, Panel, Screen, SectionLabel, SlashHeader, Stat } from '@/ui/components';
import { C, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

function BillRow({ b, onToggle }: { b: MonthBill; onToggle: () => void }) {
  // Las cuotas de deudas se marcan solas al registrar el pago de la deuda.
  const canToggle = b.kind === 'fijo';
  return (
    <Pressable onPress={canToggle ? onToggle : undefined} disabled={!canToggle}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line }}>
        <Ionicons name={b.paid ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={b.paid ? C.acid : canToggle ? C.dim : C.faint} />
        <View style={{ flex: 1 }}>
          <Text style={[T.body, { fontSize: 15, color: b.paid ? C.dim : C.text, textDecorationLine: b.paid ? 'line-through' : 'none' }]}>{b.name}</Text>
          <Text style={[T.small, { fontSize: 11 }]}>
            {b.day ? `día ${b.day}` : 'sin día'}
            {b.variable ? ' · varía' : ''}
            {b.kind === 'deuda' ? ' · se marca al pagar la deuda' : ''}
            {b.paidAt ? ` · pagado ${b.paidAt.slice(8, 10)}/${b.paidAt.slice(5, 7)}` : ''}
          </Text>
        </View>
        <Text style={[T.num, { color: b.paid ? C.dim : C.text }]}>{b.amountMinor ? formatMoney(b.amountMinor, b.currency) : '—'}</Text>
      </View>
    </Pressable>
  );
}

export default function PagosScreen() {
  const [month, setMonth] = useState(currentMonth());
  const { data, db, reload } = useLoader((database: SQLiteDatabase) => getMonthBills(database, month), [month]);
  const bills = data ?? [];
  const cop = (xs: MonthBill[]) => xs.filter((b) => b.currency === 'COP').reduce((a, b) => a + b.amountMinor, 0);
  const pending = bills.filter((b) => !b.paid);
  const total = cop(bills);
  const paidCop = total - cop(pending);

  const toggle = async (b: MonthBill) => {
    await setBillPaid(db, b.refId, month, !b.paid);
    await reload();
    emitDataChanged();
  };

  return (
    <Screen>
      <SlashHeader kicker="Cartera" title="Pagos del mes" menu />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color={C.acid} />
        </Pressable>
        <Text style={T.h2}>{monthName(month)}</Text>
        <Pressable onPress={() => setMonth(shiftMonth(month, 1))} hitSlop={12}>
          <Ionicons name="chevron-forward" size={24} color={C.acid} />
        </Pressable>
      </View>

      <Panel accent={pending.length ? C.amber : C.acid}>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1 }}>
            <Stat label="Falta pagar" value={formatMoney(cop(pending), 'COP')} color={pending.length ? C.amber : C.acid} sub={`${pending.length} de ${bills.length}`} />
          </View>
          <View style={{ flex: 1 }}>
            <Stat label="Ya pagado" value={formatMoney(paidCop, 'COP')} />
          </View>
        </View>
        <View style={{ marginTop: 10 }}>
          <HpBar ratio={total ? paidCop / total : 0} color={C.acid} />
        </View>
        {bills.some((b) => b.currency === 'USD') ? <Text style={[T.small, { fontSize: 11, marginTop: 6 }]}>Los pagos en dólares no suman al total en pesos.</Text> : null}
      </Panel>

      {bills.length === 0 ? (
        <Empty title="Sin pagos fijos" body="Dile a Saiky «agrega el arriendo, 800 mil el día 5» y aparece aquí cada mes." />
      ) : (
        <>
          <SectionLabel>Toca para marcar pagado</SectionLabel>
          <Panel>
            {bills.map((b) => (
              <BillRow key={b.key} b={b} onToggle={() => void toggle(b)} />
            ))}
          </Panel>
        </>
      )}
    </Screen>
  );
}
