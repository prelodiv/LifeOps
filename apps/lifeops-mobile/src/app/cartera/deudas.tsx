import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Pressable, Text, View } from 'react-native';

import { getClosedDebts, getOpenDebts } from '@/db/repo';
import { KIND_LABEL, PAYER_LABEL, type Debt } from '@/db/types';
import { formatCop } from '@/domain/money';
import { Btn, Empty, HpBar, Panel, Screen, SectionLabel, SlashHeader, Tag } from '@/ui/components';
import { C, SIZE_COLOR, T } from '@/ui/theme';
import { useLoader } from '@/ui/use-loader';

async function loadDebts(db: SQLiteDatabase) {
  const [open, closed] = await Promise.all([getOpenDebts(db), getClosedDebts(db)]);
  return { open, closed };
}

function DebtCard({ debt }: { debt: Debt }) {
  const color = SIZE_COLOR(debt.balance);
  const ratio = debt.original_amount > 0 ? debt.balance / Math.max(debt.original_amount, debt.balance) : 0;
  const othersPay = debt.payer !== 'me';

  return (
    <Panel accent={color} onPress={() => router.push(`/deuda/${debt.id}`)} style={{ opacity: othersPay ? 0.7 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={T.h2} numberOfLines={1}>
            {debt.name}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Tag label={KIND_LABEL[debt.kind]} />
            {othersPay ? <Tag label={`La paga: ${PAYER_LABEL[debt.payer] ?? debt.payer}`} color={C.cyan} /> : null}
            {debt.due_day ? <Tag label={`Día ${debt.due_day}`} color={C.amber} /> : null}
          </View>
        </View>
      </View>
      <View style={{ marginTop: 14, gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Text style={[T.num, { fontSize: 24, color }]}>{formatCop(debt.balance)}</Text>
          {debt.installment ? <Text style={T.small}>cuota {formatCop(debt.installment)}</Text> : null}
        </View>
        <HpBar ratio={ratio} color={color} />
      </View>
    </Panel>
  );
}

export default function DeudasScreen() {
  const { data } = useLoader(loadDebts);
  const open = data?.open ?? [];
  const mine = open.filter((d) => d.payer === 'me');
  const others = open.filter((d) => d.payer !== 'me');

  return (
    <Screen>
      <SlashHeader
        kicker={`Cartera · ${open.length} activas`}
        title="Deudas"
        menu
        right={
          <Pressable onPress={() => router.push('/deuda/editar')} hitSlop={12} accessibilityLabel="Nueva deuda">
            <Ionicons name="add-circle" size={34} color={C.acid} />
          </Pressable>
        }
      />

      {open.length === 0 && data ? (
        <Empty title="Sin deudas" body="No tienes deudas activas. Disfrútalo." />
      ) : null}

      {mine.map((d) => (
        <DebtCard key={d.id} debt={d} />
      ))}

      {others.length > 0 ? <SectionLabel>Las pagan otros</SectionLabel> : null}
      {others.map((d) => (
        <DebtCard key={d.id} debt={d} />
      ))}

      {data && data.closed.length > 0 ? (
        <>
          <SectionLabel>Pagadas</SectionLabel>
          {data.closed.map((d) => (
            <Panel key={d.id} accent={C.acid} onPress={() => router.push(`/deuda/${d.id}`)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[T.h2, { color: C.dim, textDecorationLine: 'line-through' }]}>{d.name}</Text>
                <Tag label="Pagada" color={C.acid} />
              </View>
            </Panel>
          ))}
        </>
      ) : null}

      <Btn label="Nueva deuda" variant="ghost" onPress={() => router.push('/deuda/editar')} />
    </Screen>
  );
}
